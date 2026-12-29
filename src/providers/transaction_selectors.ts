import { computed } from "@legendapp/state";
import { CASH_CONSTANTS } from "../constants/cash_constants";
import type { Account } from "../models/account";
import type { Transaction } from "../models/transaction";
import { getCachedOrBundledBanksSync } from "../services/bank_config_service";
import {
  includedAccountBalanceTotal,
  resolveDisplayedAccountBalance,
  roundCurrencyAmount,
  transactionBalanceDelta,
} from "../utils/account_balance_resolver";
import {
  BANK_OWNERSHIP_BY_ID,
  transactionBelongsToAccount,
} from "../utils/account_identity";
import { getBankShortLabel } from "../utils/formatters";
import {
  type SelfTransferContext,
  buildSelfTransferLabelByReference,
  isSelfTransferTransaction,
} from "../utils/self_transfer_utils";
import {
  transactionExpenseAmount,
  transactionIncomeAmount,
} from "../utils/transaction_amounts";
import { accountList$ } from "./account_provider";
import { categoryProvider$ } from "./category_provider";
import { transactionList$ } from "./transaction_provider";

export const selfTransferLabelByReference$ = computed<Record<string, string>>(
  () =>
    buildSelfTransferLabelByReference({
      transactions: transactionList$.get(),
      banks: getCachedOrBundledBanksSync(),
      accounts: accountList$.get(),
    }),
);

export interface TransactionTotals {
  readonly income: number;
  readonly expense: number;
}

export interface TransactionTrendSeries {
  readonly incomePoints: readonly number[];
  readonly expensePoints: readonly number[];
  readonly maxValue: number;
  readonly totalIncome: number;
  readonly totalExpense: number;
}

export interface HomeDashboardMetrics {
  readonly todayCashFlowTotals: TransactionTotals;
  readonly weekCashFlowTotals: TransactionTotals;
  readonly weekTrendSeries: TransactionTrendSeries;
  readonly monthTrendSeries: TransactionTrendSeries;
}

function buildTrendSeriesFromBuckets(
  income: readonly number[],
  expense: readonly number[],
): TransactionTrendSeries {
  const totalIncome = income.reduce((sum, v) => sum + v, 0);
  const totalExpense = expense.reduce((sum, v) => sum + v, 0);
  const maxValue = Math.max(0, ...income, ...expense);

  return {
    incomePoints: [...income],
    expensePoints: [...expense],
    maxValue,
    totalIncome,
    totalExpense,
  };
}

