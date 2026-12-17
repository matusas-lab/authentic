import { batch } from "@legendapp/state";
import { nowIsoString } from "../models/_id";
import type { Transaction } from "../models/transaction";
import { transactionProvider$ } from "../providers/transaction_provider";

export function getAllTransactions(businessId?: string): Transaction[] {
  const all = Object.values(transactionProvider$.byId.peek());
  const filtered = businessId
    ? all.filter((tx) => tx.business_id === businessId)
    : all;
  return filtered.sort((a, b) => b.captured_at.localeCompare(a.captured_at));
}

export function getTransactionById(id: string): Transaction | null {
  return transactionProvider$.byId.peek()[id] ?? null;
}

export function getTransactionByReference(
  reference: string,
  businessId?: string,
): Transaction | null {
  const target = reference.trim();
  if (!target) return null;
  for (const tx of Object.values(transactionProvider$.byId.peek())) {
    if (businessId && tx.business_id !== businessId) continue;
    if (tx.reference === target) return tx;
  }
  return null;
}

export function findBySourceFingerprint(
  fingerprint: string,
  businessId?: string,
): Transaction | null {
  const target = fingerprint.trim();
  if (!target) return null;
  for (const tx of Object.values(transactionProvider$.byId.peek())) {
    if (businessId && tx.business_id !== businessId) continue;
    if (tx.source_fingerprint === target) return tx;
  }
  return null;
}

export function findBySourceMessageId(
  messageId: string,
  businessId?: string,
): Transaction | null {
  const target = messageId.trim();
  if (!target) return null;
  for (const tx of Object.values(transactionProvider$.byId.peek())) {
    if (businessId && tx.business_id !== businessId) continue;
    if (tx.source_message_id === target) return tx;
  }
  return null;
}

export function upsertTransaction(tx: Transaction): void {
  transactionProvider$.byId[tx.id].set(tx);
}

export function upsertTransactions(txs: readonly Transaction[]): void {
  if (txs.length === 0) return;
  batch(() => {
    for (const tx of txs) {
      transactionProvider$.byId[tx.id].set(tx);
    }
  });
}

export function deleteTransaction(id: string): void {
  transactionProvider$.byId[id].delete();
}

export function deleteTransactionsByIds(ids: Iterable<string>): number {
  const targets = new Set<string>();
  for (const id of ids) {
    const trimmed = id.trim();
    if (trimmed) targets.add(trimmed);
  }
  if (targets.size === 0) return 0;

  let deleted = 0;
  batch(() => {
    for (const id of targets) {
      if (transactionProvider$.byId[id].peek()) {
        transactionProvider$.byId[id].delete();
        deleted += 1;
      }
    }
  });
  return deleted;
}

export function setTransactionCategory(params: {
  transactionId: string;
  categoryId: string | null;
}): Transaction | null {
  const existing = transactionProvider$.byId[params.transactionId].peek();
  if (!existing) return null;

  const updated: Transaction = {
    ...existing,
    category_id: params.categoryId,
    category_ids: params.categoryId ? [params.categoryId] : null,
    updated_at: nowIsoString(),
  };
  transactionProvider$.byId[params.transactionId].set(updated);
  return updated;
}

export function updateTransactionNote(params: {
  transactionId: string;
  note: string | null;
}): Transaction | null {
  const existing = transactionProvider$.byId[params.transactionId].peek();
  if (!existing) return null;

  const trimmed = params.note?.trim() ?? "";
  const updated: Transaction = {
    ...existing,
    note: trimmed.length > 0 ? trimmed : null,
    updated_at: nowIsoString(),
  };
  transactionProvider$.byId[params.transactionId].set(updated);
  return updated;
}

export function deleteTransactionsByReferences(
  references: Iterable<string>,
  businessId?: string,
): number {
  const targets = new Set<string>();
  for (const ref of references) {
    const trimmed = ref.trim();
    if (trimmed) targets.add(trimmed);
  }
  if (targets.size === 0) return 0;

  let deleted = 0;
  batch(() => {
    for (const tx of Object.values(transactionProvider$.byId.peek())) {
      if (businessId && tx.business_id !== businessId) continue;
      if (tx.reference && targets.has(tx.reference.trim())) {
        transactionProvider$.byId[tx.id].delete();
        deleted += 1;
      }
    }
  });
  return deleted;
}

export function clearTransactions(): void {
  transactionProvider$.byId.set({});
}
