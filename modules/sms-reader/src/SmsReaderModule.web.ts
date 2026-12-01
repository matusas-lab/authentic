// modules/sms-reader/src/SmsReaderModule.web.ts
import { registerWebModule, NativeModule } from "expo";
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

export function normalizeSmsMessage(
  raw: Record<string, unknown> | SmsMessage,
): SmsMessage {
  const record = raw as Record<string, unknown>;
  return {
    id: record["id"] != null ? String(record["id"]) : null,
    originatingAddress: String(
      record["originatingAddress"] ?? record["address"] ?? "",
    ),
    body: String(record["body"] ?? ""),
    timestamp: Number(record["timestamp"] ?? record["date"] ?? 0) || 0,
    subscriptionId:
      typeof record["subscriptionId"] === "number"
        ? record["subscriptionId"]
        : null,
    dateSent:
      typeof record["dateSent"] === "number" ? record["dateSent"] : null,
    read: typeof record["read"] === "boolean" ? record["read"] : null,
    type: typeof record["type"] === "number" ? record["type"] : null,
  };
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
