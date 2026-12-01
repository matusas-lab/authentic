// modules/sms-reader/src/SmsReaderModule.ts
import { type NativeModule, requireNativeModule } from "expo";
import {
  DEFAULT_INBOX_BATCH_SIZE,
  DEFAULT_SMS_COLUMNS,
  type GetInboxSmsOptions,
  type NativeInboxSmsArgs,
  OrderBy,
  type ScanInboxSmsInBatchesOptions,
  SmsColumn,
  SmsFilter,
  type SmsMessage,
  Sort,
} from "./SmsReader.types";
import { buildGetInboxSmsArgs, clampInboxLimit } from "./SmsReaderQueryBuilder";

declare class NativeSmsReaderModule extends NativeModule<Record<string, never>> {
  getInboxSms(options?: NativeInboxSmsArgs): Promise<Record<string, unknown>[]>;
}

let nativeModuleInstance: NativeSmsReaderModule | null = null;
let didAttemptLoadNativeModule = false;

function getNativeModule(): NativeSmsReaderModule | null {
  if (!didAttemptLoadNativeModule) {
    didAttemptLoadNativeModule = true;
    try {
      nativeModuleInstance =
        requireNativeModule<NativeSmsReaderModule>("SmsReader");
    } catch {
      nativeModuleInstance = null;
    }
  }
  return nativeModuleInstance;
}

function normalizeTimestampMs(raw: unknown): number {
  const numeric =
    typeof raw === "number"
      ? raw
      : typeof raw === "string"
        ? Number(raw)
        : Number.NaN;
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return numeric >= 1_000_000_000 && numeric <= 9_999_999_999
    ? Math.trunc(numeric * 1000)
    : Math.trunc(numeric);
}

function normalizeNullableTimestampMs(raw: unknown): number | null {
  if (raw == null) return null;
  const ms = normalizeTimestampMs(raw);
  return ms > 0 ? ms : null;
}

function normalizeNullableInt(raw: unknown): number | null {
  if (raw == null) return null;
  const parsed =
    typeof raw === "number" ? raw : Number.parseInt(String(raw), 10);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
}

function normalizeNullableBool(raw: unknown): boolean | null {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") return raw === 1;
  if (typeof raw === "string") {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed === "1" || trimmed === "true") return true;
    if (trimmed === "0" || trimmed === "false") return false;
  }
  return null;
}

/**
 * Normalizes any raw inbox or native SMS record into the canonical
 * `expo-sms-listener`-aligned `SmsMessage` contract.
 */
export function normalizeSmsMessage(
  raw: Record<string, unknown> | SmsMessage,
): SmsMessage {
  const record = raw as Record<string, unknown>;
  const rawId = record["id"] ?? record["_id"];
  const rawAddress = record["originatingAddress"] ?? record["address"];
  const rawBody = record["body"] ?? record["message_body"];
  const rawTimestamp = record["timestamp"] ?? record["date"];
  const rawSubscriptionId =
    record["subscriptionId"] ??
    record["sub_id"] ??
    record["subscription_id"] ??
    record["sim_id"] ??
    record["sim_num"];
  const rawDateSent =
    record["dateSent"] ?? record["date_sent"] ?? record["sentAt"];

  return {
    id: rawId != null && String(rawId).trim().length > 0 ? String(rawId) : null,
    originatingAddress: rawAddress != null ? String(rawAddress) : "",
    body: rawBody != null ? String(rawBody) : "",
    timestamp: normalizeTimestampMs(rawTimestamp),
    subscriptionId: normalizeNullableInt(rawSubscriptionId),
    dateSent: normalizeNullableTimestampMs(rawDateSent),
    read: normalizeNullableBool(record["read"]),
    type: normalizeNullableInt(record["type"]),
  };
}

/**
 * Query SMS Inbox, mirroring Totals `Telephony.instance.getInboxSms`.
 * Enforces `limit <= 200` to protect low-RAM Android devices.
 */
export async function getInboxSms(
  options: GetInboxSmsOptions = {},
): Promise<SmsMessage[]> {
  const nativeArgs = buildGetInboxSmsArgs(options);
  const mod = getNativeModule();
  if (!mod) {
    return [];
  }
  const results = await mod.getInboxSms(nativeArgs);
  return (results ?? [])
    .map((item) => normalizeSmsMessage(item))
    .filter((msg) => msg.body.trim().length > 0);
}

