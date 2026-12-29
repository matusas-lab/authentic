import { observable } from "@legendapp/state";
import { persistObservable } from "@legendapp/state/persist";
import type { TransactionSourceSmsRecord } from "../models/transaction_source_sms";
import { ObservablePersistMMKVv4 } from "./mmkv_persistence";

/**
 * Strictly local-only MMKV v4 store for raw source SMS bodies (ADR 0002 / 0003).
 * Never synced to Supabase.
 */
const transactionSourceSms$ = observable<{
  byReference: Record<string, TransactionSourceSmsRecord>;
  dismissedFingerprints: Record<
    string,
    { dismissed_at: string; sender_address: string | null }
  >;
}>({
  byReference: {},
  dismissedFingerprints: {},
});

persistObservable(transactionSourceSms$, {
  local: "authentic_transaction_source_sms",
  pluginLocal: ObservablePersistMMKVv4,
});

export function saveTransactionSourceSms(
  record: TransactionSourceSmsRecord,
): void {
  transactionSourceSms$.byReference[record.transaction_reference].set(record);
}

export function getTransactionSourceSmsByReference(
  transactionReference: string,
): TransactionSourceSmsRecord | null {
  const key = transactionReference.trim();
  if (!key) return null;
  return transactionSourceSms$.byReference.peek()[key] ?? null;
}

export function listTransactionSourceSms(): TransactionSourceSmsRecord[] {
  return Object.values(transactionSourceSms$.byReference.peek());
}

export function deleteTransactionSourceSms(transactionReference: string): void {
  const key = transactionReference.trim();
  if (!key) return;
  transactionSourceSms$.byReference[key].delete();
}

export function markSmsFingerprintDismissed(
  sourceFingerprint: string,
  meta?: { sender_address?: string | null },
): void {
  const key = sourceFingerprint.trim();
  if (!key) return;
  transactionSourceSms$.dismissedFingerprints[key].set({
    dismissed_at: new Date().toISOString(),
    sender_address: meta?.sender_address ?? null,
  });
}

export function isSmsFingerprintDismissed(sourceFingerprint: string): boolean {
  const key = sourceFingerprint.trim();
  if (!key) return false;
  return Boolean(transactionSourceSms$.dismissedFingerprints.peek()?.[key]);
}

export function clearTransactionSourceSms(): void {
  transactionSourceSms$.byReference.set({});
  transactionSourceSms$.dismissedFingerprints.set({});
}
