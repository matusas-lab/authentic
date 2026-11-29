// modules/sms-reader/src/SmsReaderModule.web.ts
import { registerWebModule, NativeModule } from "expo";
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

class SmsReaderWebModule extends NativeModule<{}> {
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

registerWebModule(SmsReaderWebModule, "SmsReader");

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
