package expo.modules.smsreader

import android.content.ContentResolver
import android.database.Cursor
import android.net.Uri
import android.provider.Telephony
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SmsReaderModule : Module() {
  companion object {
    private const val MAX_CURSOR_WINDOW_LIMIT = 200
    private val TRAILING_LIMIT_REGEX =
      Regex("\\s+LIMIT\\s+\\d+\\s*$", RegexOption.IGNORE_CASE)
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

  override fun definition() = ModuleDefinition {
    Name("SmsReader")

    AsyncFunction("getInboxSms") { options: Map<String, Any?>? ->
      val context = appContext.reactContext ?: throw Exception("React context is unavailable")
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
      val sortOrder = "$rawSortOrder LIMIT $clampedLimit"

      // 5. Query ContentResolver with fallback for older Android versions & OEM customizations (Tecno, Infinix, Itel, MediaTek)
      var cursor: Cursor? = null
      val messages = mutableListOf<Map<String, Any?>>()

      try {
        cursor = contentResolver.query(
          contentUri,
          projection,
          selection,
          selectionArgs,
          sortOrder
        )
      } catch (e: SecurityException) {
        throw Exception("READ_SMS permission not granted to query SMS inbox: ${e.message}", e)
      } catch (e: Exception) {
        // Fallback: If custom projection (like sub_id) failed on an older OEM schema,
        // retry with universal core columns (available since Android 1.0)
        try {
          val safeCoreProjection = arrayOf(
            Telephony.Sms._ID,
            Telephony.Sms.ADDRESS,
            Telephony.Sms.BODY,
            Telephony.Sms.DATE
          )
          cursor = contentResolver.query(
            Uri.parse("content://sms"),
            safeCoreProjection,
            if (selection != null) "($selection) AND (type = 1 OR type = 0)" else "(type = 1 OR type = 0)",
            selectionArgs,
            sortOrder
          )
        } catch (inner: Exception) {
          throw Exception("Failed to query SMS on this device: ${inner.message}", inner)
        }
      }

      cursor?.use {
        while (it.moveToNext()) {
          val bodyStr = cursorString(it, Telephony.Sms.BODY)
            ?: cursorString(it, "message_body")
          // Skip rows without a body (e.g. carrier binary SMS or MMS stubs)
          if (bodyStr.isNullOrBlank()) {
            continue
          }

          val idVal = cursorLong(it, Telephony.Sms._ID)
            ?: cursorString(it, "id")
          val addressVal = cursorString(it, Telephony.Sms.ADDRESS)
            ?: cursorString(it, "originating_address")
            ?: ""

          // Dual-SIM support across standard Android and MediaTek / Spreadtrum OEM variants (Tecno/Infinix/Itel)
          val subIdNum = cursorInt(it, "sub_id")
            ?: cursorInt(it, "subscription_id")
            ?: cursorInt(it, "sim_id")
            ?: cursorInt(it, "sim_num")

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

      messages
    }
  }
}
