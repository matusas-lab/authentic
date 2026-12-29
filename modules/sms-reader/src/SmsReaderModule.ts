// modules/sms-reader/src/SmsReaderModule.ts
import { type NativeModule, requireNativeModule } from "expo";
import { Platform } from "react-native";
import {
  DEFAULT_INBOX_BATCH_SIZE,
  DEFAULT_SMS_COLUMNS,
  type GetInboxSmsOptions,
  MAX_CURSOR_WINDOW_LIMIT,
  type NativeInboxSmsArgs,
  OrderBy,
  type ScanInboxSmsInBatchesOptions,
  SmsColumn,
  SmsFilter,
  type SmsMessage,
  SmsReadError,
  Sort,
} from "./SmsReader.types";
import { toSmsReadError } from "./SmsReaderErrors";
import { normalizeSmsMessage } from "./SmsMessageNormalizer";
import { buildGetInboxSmsArgs, clampInboxLimit } from "./SmsReaderQueryBuilder";

export { normalizeSmsMessage };

export interface NativeSmsReaderModuleLike {
  getInboxSms(options?: NativeInboxSmsArgs): Promise<Record<string, unknown>[]>;
}

declare class NativeSmsReaderModule
  extends NativeModule<Record<string, never>>
  implements NativeSmsReaderModuleLike
{
  getInboxSms(options?: NativeInboxSmsArgs): Promise<Record<string, unknown>[]>;
}

let cachedNativeModule: NativeSmsReaderModuleLike | null = null;
let nativeModuleLoaderOverride: (() => NativeSmsReaderModuleLike | null) | null =
  null;

export function setNativeSmsReaderModuleLoaderForTests(
  loader: (() => NativeSmsReaderModuleLike | null) | null,
): void {
  nativeModuleLoaderOverride = loader;
  cachedNativeModule = null;
}

function isJestEnvironment(): boolean {
  return (
    typeof process !== "undefined" &&
    process.env?.JEST_WORKER_ID !== undefined
  );
}

function loadNativeModule(): {
  mod: NativeSmsReaderModuleLike | null;
  loadError: unknown;
} {
  if (nativeModuleLoaderOverride) {
    try {
      return { mod: nativeModuleLoaderOverride(), loadError: null };
    } catch (err) {
      return { mod: null, loadError: err };
    }
  }

  if (cachedNativeModule) {
    return { mod: cachedNativeModule, loadError: null };
  }

  try {
    cachedNativeModule =
      requireNativeModule<NativeSmsReaderModule>("SmsReader");
    return { mod: cachedNativeModule, loadError: null };
  } catch (err) {
    return { mod: null, loadError: err };
  }
}

/**
 * Query SMS Inbox, mirroring Totals `Telephony.instance.getInboxSms`.
 * Enforces `limit <= 200` to protect low-RAM Android devices and throws typed
 * `SmsReadError` on native permission, cursor, or module failures.
 */
