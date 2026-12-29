// modules/sms-reader/src/SmsReaderModule.web.ts
import { registerWebModule, NativeModule } from "expo";
import { normalizeSmsMessage } from "./SmsMessageNormalizer";
import {
  DEFAULT_SMS_COLUMNS,
  type GetInboxSmsOptions,
  OrderBy,
  type ScanInboxSmsInBatchesOptions,
  SmsColumn,
  SmsFilter,
  type SmsMessage,
  Sort,
} from "./SmsReader.types";
import { buildGetInboxSmsArgs } from "./SmsReaderQueryBuilder";

export { normalizeSmsMessage };

class SmsReaderWebModule extends NativeModule<Record<string, never>> {
  async getInboxSms(
    _options: GetInboxSmsOptions = {},
  ): Promise<SmsMessage[]> {
    return [];
  }
}

export async function getInboxSms(
  _options: GetInboxSmsOptions = {},
): Promise<SmsMessage[]> {
  return [];
}

export async function scanInboxSmsInBatches(
  _options: ScanInboxSmsInBatchesOptions = {},
): Promise<SmsMessage[]> {
  return [];
}

registerWebModule(SmsReaderWebModule, "SmsReader");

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
