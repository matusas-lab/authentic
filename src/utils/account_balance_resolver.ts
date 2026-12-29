/**
 * Account Balance Resolver Utilities
 * 1:1 Functional TypeScript parity with `app/lib/utils/account_balance_resolver.dart`.
 */

import type { Account } from "../models/account";
import type { Transaction } from "../models/transaction";
export { transactionBalanceDelta } from "./transaction_amounts";

export type BalanceSortableTransaction = Pick<
  Transaction,
  "current_balance" | "transaction_at" | "captured_at"
> &
  Partial<Pick<Transaction, "id" | "created_at" | "source_fingerprint">>;

export function roundCurrencyAmount(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function parseIsoTimestampMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? null : parsed;
}

function compareNullableTimestamps(
  a: number | null,
  b: number | null,
): number {
  if (a !== null && b !== null) return a - b;
  if (a !== null) return 1;
  if (b !== null) return -1;
  return 0;
}

function compareTransactionsForLatestBalance(
  candidate: BalanceSortableTransaction,
  currentBest: BalanceSortableTransaction,
): number {
  const txTimeCmp = compareNullableTimestamps(
    parseIsoTimestampMs(candidate.transaction_at ?? candidate.captured_at),
    parseIsoTimestampMs(currentBest.transaction_at ?? currentBest.captured_at),
  );
  if (txTimeCmp !== 0) return txTimeCmp;

  const capturedCmp = compareNullableTimestamps(
    parseIsoTimestampMs(candidate.captured_at),
    parseIsoTimestampMs(currentBest.captured_at),
  );
  if (capturedCmp !== 0) return capturedCmp;

  const createdCmp = compareNullableTimestamps(
    parseIsoTimestampMs(candidate.created_at),
    parseIsoTimestampMs(currentBest.created_at),
  );
  if (createdCmp !== 0) return createdCmp;

  const candidateKey = candidate.id ?? candidate.source_fingerprint ?? "";
  const bestKey = currentBest.id ?? currentBest.source_fingerprint ?? "";
  return candidateKey.localeCompare(bestKey);
}

export function latestParsedBalanceAfter(
  transactions: Iterable<BalanceSortableTransaction>,
): number | null {
  let latestTx: BalanceSortableTransaction | null = null;
  let latestBalance: number | null = null;

  for (const transaction of transactions) {
    const parsedBalance = transaction.current_balance;
    if (parsedBalance == null || !Number.isFinite(parsedBalance)) continue;

    if (
      latestTx === null ||
      compareTransactionsForLatestBalance(transaction, latestTx) > 0
    ) {
      latestTx = transaction;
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
  accountTransactions: readonly BalanceSortableTransaction[];
  bankAccountCount: number;
  cashBalanceDelta: number;
  isCashAccount: boolean;
}): number {
  if (isCashAccount) {
    return roundCurrencyAmount((account.balance ?? 0) + cashBalanceDelta);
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
  accounts: readonly Pick<
    Account,
    "id" | "balance" | "include_in_totals" | "is_dormant"
  >[];
  resolvedBalances?: Readonly<Record<string, number>>;
}): number {
  const sum = accounts
    .filter((account) => account.include_in_totals && !account.is_dormant)
    .reduce(
      (acc, account) =>
        acc + (resolvedBalances[account.id] ?? account.balance ?? 0),
      0,
    );
  return roundCurrencyAmount(sum);
}