function messageDedupeKey(message: SmsMessage): string {
  if (message.id != null && message.id.trim().length > 0) {
    return `id:${message.id.trim()}`;
  }
  return `content:${message.originatingAddress}|${message.timestamp}|${message.body}`;
}

function isAscendingSort(sortOrder: GetInboxSmsOptions["sortOrder"]): boolean {
  if (typeof sortOrder === "string") {
    return /\bASC\b/i.test(sortOrder);
  }
  if (Array.isArray(sortOrder) && sortOrder.length > 0) {
    const first = sortOrder[0];
    if (first instanceof OrderBy) return first.sort === Sort.ASC;
    return /\bASC\b/i.test(String(first));
  }
  return false;
}

/**
 * Memory-safe paginated inbox scanner defaulting to `50` messages per cursor window
 * (hard-clamped to `<= 200`).
 */
export async function scanInboxSmsInBatches(
  options: ScanInboxSmsInBatchesOptions = {},
): Promise<SmsMessage[]> {
  const {
    batchSize: requestedBatchSize,
    limit: totalLimit,
    reader = getInboxSms,
    onBatch,
    ...queryOptions
  } = options;

  const batchSize = clampInboxLimit(
    requestedBatchSize,
    DEFAULT_INBOX_BATCH_SIZE,
  );
  const maxTotal =
    typeof totalLimit === "number" && Number.isFinite(totalLimit) && totalLimit > 0
      ? Math.trunc(totalLimit)
      : null;
  const ascending = isAscendingSort(queryOptions.sortOrder);

  const collected: SmsMessage[] = [];
  const seenKeys = new Set<string>();

  let cursorSince = queryOptions.sinceTimestamp;
  let cursorBefore = queryOptions.beforeTimestamp;
  let batchIndex = 0;

  while (true) {
    const remaining = maxTotal != null ? maxTotal - collected.length : batchSize;
    if (remaining <= 0) break;

    const pageLimit = Math.min(batchSize, remaining);
    const pageOptions: GetInboxSmsOptions = {
      ...queryOptions,
      ...(cursorSince != null ? { sinceTimestamp: cursorSince } : {}),
      ...(cursorBefore != null ? { beforeTimestamp: cursorBefore } : {}),
      limit: pageLimit,
    };

    const rawPage = (await reader(pageOptions)).map((item) =>
      normalizeSmsMessage(item),
    );
    if (rawPage.length === 0) {
      break;
    }

    const unseen: SmsMessage[] = [];
    for (const msg of rawPage) {
      const key = messageDedupeKey(msg);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      unseen.push(msg);
    }

    if (unseen.length > 0) {
      const cappedUnseen =
        maxTotal != null
          ? unseen.slice(0, maxTotal - collected.length)
          : unseen;
      collected.push(...cappedUnseen);
      if (onBatch) {
        const shouldContinue = await onBatch(cappedUnseen, batchIndex);
        if (shouldContinue === false) break;
      }
      batchIndex += 1;
    }

    if (rawPage.length < pageLimit) {
      break;
    }
    if (maxTotal != null && collected.length >= maxTotal) {
      break;
    }

    if (ascending) {
      const newestTs = rawPage.reduce(
        (max, item) => (item.timestamp > max ? item.timestamp : max),
        rawPage[0]!.timestamp,
      );
      if (unseen.length === 0) {
        if (cursorSince != null && newestTs + 1 <= cursorSince) break;
        cursorSince = newestTs + 1;
      } else {
        cursorSince =
          cursorSince != null && newestTs <= cursorSince
            ? newestTs + 1
            : newestTs;
      }
      if (cursorBefore != null && cursorSince > cursorBefore) break;
    } else {
      const oldestTs = rawPage.reduce(
        (min, item) => (item.timestamp < min ? item.timestamp : min),
        rawPage[0]!.timestamp,
      );
      if (unseen.length === 0) {
        if (cursorBefore != null && oldestTs - 1 >= cursorBefore) break;
        cursorBefore = oldestTs - 1;
      } else {
        cursorBefore =
          cursorBefore != null && oldestTs >= cursorBefore
            ? oldestTs - 1
            : oldestTs;
      }
      if (cursorSince != null && cursorBefore < cursorSince) break;
    }
  }

  return collected;
}

const SmsReaderModule = {
  getInboxSms,
  scanInboxSmsInBatches,
  normalizeSmsMessage,
  buildGetInboxSmsArgs,
  SmsColumn,
  DEFAULT_SMS_COLUMNS,
  SmsFilter,
  OrderBy,
  Sort,
};

export default SmsReaderModule;
