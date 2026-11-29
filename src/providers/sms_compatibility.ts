import { observable } from "@legendapp/state";
import { persistObservable } from "@legendapp/state/persist";
import type { SmsMessage as ReaderSmsMessage } from "../../modules/sms-reader";
import { ObservablePersistMMKVv4 } from "../repositories/mmkv_persistence";

/**
 * Temporary compatibility bridge replacing legacy `smsStore.ts` / `store.ts`
 * until Issues #3 and #5 wire `src/app/index.tsx` and `index.ts` to `sms_service.ts`.
 */
export interface SmsMessage {
  id: string;
  originatingAddress: string;
  body: string;
  timestamp: number;
}

export interface SmsCompatibilityState {
  messages: Record<string, SmsMessage>;
}

export const smsStore$ = observable<SmsCompatibilityState>({
  messages: {},
});

export const persistSmsStatus = persistObservable(smsStore$, {
  local: "authentic_sms_store",
  pluginLocal: ObservablePersistMMKVv4,
});

export function generateSmsId(address: string, timestamp: number): string {
  const sanitizedAddress = address.replace(/[^\w]/g, "");
  return `${timestamp}_${sanitizedAddress}`;
}

export function trackIncomingSms(data: {
  originatingAddress: string;
  body: string;
  timestamp?: number;
}): void {
  const timestamp = data.timestamp || Date.now();
  const id = generateSmsId(data.originatingAddress, timestamp);

  if (smsStore$.messages[id].peek()) {
    return;
  }

  smsStore$.messages[id].set({
    id,
    originatingAddress: data.originatingAddress,
    body: data.body,
    timestamp,
  });
}

export function trackHistoricalSms(inboxSms: ReaderSmsMessage[]): void {
  for (const message of inboxSms) {
    const raw = message as unknown as Record<string, unknown>;
    const rawId = raw["id"] ?? raw["_id"];
    const address = String(
      raw["originatingAddress"] ?? raw["address"] ?? "unknown",
    );
    const timestamp = Number(raw["timestamp"] ?? raw["date"] ?? Date.now());
    const smsId = String(rawId ?? `${address}_${timestamp}`);

    if (smsStore$.messages[smsId].peek()) {
      continue;
    }

    smsStore$.messages[smsId].set({
      id: smsId,
      originatingAddress: address,
      body: message.body ?? "",
      timestamp,
    });
  }
}
