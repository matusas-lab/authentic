// modules/sms-reader/src/SmsReaderModule.ts
import type { NativeModule } from "expo";
import {
  DEFAULT_SMS_COLUMNS,
  GetInboxSmsOptions,
  NativeInboxSmsArgs,
  OrderBy,
  SmsColumn,
  SmsFilter,
  SmsMessage,
  Sort,
} from "./SmsReader.types";
import { buildGetInboxSmsArgs } from "./SmsReaderQueryBuilder";

declare class NativeSmsReaderModule extends NativeModule<{}> {
  getInboxSms(options?: NativeInboxSmsArgs): Promise<SmsMessage[]>;
}

let nativeModuleInstance: NativeSmsReaderModule | null = null;
function getNativeModule(): NativeSmsReaderModule | null {
  if (nativeModuleInstance == null) {
    try {
      const dynamicRequire = (0, eval)("require");
      const expo = dynamicRequire("expo");
      if (typeof expo?.requireNativeModule === "function") {
        nativeModuleInstance = expo.requireNativeModule("SmsReader");
      }
    } catch {
      nativeModuleInstance = null;
    }
  }
  return nativeModuleInstance;
}

/**
 * Query SMS Inbox, mirroring Totals `Telephony.instance.getInboxSms`.
 *
 * Parameters:
 * - `columns`: List of columns (defaults to [ID, ADDRESS, BODY, DATE]).
 * - `filter`: SQL filter built with `SmsFilter`.
 * - `sortOrder`: Sorting order list [OrderBy(SmsColumn.DATE, Sort.DESC)].
 * - `limit`: Optional maximum count to prevent OOM on budget devices.
 * - `sinceTimestamp`, `beforeTimestamp`, `addresses`, `subscriptionId`: Optional filters.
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
  return results ?? [];
}

const SmsReaderModule = {
  getInboxSms,
  buildGetInboxSmsArgs,
  SmsColumn,
  DEFAULT_SMS_COLUMNS,
  SmsFilter,
  OrderBy,
  Sort,
};

export default SmsReaderModule;
export * from "./SmsReader.types";
export { buildGetInboxSmsArgs } from "./SmsReaderQueryBuilder";
