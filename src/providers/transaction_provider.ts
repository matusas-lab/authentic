import { computed, observable } from "@legendapp/state";
import { persistObservable } from "@legendapp/state/persist";
import type { Transaction } from "../models/transaction";
import { ObservablePersistMMKVv4 } from "../repositories/mmkv_persistence";

export interface TransactionProviderState {
  byId: Record<string, Transaction>;
}

export const transactionProvider$ = observable<TransactionProviderState>({
  byId: {},
});

persistObservable(transactionProvider$, {
  local: "authentic_transactions",
  pluginLocal: ObservablePersistMMKVv4,
});

export const transactionList$ = computed<Transaction[]>(() =>
  Object.values(transactionProvider$.byId.get()).sort((a, b) =>
    b.captured_at.localeCompare(a.captured_at),
  ),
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
