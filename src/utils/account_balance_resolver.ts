/**
 * Account Balance Resolver Utilities
 * 1:1 Functional TypeScript parity with `app/lib/utils/account_balance_resolver.dart`.
 */

import type { Account } from "../models/account";
import type { Transaction } from "../models/transaction";
export { transactionBalanceDelta } from "./transaction_amounts";

function parseTransactionTimestampMs(
  transaction: Pick<Transaction, "transaction_at" | "captured_at">,
): number | null {
  const raw = transaction.transaction_at ?? transaction.captured_at;
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? null : parsed;
}

export function latestParsedBalanceAfter(
  transactions: Iterable<
    Pick<Transaction, "current_balance" | "transaction_at" | "captured_at">
  >,
): number | null {
  let latestBalance: number | null = null;
  let latestTimeMs: number | null = null;

  for (const transaction of transactions) {
    const parsedBalance = transaction.current_balance;
    if (parsedBalance == null || !Number.isFinite(parsedBalance)) continue;

    const transactionTimeMs = parseTransactionTimestampMs(transaction);
    if (latestBalance === null) {
      latestBalance = parsedBalance;
      latestTimeMs = transactionTimeMs;
      continue;
    }

    if (transactionTimeMs === null && latestTimeMs !== null) {
      continue;
    }

    if (
      transactionTimeMs !== null &&
      (latestTimeMs === null || transactionTimeMs >= latestTimeMs)
    ) {
      latestBalance = parsedBalance;
      latestTimeMs = transactionTimeMs;
      continue;
    }

    if (transactionTimeMs === null && latestTimeMs === null) {
      latestBalance = parsedBalance;
    }
  }

  return latestBalance;
}

export function resolveDisplayedAccountBalance({
  account,
  accountTransactions,
  bankAccountCount,
  cashBalanceDelta,
  isCashAccount,
}: {
  account: Pick<Account, "balance">;
  accountTransactions: readonly Pick<
    Transaction,
    "current_balance" | "transaction_at" | "captured_at"
  >[];
  bankAccountCount: number;
  cashBalanceDelta: number;
  isCashAccount: boolean;
}): number {
  if (isCashAccount) {
    return (account.balance ?? 0) + cashBalanceDelta;
  }

  // For banks with a single linked account, the latest SMS "balance after"
  // is the most reliable remaining balance to show in the UI.
  if (bankAccountCount === 1) {
    const latestBalanceAfter = latestParsedBalanceAfter(accountTransactions);
    if (latestBalanceAfter !== null) {
      return latestBalanceAfter;
    }
  }

  return account.balance ?? 0;
}

export function includedAccountBalanceTotal({
  accounts,
  resolvedBalances = {},
}: {
  accounts: readonly Pick<Account, "id" | "balance" | "include_in_totals" | "is_dormant">[];
  resolvedBalances?: Readonly<Record<string, number>>;
}): number {
  return accounts
    .filter((account) => account.include_in_totals && !account.is_dormant)
    .reduce(
      (sum, account) =>
        sum + (resolvedBalances[account.id] ?? account.balance ?? 0),
      0,
    );
}
