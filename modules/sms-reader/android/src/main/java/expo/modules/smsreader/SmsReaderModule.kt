package expo.modules.smsreader

import android.content.ContentResolver
import android.database.Cursor
import android.net.Uri
import android.provider.Telephony
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SmsReaderModule : Module() {
  companion object {
    private const val MAX_CURSOR_WINDOW_LIMIT = 200
    private val TRAILING_LIMIT_REGEX =
      Regex("\\s+LIMIT\\s+\\d+\\s*$", RegexOption.IGNORE_CASE)
    private const val SUB_ID_CLAUSE = "(sub_id = ? OR subscription_id = ?)"
    private val SAFE_CORE_PROJECTION = arrayOf(
      Telephony.Sms._ID,
      Telephony.Sms.ADDRESS,
      Telephony.Sms.BODY,
      Telephony.Sms.DATE
    )
    private val MEDIATEK_SIM_PROJECTION = arrayOf(
      Telephony.Sms._ID,
      Telephony.Sms.ADDRESS,
      Telephony.Sms.BODY,
      Telephony.Sms.DATE,
      "sim_id",
      "sim_num"
    )
  }

  private fun normalizeTimestampMs(raw: Any?): Long {
    var value = when (raw) {
      is Number -> raw.toLong()
      is String -> raw.toLongOrNull() ?: 0L
      else -> 0L
    }
    if (value in 1_000_000_000L..9_999_999_999L) {
      value *= 1000L
    }
    return value
  }

  private fun cursorLong(cursor: Cursor, columnName: String): Long? {
    val idx = cursor.getColumnIndex(columnName)
    return if (idx >= 0 && !cursor.isNull(idx)) cursor.getLong(idx) else null
  }

  private fun cursorInt(cursor: Cursor, columnName: String): Int? {
    val idx = cursor.getColumnIndex(columnName)
    return if (idx >= 0 && !cursor.isNull(idx)) cursor.getInt(idx) else null
  }

  private fun cursorString(cursor: Cursor, columnName: String): String? {
    val idx = cursor.getColumnIndex(columnName)
    return if (idx >= 0 && !cursor.isNull(idx)) cursor.getString(idx) else null
  }

  private fun stripSubIdClause(
    selection: String?,
    selectionArgs: Array<String>?
  ): Pair<String?, Array<String>?> {
    if (selection.isNullOrBlank()) return Pair(null, selectionArgs)
    val clauseIndex = selection.indexOf(SUB_ID_CLAUSE)
    if (clauseIndex < 0) return Pair(selection, selectionArgs)

    val placeholdersBefore = selection.substring(0, clauseIndex).count { it == '?' }
    val updatedArgs = if (selectionArgs != null && selectionArgs.size >= placeholdersBefore + 2) {
      selectionArgs.filterIndexed { index, _ ->
        index < placeholdersBefore || index >= placeholdersBefore + 2
      }.toTypedArray().takeIf { it.isNotEmpty() }
    } else {
      selectionArgs
    }

    val cleaned = selection
      .replace(" AND $SUB_ID_CLAUSE", "")
      .replace("$SUB_ID_CLAUSE AND ", "")
      .replace(SUB_ID_CLAUSE, "")
      .trim()
      .takeIf { it.isNotBlank() }

    return Pair(cleaned, updatedArgs)
  }

  private fun queryWithFallbacks(
    contentResolver: ContentResolver,
    contentUri: Uri,
    projection: Array<String>,
    selection: String?,
    selectionArgs: Array<String>?,
    rawSortOrder: String,
    clampedLimit: Int
  ): Cursor {
    val sortWithLimit = "$rawSortOrder LIMIT $clampedLimit"
    var primaryError: Exception? = null

    // 1. Primary query with full projection + LIMIT in sortOrder
    try {
      val cursor = contentResolver.query(
        contentUri,
        projection,
        selection,
        selectionArgs,
        sortWithLimit
      )
      if (cursor != null) return cursor
    } catch (e: SecurityException) {
      throw CodedException(
        "ERR_SMS_PERMISSION_DENIED",
        "READ_SMS permission not granted to query SMS inbox: ${e.message}",
        e
      )
    } catch (e: Exception) {
      primaryError = e
    }

    // 2. Retry without LIMIT in sortOrder (Android 11+ / strict OEM ContentResolvers reject LIMIT in sortOrder)
    try {
      val cursor = contentResolver.query(
        contentUri,
        projection,
        selection,
        selectionArgs,
        rawSortOrder
      )
      if (cursor != null) return cursor
    } catch (e: SecurityException) {
      throw CodedException(
        "ERR_SMS_PERMISSION_DENIED",
        "READ_SMS permission not granted to query SMS inbox: ${e.message}",
        e
      )
    } catch (e: Exception) {
      if (primaryError == null) primaryError = e
    }

    // 3. OEM / MediaTek Android 7 fallback: strip sub_id SQL clause and try MediaTek SIM columns, then safe core columns
    val (fallbackSelection, fallbackArgs) = stripSubIdClause(selection, selectionArgs)
    val fallbackUris = if (contentUri.toString() == "content://sms") {
      listOf(Pair(contentUri, fallbackSelection))
    } else {
      val allSmsSelection = if (fallbackSelection != null) {
        "($fallbackSelection) AND (type = 1 OR type = 0)"
      } else {
        "(type = 1 OR type = 0)"
      }
      listOf(
        Pair(contentUri, fallbackSelection),
        Pair(Uri.parse("content://sms"), allSmsSelection)
      )
    }

    var lastFallbackError: Exception? = null
    for ((targetUri, targetSelection) in fallbackUris) {
      for (candidateProjection in listOf(MEDIATEK_SIM_PROJECTION, SAFE_CORE_PROJECTION)) {
        try {
          val cursor = contentResolver.query(
            targetUri,
            candidateProjection,
            targetSelection,
            fallbackArgs,
            rawSortOrder
          )
          if (cursor != null) return cursor
        } catch (e: SecurityException) {
          throw CodedException(
            "ERR_SMS_PERMISSION_DENIED",
            "READ_SMS permission not granted to query SMS inbox: ${e.message}",
            e
          )
        } catch (e: Exception) {
          lastFallbackError = e
        }
      }
    }

    if (primaryError == null && lastFallbackError == null) {
      throw CodedException(
        "ERR_SMS_CURSOR_NULL",
        "SMS content resolver returned null cursor for $contentUri",
        null
      )
    }

    throw CodedException(
      "ERR_SMS_QUERY_FAILED",
      "Failed to query SMS on this device (primary: ${primaryError?.message ?: "null cursor"}; fallback: ${lastFallbackError?.message ?: "null cursor"})",
      lastFallbackError ?: primaryError
    )
  }

  override fun definition() = ModuleDefinition {
    Name("SmsReader")

    AsyncFunction("getInboxSms") { options: Map<String, Any?>? ->
      val context = appContext.reactContext
        ?: throw CodedException(
          "ERR_SMS_CONTEXT_UNAVAILABLE",
          "React context is unavailable",
          null
        )
      val contentResolver: ContentResolver = context.contentResolver

      // 1. Resolve content URI (defaults to Inbox)
      val box = (options?.get("box") as? String)?.lowercase()
      val contentUri: Uri = when (box) {
        "sent" -> Telephony.Sms.Sent.CONTENT_URI
        "draft" -> Telephony.Sms.Draft.CONTENT_URI
        "all" -> Uri.parse("content://sms")
        else -> Telephony.Sms.Inbox.CONTENT_URI
      }

      // 2. Resolve Projection (normalized by SmsReaderQueryBuilder.ts)
      val rawColumns = options?.get("columns") as? List<*>
      val projection: Array<String> = if (!rawColumns.isNullOrEmpty()) {
        rawColumns.mapNotNull { it?.toString() }.toTypedArray()
      } else {
        arrayOf(
          Telephony.Sms._ID,
          Telephony.Sms.ADDRESS,
          Telephony.Sms.BODY,
          Telephony.Sms.DATE,
          Telephony.Sms.SUBSCRIPTION_ID,
          Telephony.Sms.DATE_SENT,
          Telephony.Sms.READ,
          Telephony.Sms.TYPE
        )
      }

      // 3. Resolve Selection & SelectionArgs (normalized by SmsReaderQueryBuilder.ts)
      val selection = (options?.get("selection") as? String)?.takeIf { it.isNotBlank() }
      val rawSelectionArgs = options?.get("selectionArgs") as? List<*>
      val selectionArgs: Array<String>? = if (!rawSelectionArgs.isNullOrEmpty()) {
        rawSelectionArgs.mapNotNull { it?.toString() }.toTypedArray()
      } else {
        null
      }

      // 4. Resolve Sort Order and hard-clamped CursorWindow limit (1..200)
      val rawSortOrder = (options?.get("sortOrder") as? String)
        ?.trim()
        ?.takeIf { it.isNotEmpty() }
        ?.replace(TRAILING_LIMIT_REGEX, "")
        ?: "${Telephony.Sms.DATE} DESC"

      val rawLimit = (options?.get("limit") as? Number)?.toInt()
      val clampedLimit = (rawLimit ?: MAX_CURSOR_WINDOW_LIMIT).coerceIn(1, MAX_CURSOR_WINDOW_LIMIT)
      val requestedSubscriptionId = (options?.get("subscriptionId") as? Number)?.toInt()

      val cursor = queryWithFallbacks(
        contentResolver = contentResolver,
        contentUri = contentUri,
        projection = projection,
        selection = selection,
        selectionArgs = selectionArgs,
        rawSortOrder = rawSortOrder,
        clampedLimit = clampedLimit
      )

      val messages = mutableListOf<Map<String, Any?>>()

      try {
        cursor.use {
          while (messages.size < clampedLimit && it.moveToNext()) {
            val bodyStr = cursorString(it, Telephony.Sms.BODY)
              ?: cursorString(it, "message_body")
            // Skip rows without a body (e.g. carrier binary SMS or MMS stubs)
            if (bodyStr.isNullOrBlank()) {
              continue
            }

            // Dual-SIM support across standard Android and MediaTek / Spreadtrum OEM variants (Tecno/Infinix/Itel)
            val subIdNum = cursorInt(it, "sub_id")
              ?: cursorInt(it, "subscription_id")
              ?: cursorInt(it, "sim_id")
              ?: cursorInt(it, "sim_num")

            if (requestedSubscriptionId != null && subIdNum != null && subIdNum != requestedSubscriptionId) {
              continue
            }

            val idVal = cursorLong(it, Telephony.Sms._ID)
              ?: cursorString(it, "id")
            val addressVal = cursorString(it, Telephony.Sms.ADDRESS)
              ?: cursorString(it, "originating_address")
              ?: ""

            val rawDate = cursorLong(it, Telephony.Sms.DATE)
              ?: cursorLong(it, "timestamp")
            val timestampMs = normalizeTimestampMs(rawDate)

            val rawDateSent = cursorLong(it, Telephony.Sms.DATE_SENT)
            val dateSentMs = normalizeTimestampMs(rawDateSent).let { ms -> if (ms > 0L) ms else null }

            val readInt = cursorInt(it, Telephony.Sms.READ)
            val readBool = readInt?.let { value -> value == 1 }

            val typeInt = cursorInt(it, Telephony.Sms.TYPE)

            messages.add(
              hashMapOf<String, Any?>(
                "id" to idVal?.toString(),
                "originatingAddress" to addressVal,
                "body" to bodyStr,
                "timestamp" to timestampMs,
                "subscriptionId" to subIdNum,
                "dateSent" to dateSentMs,
                "read" to readBool,
                "type" to typeInt
              )
            )
          }
        }
      } catch (e: CodedException) {
        throw e
      } catch (e: Exception) {
        throw CodedException(
          "ERR_SMS_CURSOR_READ_FAILED",
          "Failed reading SMS cursor row: ${e.message}",
          e
        )
      }

      messages
    }
  }
}
