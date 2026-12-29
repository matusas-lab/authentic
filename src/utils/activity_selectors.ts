import type { Account } from "@/models/account";
import type { Transaction } from "@/models/transaction";
import type { AppCalendarMode } from "@/providers/business_provider";
import {
  type AccountDetailTypeFilter,
  endOfDayMs,
  getEffectiveTransactionDate,
  groupTransactionsByDate,
  isCreditTransaction,
  isDebitTransaction,
  matchesCategoryFilter,
  matchesTransactionAccount,
  matchesTransactionSearch,
  startOfDayMs,
  type TransactionDateGroup,
} from "@/utils/account_detail_selectors";
import { getBankShortLabel } from "@/utils/formatters";
import {
  type SelfTransferContext,
  isSelfTransferTransaction,
} from "@/utils/self_transfer_utils";
import {
  transactionExpenseAmount,
  transactionIncomeAmount,
} from "@/utils/transaction_amounts";

export type ActivityTypeFilter = AccountDetailTypeFilter;

export const ACTIVITY_PAGE_SIZE = 20;

export interface ActivityTransactionsFilter {
  readonly typeFilter: ActivityTypeFilter;
  readonly bankId: number | null;
  readonly accountId: string | null;
  readonly categoryIds: readonly string[];
  readonly minAmount: number | null;
  readonly maxAmount: number | null;
  readonly startDate: Date | null;
  readonly endDate: Date | null;
  readonly searchTerm: string;
}

export const DEFAULT_ACTIVITY_FILTER: ActivityTransactionsFilter = {
  typeFilter: "ALL",
  bankId: null,
  accountId: null,
  categoryIds: [],
  minAmount: null,
  maxAmount: null,
  startDate: null,
  endDate: null,
  searchTerm: "",
};

export interface ActivityLedgerSnapshot {
  readonly transactions: readonly Transaction[];
  readonly pageItems: readonly Transaction[];
  readonly dateGroups: readonly TransactionDateGroup[];
  readonly totalIncome: number;
  readonly totalExpenses: number;
  readonly count: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly activeFilterCount: number;
}

export function countActiveActivityFilters(
  filter: ActivityTransactionsFilter,
): number {
  let count = 0;
  if (filter.typeFilter !== "ALL") count += 1;
  if (filter.bankId !== null) count += 1;
  if (filter.accountId !== null) count += 1;
  if (filter.categoryIds.length > 0) count += 1;
  if (filter.minAmount !== null || filter.maxAmount !== null) count += 1;
  if (filter.startDate !== null || filter.endDate !== null) count += 1;
  return count;
}

export function computeActivityLedgerSnapshot(
  allTransactions: readonly Transaction[],
  allAccounts: readonly Account[],
  filter: ActivityTransactionsFilter,
  requestedPage: number = 1,
  pageSize: number = ACTIVITY_PAGE_SIZE,
  calendarMode: AppCalendarMode = "gc",
  selfTransferContext: SelfTransferContext = {},
): ActivityLedgerSnapshot {
  const normalizedSearch = filter.searchTerm.trim().toLowerCase();
  const selectedCategorySet = new Set(filter.categoryIds);
  const startMs = filter.startDate ? startOfDayMs(filter.startDate) : null;
  const endMs = filter.endDate ? endOfDayMs(filter.endDate) : null;

  const selectedAccount = filter.accountId
    ? (allAccounts.find((a) => a.id === filter.accountId) ?? null)
    : null;
  const selectedAccountBankPeers = selectedAccount
    ? allAccounts.filter((a) => a.bank_id === selectedAccount.bank_id)
    : [];

  const matched = allTransactions.filter((tx) => {
    if (filter.typeFilter === "CREDIT" && !isCreditTransaction(tx)) {
      return false;
    }
    if (filter.typeFilter === "DEBIT" && !isDebitTransaction(tx)) {
      return false;
    }

    if (filter.bankId !== null && tx.bank_id !== filter.bankId) {
      return false;
    }

    if (filter.accountId !== null) {
      if (!selectedAccount) return false;
      if (
        !matchesTransactionAccount(
          tx,
          selectedAccount,
          selectedAccountBankPeers,
        )
      ) {
        return false;
      }
    }

    const absAmount = Math.abs(tx.amount ?? 0);
    if (filter.minAmount !== null && absAmount < filter.minAmount) {
      return false;
    }
    if (filter.maxAmount !== null && absAmount > filter.maxAmount) {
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
  for (const tx of sorted) {
    const isSelfTransfer = isSelfTransferTransaction(tx, selfTransferContext);
    totalIncome += transactionIncomeAmount(tx, { isSelfTransfer });
    totalExpenses += transactionExpenseAmount(tx, { isSelfTransfer });
  }

  const safePageSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(sorted.length / safePageSize));
  const page = Math.min(totalPages, Math.max(1, requestedPage));
  const startIndex = (page - 1) * safePageSize;
  const pageItems = sorted.slice(startIndex, startIndex + safePageSize);
  const dateGroups = groupTransactionsByDate(pageItems, calendarMode);

  return {
    transactions: sorted,
    pageItems,
    dateGroups,
    totalIncome,
    totalExpenses,
    count: sorted.length,
    page,
    pageSize: safePageSize,
    totalPages,
    activeFilterCount: countActiveActivityFilters(filter),
  };
}

export type PaginationToken = number | "ellipsis";

export function buildVisiblePageNumbers(
  currentPage: number,
  totalPages: number,
  maxButtons: number = 5,
): PaginationToken[] {
  const safeTotal = Math.max(1, Math.floor(totalPages));
  const safeMax = Math.max(3, Math.floor(maxButtons));
  const safeCurrent = Math.min(safeTotal, Math.max(1, Math.floor(currentPage)));

  if (safeTotal <= safeMax) {
    return Array.from({ length: safeTotal }, (_, idx) => idx + 1);
  }

  const innerSlots = Math.max(1, safeMax - 2);
  let windowStart = Math.max(2, safeCurrent - Math.floor(innerSlots / 2));
  let windowEnd = windowStart + innerSlots - 1;
  if (windowEnd >= safeTotal) {
    windowEnd = safeTotal - 1;
    windowStart = Math.max(2, windowEnd - innerSlots + 1);
  }

  const tokens: PaginationToken[] = [1];
  if (windowStart === 3) {
    tokens.push(2);
  } else if (windowStart > 3) {
    tokens.push("ellipsis");
  }

  for (let p = windowStart; p <= windowEnd; p += 1) {
    tokens.push(p);
  }

  if (windowEnd === safeTotal - 2) {
    tokens.push(safeTotal - 1);
  } else if (windowEnd < safeTotal - 2) {
    tokens.push("ellipsis");
  }

  tokens.push(safeTotal);
  return tokens;
}

export function resolveActivityAccountLabel(
  tx: Transaction,
  accountsById: Record<string, Account>,
): string {
  if (tx.account_id && accountsById[tx.account_id]) {
    const acc = accountsById[tx.account_id];
    const numberLabel = acc.account_number_masked || acc.account_match_key;
    return numberLabel
      ? `${acc.account_holder_name} (${numberLabel})`
      : acc.account_holder_name;
  }
  if (tx.owner_account_number) return tx.owner_account_number;
  if (tx.account_number) return tx.account_number;
  if (tx.bank_id !== null) return `${getBankShortLabel(tx.bank_id)} (Unassigned)`;
  return "Unassigned";
}