function startOfLocalDayMs(date: Date): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function computeHomeDashboardMetrics(
  transactions: readonly Transaction[],
  now: Date = new Date(),
  selfTransferContext: SelfTransferContext = {},
): HomeDashboardMetrics {
  const todayStartMs = startOfLocalDayMs(now);
  const tomorrowStartMs = todayStartMs + MS_PER_DAY;
  const weekStartMs = todayStartMs - 6 * MS_PER_DAY;
  const last30StartMs = todayStartMs - 29 * MS_PER_DAY;

  let todayCashIn = 0;
  let todayCashOut = 0;
  let weekCashIn = 0;
  let weekCashOut = 0;

  const weekIncomeBuckets = new Array<number>(7).fill(0);
  const weekExpenseBuckets = new Array<number>(7).fill(0);
  const monthIncomeBuckets = new Array<number>(30).fill(0);
  const monthExpenseBuckets = new Array<number>(30).fill(0);

  for (const tx of transactions) {
    const rawTime = tx.transaction_at ?? tx.captured_at;
    const parsed = new Date(rawTime);
    if (Number.isNaN(parsed.getTime())) continue;

    const dateOnlyMs = startOfLocalDayMs(parsed);
    const isToday = dateOnlyMs >= todayStartMs && dateOnlyMs < tomorrowStartMs;
    const isWeek = dateOnlyMs >= weekStartMs && dateOnlyMs <= todayStartMs;
    const isLast30 = dateOnlyMs >= last30StartMs && dateOnlyMs <= todayStartMs;

    const isSelfTransfer = isSelfTransferTransaction(tx, selfTransferContext);
    const cashIn = transactionIncomeAmount(tx, { isSelfTransfer });
    const cashOut = transactionExpenseAmount(tx, { isSelfTransfer });

    if (isToday) {
      todayCashIn += cashIn;
      todayCashOut += cashOut;
    }

    if (isWeek) {
      weekCashIn += cashIn;
      weekCashOut += cashOut;
      const weekIndex = Math.round((dateOnlyMs - weekStartMs) / MS_PER_DAY);
      if (weekIndex >= 0 && weekIndex < 7) {
        weekIncomeBuckets[weekIndex] += cashIn;
        weekExpenseBuckets[weekIndex] += cashOut;
      }
    }

    if (isLast30) {
      const monthIndex = Math.round((dateOnlyMs - last30StartMs) / MS_PER_DAY);
      if (monthIndex >= 0 && monthIndex < 30) {
        monthIncomeBuckets[monthIndex] += cashIn;
        monthExpenseBuckets[monthIndex] += cashOut;
      }
    }
  }

  return {
    todayCashFlowTotals: { income: todayCashIn, expense: todayCashOut },
    weekCashFlowTotals: { income: weekCashIn, expense: weekCashOut },
    weekTrendSeries: buildTrendSeriesFromBuckets(
      weekIncomeBuckets,
      weekExpenseBuckets,
    ),
    monthTrendSeries: buildTrendSeriesFromBuckets(
      monthIncomeBuckets,
      monthExpenseBuckets,
    ),
  };
}

export const homeDashboardMetrics$ = computed<HomeDashboardMetrics>(() =>
  computeHomeDashboardMetrics(transactionList$.get(), new Date(), {
    selfTransferLabelByReference: selfTransferLabelByReference$.get(),
    categoriesById: categoryProvider$.byId.get(),
  }),
);

export interface BankSummary {
  readonly bankId: number;
  readonly accountCount: number;
  readonly totalBalance: number;
  readonly totalCredit: number;
  readonly totalDebit: number;
  readonly hasAccountsIncludedInTotalBalance: boolean;
}

export interface AccountsOverviewSummary {
  readonly bankCount: number;
  readonly accountCount: number;
  readonly transactionCount: number;
  readonly totalBalance: number;
  readonly totalCredit: number;
  readonly totalDebit: number;
}

function resolveBankAccountBalances(
  bankId: number,
  bankAccounts: readonly Account[],
  bankTxs: readonly Transaction[],
): {
  isCashBank: boolean;
  includedAccounts: Account[];
  accountTxsById: Record<string, Transaction[]>;
  resolvedBalances: Record<string, number>;
  totalBalance: number;
} {
  const isCashBank = bankId === CASH_CONSTANTS.BANK_ID;
  const bankInfo = BANK_OWNERSHIP_BY_ID.get(bankId) ?? null;
  const includedAccounts = bankAccounts.filter(
    (account) => account.include_in_totals && !account.is_dormant,
  );
  const accountTxsById: Record<string, Transaction[]> = {};
  const resolvedBalances: Record<string, number> = {};

  for (const account of bankAccounts) {
    const accountTxs = bankTxs.filter(
      (tx) =>
        tx.account_id === account.id ||
        (bankInfo != null &&
          transactionBelongsToAccount({
            transaction: tx,
            account,
            bank: bankInfo,
            accounts: bankAccounts,
          })),
    );
    accountTxsById[account.id] = accountTxs;
    const cashBalanceDelta = accountTxs.reduce(
      (sum, tx) => sum + transactionBalanceDelta(tx),
      0,
    );
    resolvedBalances[account.id] = resolveDisplayedAccountBalance({
      account,
      accountTransactions: accountTxs,
      bankAccountCount: bankAccounts.length,
      cashBalanceDelta,
      isCashAccount: isCashBank,
    });
  }

  // Totals parity (`transaction_provider.dart`): for Cash bank, add bank-level
  // cashBalance to includedAccountBalanceTotal(includedAccounts) when non-empty.
  const cashBankBalance = bankTxs.reduce(
    (sum, tx) => sum + transactionBalanceDelta(tx),
    0,
  );
  const totalBalance = isCashBank
    ? includedAccounts.length === 0
      ? 0
      : roundCurrencyAmount(
          includedAccountBalanceTotal({ accounts: includedAccounts }) +
            cashBankBalance,
        )
    : includedAccountBalanceTotal({
        accounts: includedAccounts,
        resolvedBalances,
      });

  return {
    isCashBank,
    includedAccounts,
    accountTxsById,
    resolvedBalances,
    totalBalance,
  };
}

