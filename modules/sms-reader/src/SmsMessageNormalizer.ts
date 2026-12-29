import type { SmsMessage } from "./SmsReader.types";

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