export async function getInboxSms(
  options: GetInboxSmsOptions = {},
): Promise<SmsMessage[]> {
  const nativeArgs = buildGetInboxSmsArgs(options);
  const { mod, loadError } = loadNativeModule();
  if (!mod) {
    if (
      nativeModuleLoaderOverride !== null ||
      (Platform.OS === "android" && !isJestEnvironment())
    ) {
      throw new SmsReadError({
        code: "MODULE_UNAVAILABLE",
        message:
          loadError instanceof Error
            ? `Native SMS reader unavailable: ${loadError.message}`
            : "Native SMS reader module (SmsReader) is unavailable.",
        nativeCode: "ERR_SMS_MODULE_UNAVAILABLE",
        cause: loadError,
      });
    }
    return [];
  }

  try {
    const results = await mod.getInboxSms(nativeArgs);
    return (results ?? [])
      .map((item) => normalizeSmsMessage(item))
      .filter((msg) => msg.body.trim().length > 0);
  } catch (err) {
    throw toSmsReadError(err);
  }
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
 * (hard-clamped to `<= 200`). Supports `collectResults: false` for streaming
 * low-RAM devices without retaining the entire inbox in JS heap.
 */
export async function scanInboxSmsInBatches(
  options: ScanInboxSmsInBatchesOptions = {},
): Promise<SmsMessage[]> {
  const {
    batchSize: requestedBatchSize,
    limit: totalLimit,
    collectResults = true,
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
  let totalDelivered = 0;

  let cursorSince = queryOptions.sinceTimestamp;
  let cursorBefore = queryOptions.beforeTimestamp;
  let batchIndex = 0;

  const emitUnseen = async (rawMessages: SmsMessage[]): Promise<boolean> => {
    const unseen: SmsMessage[] = [];
    for (const msg of rawMessages) {
      const key = messageDedupeKey(msg);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      unseen.push(msg);
    }
    if (unseen.length === 0) return true;

    const cappedUnseen =
      maxTotal != null ? unseen.slice(0, maxTotal - totalDelivered) : unseen;
    if (cappedUnseen.length === 0) return false;

    totalDelivered += cappedUnseen.length;
    if (collectResults) {
      collected.push(...cappedUnseen);
    }
    if (onBatch) {
      const shouldContinue = await onBatch(cappedUnseen, batchIndex);
      batchIndex += 1;
      if (shouldContinue === false) return false;
    } else {
      batchIndex += 1;
    }
    return true;
  };

  while (true) {
    const remaining = maxTotal != null ? maxTotal - totalDelivered : batchSize;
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

    const beforeCount = totalDelivered;
    const shouldContinue = await emitUnseen(rawPage);
    if (!shouldContinue) break;
    const addedCount = totalDelivered - beforeCount;

    if (rawPage.length < pageLimit) {
      break;
    }
    if (maxTotal != null && totalDelivered >= maxTotal) {
      break;
    }

    if (ascending) {
      const newestTs = rawPage.reduce(
        (max, item) => (item.timestamp > max ? item.timestamp : max),
        rawPage[0]!.timestamp,
      );
      if (addedCount === 0) {
        if (
          cursorSince != null &&
          newestTs <= cursorSince &&
          newestTs > 0 &&
          pageLimit < MAX_CURSOR_WINDOW_LIMIT
        ) {
          const burstLimit = Math.min(
            MAX_CURSOR_WINDOW_LIMIT,
            maxTotal != null ? maxTotal - totalDelivered + rawPage.length : MAX_CURSOR_WINDOW_LIMIT,
          );
          if (burstLimit > pageLimit) {
            const burstPage = (
              await reader({
                ...queryOptions,
                sinceTimestamp: newestTs,
                beforeTimestamp: newestTs,
                limit: burstLimit,
              })
            ).map((item) => normalizeSmsMessage(item));
            if (!(await emitUnseen(burstPage))) break;
            if (maxTotal != null && totalDelivered >= maxTotal) break;
          }
        }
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
      // Guard timestamp <= 0 so cursorBefore never goes <= 0 and gets dropped by beforeTimestamp > 0
      if (oldestTs <= 0) {
        break;
      }
      if (addedCount === 0) {
        if (
          cursorBefore != null &&
          oldestTs >= cursorBefore &&
          pageLimit < MAX_CURSOR_WINDOW_LIMIT
        ) {
          const burstLimit = Math.min(
            MAX_CURSOR_WINDOW_LIMIT,
            maxTotal != null ? maxTotal - totalDelivered + rawPage.length : MAX_CURSOR_WINDOW_LIMIT,
          );
          if (burstLimit > pageLimit) {
            const burstPage = (
              await reader({
                ...queryOptions,
                sinceTimestamp: oldestTs,
                beforeTimestamp: oldestTs,
                limit: burstLimit,
              })
            ).map((item) => normalizeSmsMessage(item));
            if (!(await emitUnseen(burstPage))) break;
            if (maxTotal != null && totalDelivered >= maxTotal) break;
          }
        }
        if (cursorBefore != null && oldestTs - 1 >= cursorBefore) break;
        cursorBefore = oldestTs - 1;
      } else {
        cursorBefore =
          cursorBefore != null && oldestTs >= cursorBefore
            ? oldestTs - 1
            : oldestTs;
      }
      if (cursorSince != null && cursorBefore < cursorSince) break;
      if (cursorBefore <= 0) break;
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