export function computeBankSummaries(
  accounts: readonly Account[],
  transactions: readonly Transaction[],
  selfTransferContext: SelfTransferContext = {},
): BankSummary[] {
  const grouped = new Map<number, Account[]>();
  for (const account of accounts) {
    const bucket = grouped.get(account.bank_id) ?? [];
    bucket.push(account);
    grouped.set(account.bank_id, bucket);
  }

  const summaries: BankSummary[] = [];

  for (const [bankId, bankAccounts] of grouped.entries()) {
    const bankTxs = transactions.filter((tx) => tx.bank_id === bankId);
    const { includedAccounts, totalBalance } = resolveBankAccountBalances(
      bankId,
      bankAccounts,
      bankTxs,
    );

    let totalCredit = 0;
    let totalDebit = 0;
    for (const tx of bankTxs) {
      const isSelfTransfer = isSelfTransferTransaction(tx, selfTransferContext);
      totalCredit += transactionIncomeAmount(tx, { isSelfTransfer });
      totalDebit += transactionExpenseAmount(tx, { isSelfTransfer });
    }

    summaries.push({
      bankId,
      accountCount: bankAccounts.length,
      totalBalance,
      totalCredit: roundCurrencyAmount(totalCredit),
      totalDebit: roundCurrencyAmount(totalDebit),
      hasAccountsIncludedInTotalBalance: includedAccounts.length > 0,
    });
  }

  return summaries.sort((a, b) => {
    if (a.bankId === CASH_CONSTANTS.BANK_ID) return -1;
    if (b.bankId === CASH_CONSTANTS.BANK_ID) return 1;
    const labelA = getBankShortLabel(a.bankId).toLowerCase();
    const labelB = getBankShortLabel(b.bankId).toLowerCase();
    const cmp = labelA.localeCompare(labelB);
    return cmp !== 0 ? cmp : a.bankId - b.bankId;
  });
}

export function computeAccountsOverviewSummary(
  bankSummaries: readonly BankSummary[],
  accounts: readonly Account[],
  transactions: readonly Transaction[],
): AccountsOverviewSummary {
  const totalBalance = roundCurrencyAmount(
    bankSummaries
      .filter((bank) => bank.bankId !== CASH_CONSTANTS.BANK_ID)
      .reduce((sum, bank) => sum + bank.totalBalance, 0),
  );
  const totalCredit = roundCurrencyAmount(
    bankSummaries.reduce((sum, bank) => sum + bank.totalCredit, 0),
  );
  const totalDebit = roundCurrencyAmount(
    bankSummaries.reduce((sum, bank) => sum + bank.totalDebit, 0),
  );

  return {
    bankCount: bankSummaries.length,
    accountCount: accounts.length,
    transactionCount: transactions.length,
    totalBalance,
    totalCredit,
    totalDebit,
  };
}

export interface AccountDetailSummary {
  readonly account: Account;
  readonly displayedBalance: number;
  readonly transactionCount: number;
  readonly totalCredit: number;
  readonly totalDebit: number;
  readonly isCash: boolean;
}

export interface BankDetailSnapshot {
  readonly bankId: number;
  readonly isCash: boolean;
  readonly totalBalance: number;
  readonly totalCredit: number;
  readonly totalDebit: number;
  readonly accounts: readonly AccountDetailSummary[];
  readonly unmatchedTransactions: readonly Transaction[];
  readonly unmatchedCredit: number;
  readonly unmatchedDebit: number;
}

