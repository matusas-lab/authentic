import { CASH_CONSTANTS } from "@/constants/cash_constants";
import {
  BANK_OWNERSHIP_BY_ID,
  accountNumbersMatch,
  transactionBelongsToAccount,
} from "@/utils/account_identity";
import { formatCalendarDate } from "@/utils/date_formatter";
import {
  type SelfTransferContext,
  isSelfTransferTransaction,
} from "@/utils/self_transfer_utils";
import {
  transactionExpenseAmount,
  transactionIncomeAmount,
} from "@/utils/transaction_amounts";

import type { Account } from "@/models/account";
import type { Transaction } from "@/models/transaction";
import type { AppCalendarMode } from "@/providers/business_provider";

export function isCreditTransaction(tx: Transaction): boolean {
  return (tx.type ?? "").toUpperCase() === "CREDIT";
}

export function isDebitTransaction(tx: Transaction): boolean {
  return (tx.type ?? "").toUpperCase() === "DEBIT";
}

export function getEffectiveTransactionDate(tx: Transaction): Date | null {
  const raw = tx.transaction_at ?? tx.sms_received_at ?? tx.captured_at;
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export type AccountDetailTypeFilter = "ALL" | "CREDIT" | "DEBIT";

export interface AccountTransactionsFilter {
  readonly typeFilter: AccountDetailTypeFilter;
  readonly searchTerm: string;
  readonly categoryIds: readonly string[];
  readonly startDate: Date | null;
  readonly endDate: Date | null;
}

export interface TransactionDateGroup {
  readonly dateKey: string;
  readonly label: string;
  readonly items: readonly Transaction[];
}

export interface AccountTransactionsSnapshot {
  readonly transactions: readonly Transaction[];
  readonly totalIncome: number;
  readonly totalExpenses: number;
  readonly count: number;
  readonly dateGroups: readonly TransactionDateGroup[];
}

export const UNCATEGORIZED_FILTER_ID = "__uncategorized__";

export function formatDateKey(date: Date): string {
  if (Number.isNaN(date.getTime())) {
    return "unknown";
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatDateHeaderLabel(
  date: Date,
  calendarMode: AppCalendarMode = "gc",
): string {
  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }
  return formatCalendarDate(date, calendarMode);
}

export function startOfDayMs(date: Date): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    0,
    0,
    0,
    0,
  ).getTime();
}

export function endOfDayMs(date: Date): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    23,
    59,
    59,
    999,
  ).getTime();
}

export function matchesCategoryFilter(
  tx: Transaction,
  selectedCategorySet: ReadonlySet<string>,
): boolean {
  if (selectedCategorySet.size === 0) return true;
  const catId = tx.category_id;
  const matchesUncategorized =
    !catId && selectedCategorySet.has(UNCATEGORIZED_FILTER_ID);
  const matchesSelected = catId ? selectedCategorySet.has(catId) : false;
  return matchesUncategorized || matchesSelected;
}

export function matchesTransactionSearch(
  tx: Transaction,
  normalizedSearch: string,
): boolean {
  if (normalizedSearch.length === 0) return true;
  const haystack = [
    tx.creditor,
    tx.receiver,
    tx.reference,
    tx.note,
    String(tx.amount),
  ]
    .filter((part): part is string => Boolean(part))
    .join(" ")
    .toLowerCase();
  return haystack.includes(normalizedSearch);
}

function appendTransactionToDateGroup(
  groupsByKey: Map<string, { label: string; items: Transaction[] }>,
  tx: Transaction,
  calendarMode: AppCalendarMode,
): void {
  const txDate = getEffectiveTransactionDate(tx);
  const key = txDate ? formatDateKey(txDate) : "unknown";
  let group = groupsByKey.get(key);
  if (!group) {
    group = {
      label: txDate ? formatDateHeaderLabel(txDate, calendarMode) : "Unknown date",
      items: [],
    };
    groupsByKey.set(key, group);
  }
  group.items.push(tx);
}

export function groupTransactionsByDate(
  transactions: readonly Transaction[],
  calendarMode: AppCalendarMode = "gc",
): TransactionDateGroup[] {
  const groupsByKey = new Map<
    string,
    { label: string; items: Transaction[] }
  >();

  for (const tx of transactions) {
    appendTransactionToDateGroup(groupsByKey, tx, calendarMode);
  }

  return Array.from(groupsByKey.entries()).map(([dateKey, group]) => ({
    dateKey,
    label: group.label,
    items: group.items,
  }));
}

export type LedgerListRow =
  | {
      readonly kind: "header";
      readonly key: string;
      readonly dateKey: string;
      readonly label: string;
    }
  | {
      readonly kind: "transaction";
      readonly key: string;
      readonly transaction: Transaction;
    };

