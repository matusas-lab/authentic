import { computed, observable } from "@legendapp/state";
import type { Transaction } from "../models/transaction";
import { persistSyncedObservable } from "../repositories/supabase_remote_plugin";
import {
  businessProvider$,
  matchesActiveBusinessBranchScope,
} from "./business_provider";

export const TRANSACTION_STORAGE_KEY = "authentic_transactions";

export interface TransactionProviderState {
  byId: Record<string, Transaction>;
}

export const transactionProvider$ = observable<TransactionProviderState>({
  byId: {},
});

persistSyncedObservable<"transactions", TransactionProviderState>(
  transactionProvider$,
  {
    local: TRANSACTION_STORAGE_KEY,
    table: "transactions",
    onConflict: "business_id,source_fingerprint",
    secondaryConflictKeys: ["business_id,reference"],
  },
);

function compareTransactionsNewestFirst(a: Transaction, b: Transaction): number {
  const aIso = a.transaction_at ?? a.captured_at;
  const bIso = b.transaction_at ?? b.captured_at;
  const diff = Date.parse(bIso) - Date.parse(aIso);
  if (Number.isFinite(diff) && diff !== 0) return diff;
  return b.captured_at.localeCompare(a.captured_at);
}

function selectScopedTransactions(assigned: boolean): Transaction[] {
  const activeBusinessId = businessProvider$.activeBusinessId.get();
  if (!activeBusinessId) return [];
  const activeBranchId = businessProvider$.activeBranchId.get();
  return Object.values(transactionProvider$.byId.get())
    .filter(
      (tx) =>
        matchesActiveBusinessBranchScope(
          tx,
          activeBusinessId,
          activeBranchId,
        ) && (assigned ? tx.account_id != null : tx.account_id == null),
    )
    .sort(compareTransactionsNewestFirst);
}

export const transactionList$ = computed<Transaction[]>(() =>
  selectScopedTransactions(true),
);

export const unassignedTransactions$ = computed<Transaction[]>(() =>
  selectScopedTransactions(false),
);

export function filterTodayTransactions(
  transactions: readonly Transaction[],
  now: Date = new Date(),
): Transaction[] {
  return transactions.filter((tx) => {
    const dt = new Date(tx.transaction_at ?? tx.captured_at);
    return (
      dt.getFullYear() === now.getFullYear() &&
      dt.getMonth() === now.getMonth() &&
      dt.getDate() === now.getDate()
    );
  });
}

export const todayTransactions$ = computed<Transaction[]>(() =>
  filterTodayTransactions(transactionList$.get()),
);