export function computeBankDetailSnapshot(
  bankId: number,
  accounts: readonly Account[],
  transactions: readonly Transaction[],
  selfTransferContext: SelfTransferContext = {},
): BankDetailSnapshot {
  const bankAccounts = accounts.filter((a) => a.bank_id === bankId);
  const bankTxs = transactions.filter((tx) => tx.bank_id === bankId);

  const { isCashBank: isCash, accountTxsById, resolvedBalances, totalBalance } =
    resolveBankAccountBalances(bankId, bankAccounts, bankTxs);

  const matchedTxIds = new Set<string>();
  const accountDetails: AccountDetailSummary[] = [];

  for (const account of bankAccounts) {
    const accountTxs = accountTxsById[account.id] ?? [];
    let totalCredit = 0;
    let totalDebit = 0;
    for (const tx of accountTxs) {
      const isSelfTransfer = isSelfTransferTransaction(tx, selfTransferContext);
      matchedTxIds.add(tx.id);
      totalCredit += transactionIncomeAmount(tx, { isSelfTransfer });
      totalDebit += transactionExpenseAmount(tx, { isSelfTransfer });
    }

    accountDetails.push({
      account,
      displayedBalance: resolvedBalances[account.id] ?? account.balance ?? 0,
      transactionCount: accountTxs.length,
      totalCredit: roundCurrencyAmount(totalCredit),
      totalDebit: roundCurrencyAmount(totalDebit),
      isCash,
    });
  }

  const unmatchedTransactions = isCash
    ? []
    : bankTxs.filter((tx) => !matchedTxIds.has(tx.id));

  let unmatchedCredit = 0;
  let unmatchedDebit = 0;
  for (const tx of unmatchedTransactions) {
    const isSelfTransfer = isSelfTransferTransaction(tx, selfTransferContext);
    unmatchedCredit += transactionIncomeAmount(tx, { isSelfTransfer });
    unmatchedDebit += transactionExpenseAmount(tx, { isSelfTransfer });
  }

  let bankCredit = 0;
  let bankDebit = 0;
  for (const tx of bankTxs) {
    const isSelfTransfer = isSelfTransferTransaction(tx, selfTransferContext);
    bankCredit += transactionIncomeAmount(tx, { isSelfTransfer });
    bankDebit += transactionExpenseAmount(tx, { isSelfTransfer });
  }

  return {
    bankId,
    isCash,
    totalBalance,
    totalCredit: roundCurrencyAmount(bankCredit),
    totalDebit: roundCurrencyAmount(bankDebit),
    accounts: accountDetails,
    unmatchedTransactions,
    unmatchedCredit: roundCurrencyAmount(unmatchedCredit),
    unmatchedDebit: roundCurrencyAmount(unmatchedDebit),
  };
}

export const bankSummaries$ = computed<BankSummary[]>(() =>
  computeBankSummaries(accountList$.get(), transactionList$.get(), {
    selfTransferLabelByReference: selfTransferLabelByReference$.get(),
    categoriesById: categoryProvider$.byId.get(),
  }),
);

export const bankDetailByBankId$ = computed<Record<number, BankDetailSnapshot>>(
  () => {
    const accounts = accountList$.get();
    const transactions = transactionList$.get();
    const summaries = bankSummaries$.get();
    const selfTransferContext: SelfTransferContext = {
      selfTransferLabelByReference: selfTransferLabelByReference$.get(),
      categoriesById: categoryProvider$.byId.get(),
    };
    const outcome: Record<number, BankDetailSnapshot> = {};
    for (const summary of summaries) {
      outcome[summary.bankId] = computeBankDetailSnapshot(
        summary.bankId,
        accounts,
        transactions,
        selfTransferContext,
      );
    }
    return outcome;
  },
);

export const accountsOverviewSummary$ = computed<AccountsOverviewSummary>(() =>
  computeAccountsOverviewSummary(
    bankSummaries$.get(),
    accountList$.get(),
    transactionList$.get(),
  ),
);