export function flattenDateGroupsForList(
  dateGroups: readonly TransactionDateGroup[],
): LedgerListRow[] {
  const rows: LedgerListRow[] = [];
  for (const group of dateGroups) {
    rows.push({
      kind: "header",
      key: `hdr:${group.dateKey}`,
      dateKey: group.dateKey,
      label: group.label,
    });
    for (const tx of group.items) {
      rows.push({
        kind: "transaction",
        key: `tx:${tx.id}`,
        transaction: tx,
      });
    }
  }
  return rows;
}

export function getTransactionCounterparty(tx: Transaction): string {
  const creditor = tx.creditor?.trim();
  const receiver = tx.receiver?.trim();
  if (isCreditTransaction(tx)) {
    return creditor || receiver || tx.note?.trim() || "Unknown sender";
  }
  return receiver || creditor || tx.note?.trim() || "Unknown recipient";
}

export function matchesTransactionAccount(
  tx: Transaction,
  account: Account,
  bankAccounts: readonly Account[] = [account],
): boolean {
  if (tx.account_id === account.id) {
    return true;
  }
  if (tx.bank_id !== account.bank_id) {
    return false;
  }
  if (account.bank_id === CASH_CONSTANTS.BANK_ID) {
    return true;
  }
  const bankInfo = BANK_OWNERSHIP_BY_ID.get(account.bank_id);
  if (bankInfo != null) {
    const scopedAccounts = bankAccounts.filter(
      (a) => a.bank_id === account.bank_id,
    );
    return transactionBelongsToAccount({
      transaction: tx,
      account,
      bank: bankInfo,
      accounts: scopedAccounts.length > 0 ? scopedAccounts : [account],
    });
  }
  if (tx.account_id != null) {
    return false;
  }
  const txNumber = tx.owner_account_number ?? tx.account_number;
  if (!txNumber) {
    return false;
  }
  const bankMeta = {
    sim_based: false,
    uniform_masking: false,
    mask_pattern: null,
  };
  return (
    accountNumbersMatch(bankMeta, txNumber, account.account_match_key) ||
    accountNumbersMatch(bankMeta, txNumber, account.account_number_masked)
  );
}

export function computeAccountTransactionsSnapshot(
  allTransactions: readonly Transaction[],
  account: Account,
  filter: AccountTransactionsFilter,
  bankAccounts: readonly Account[] = [account],
  calendarMode: AppCalendarMode = "gc",
  selfTransferContext: SelfTransferContext = {},
): AccountTransactionsSnapshot {
  const normalizedSearch = filter.searchTerm.trim().toLowerCase();
  const selectedCategorySet = new Set(filter.categoryIds);
  const startMs = filter.startDate ? startOfDayMs(filter.startDate) : null;
  const endMs = filter.endDate ? endOfDayMs(filter.endDate) : null;

  const matched = allTransactions.filter((tx) => {
    if (!matchesTransactionAccount(tx, account, bankAccounts)) {
      return false;
    }

    if (filter.typeFilter === "CREDIT" && !isCreditTransaction(tx)) {
      return false;
    }
    if (filter.typeFilter === "DEBIT" && !isDebitTransaction(tx)) {
      return false;
    }

    const txDate = getEffectiveTransactionDate(tx);
    if (startMs !== null && (!txDate || txDate.getTime() < startMs)) {
      return false;
    }
    if (endMs !== null && (!txDate || txDate.getTime() > endMs)) {
      return false;
    }

    if (!matchesCategoryFilter(tx, selectedCategorySet)) {
      return false;
    }

    if (!matchesTransactionSearch(tx, normalizedSearch)) {
      return false;
    }

    return true;
  });

  const sorted = [...matched].sort((a, b) => {
    const aMs = getEffectiveTransactionDate(a)?.getTime() ?? 0;
    const bMs = getEffectiveTransactionDate(b)?.getTime() ?? 0;
    return bMs - aMs;
  });

  let totalIncome = 0;
  let totalExpenses = 0;
  const groupsByKey = new Map<
    string,
    { label: string; items: Transaction[] }
  >();

  for (const tx of sorted) {
    const isSelfTransfer = isSelfTransferTransaction(tx, selfTransferContext);
    totalIncome += transactionIncomeAmount(tx, { isSelfTransfer });
    totalExpenses += transactionExpenseAmount(tx, { isSelfTransfer });

    appendTransactionToDateGroup(groupsByKey, tx, calendarMode);
  }

  const dateGroups: TransactionDateGroup[] = Array.from(
    groupsByKey.entries(),
  ).map(([dateKey, group]) => ({
    dateKey,
    label: group.label,
    items: group.items,
  }));

  return {
    transactions: sorted,
    totalIncome,
    totalExpenses,
    count: sorted.length,
    dateGroups,
  };
}
