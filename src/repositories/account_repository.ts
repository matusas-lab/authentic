import { batch } from "@legendapp/state";
import { CASH_CONSTANTS } from "../constants/cash_constants";
import { type Account, copyAccountWith, createAccount } from "../models/account";
import type { Bank } from "../models/bank";
import { accountProvider$ } from "../providers/account_provider";
import { businessProvider$ } from "../providers/business_provider";
import { transactionProvider$ } from "../providers/transaction_provider";
import {
  BANK_OWNERSHIP_BY_ID,
  accountNumberCandidates,
  registeredAccountNumbersMatch,
  transactionBelongsToAccount,
} from "../utils/account_identity";
import {
  getActiveBranch,
  getActiveBusiness,
  initializeDefaultBusinessContext,
} from "./business_repository";
import { deleteTransactionsByIds } from "./transaction_repository";

export interface AccountContextOptions {
  businessId?: string;
  branchId?: string | null;
}

export interface AccountLookupOptions extends AccountContextOptions {
  accountId?: string;
  accountNumber?: string;
  bankId?: number;
}

function resolveContext(options?: AccountContextOptions): {
  businessId: string;
  branchId: string | null;
} {
  const activeBusinessId =
    getActiveBusiness()?.id ?? businessProvider$.activeBusinessId.peek();
  const activeBranchId =
    getActiveBranch()?.id ?? businessProvider$.activeBranchId.peek();
  if (options?.businessId) {
    return {
      businessId: options.businessId,
      branchId:
        options.branchId !== undefined ? options.branchId : activeBranchId,
    };
  }
  if (activeBusinessId) {
    return {
      businessId: activeBusinessId,
      branchId:
        options?.branchId !== undefined ? options.branchId : activeBranchId,
    };
  }
  const seeded = initializeDefaultBusinessContext();
  return {
    businessId: seeded.business.id,
    branchId:
      options?.branchId !== undefined ? options.branchId : seeded.branch.id,
  };
}

function belongsToContext(
  account: Account,
  businessId: string,
  branchId: string | null,
): boolean {
  if (account.business_id !== businessId) return false;
  if (branchId == null) return account.branch_id == null;
  return account.branch_id === branchId || account.branch_id == null;
}

function matchesAccountLookup(
  account: Account,
  options: AccountLookupOptions,
): boolean {
  if (options.bankId !== undefined && account.bank_id !== options.bankId) {
    return false;
  }
  if (options.accountId) {
    return account.id === options.accountId;
  }
  if (options.accountNumber) {
    const target = options.accountNumber.trim();
    return accountNumberCandidates(account).some((c) => c === target);
  }
  return false;
}

export function ensureCashAccount(options?: AccountContextOptions): Account {
  const { businessId, branchId } = resolveContext(options);
  const existing = Object.values(accountProvider$.byId.peek()).find(
    (account) =>
      belongsToContext(account, businessId, branchId) &&
      account.bank_id === CASH_CONSTANTS.BANK_ID &&
      accountNumberCandidates(account).includes(
        CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
      ),
  );
  if (existing) return existing;

  const cashAccount = createAccount({
    business_id: businessId,
    branch_id: branchId,
    bank_id: CASH_CONSTANTS.BANK_ID,
    account_number_masked: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
    account_match_key: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
    account_holder_name: CASH_CONSTANTS.DEFAULT_ACCOUNT_HOLDER_NAME,
    balance: 0,
    settled_balance: 0,
    pending_credit: 0,
    is_default: true,
  });

  accountProvider$.byId[cashAccount.id].set(cashAccount);
  return cashAccount;
}

/**
 * Returns accounts scoped to the resolved `(businessId, branchId)` context.
 * Note: passing `branchId: null` matches only business-wide (`branch_id == null`)
 * accounts, not branch-scoped accounts; use `getAllActiveBusinessAccounts` for
 * all branches of a Business.
 */
export function getAccounts(
  options?: AccountContextOptions & { ensureCash?: boolean },
): Account[] {
  const { businessId, branchId } = resolveContext(options);
  if (options?.ensureCash !== false) {
    ensureCashAccount({ businessId, branchId });
  }

  return Object.values(accountProvider$.byId.peek())
    .filter((account) => belongsToContext(account, businessId, branchId))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/**
 * Returns all active accounts across every branch of `businessId`
 * (used by SMS ownership resolution per ADR 0007).
 */
export function getAllActiveBusinessAccounts(businessId: string): Account[] {
  return Object.values(accountProvider$.byId.peek())
    .filter((account) => account.business_id === businessId && account.is_active)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function getAccountsForBank(
  bankId: number,
  options?: AccountContextOptions & { ensureCash?: boolean },
): Account[] {
  return getAccounts(options).filter((account) => account.bank_id === bankId);
}

export function saveAccount(account: Account): Account {
  const ctx = resolveContext({
    businessId: account.business_id,
    branchId: account.branch_id,
  });
  const allAccounts = Object.values(accountProvider$.byId.peek());
  const bankAccounts = allAccounts.filter(
    (candidate) =>
      belongsToContext(candidate, ctx.businessId, ctx.branchId) &&
      candidate.bank_id === account.bank_id,
  );

  const candidates = accountNumberCandidates(account);
  const existing = bankAccounts.find(
    (candidate) =>
      candidate.id === account.id ||
      accountNumberCandidates(candidate).some((c) => candidates.includes(c)),
  );

  if (existing) {
    // Preserve user preferences and learned SIM binding when updating an existing account.
    const updated = copyAccountWith(existing, {
      business_id: ctx.businessId,
      branch_id: account.branch_id ?? existing.branch_id,
      account_number_masked: account.account_number_masked,
      account_match_key: account.account_match_key,
      account_holder_name: account.account_holder_name,
      balance: account.balance,
      settled_balance: account.settled_balance,
      pending_credit: account.pending_credit,
      balance_updated_at:
        account.balance_updated_at ?? existing.balance_updated_at,
      sms_subscription_id:
        account.sms_subscription_id ?? existing.sms_subscription_id,
      include_in_totals: existing.include_in_totals,
      is_dormant: existing.is_dormant,
      is_default: existing.is_default,
    });
    accountProvider$.byId[existing.id].set(updated);
    return updated;
  }

  const created = createAccount({
    ...account,
    business_id: ctx.businessId,
    branch_id: ctx.branchId,
    is_default: bankAccounts.length === 0,
  });
  accountProvider$.byId[created.id].set(created);
  return created;
}

export function saveAllAccounts(accounts: readonly Account[]): void {
  if (accounts.length === 0) return;

  const existingAll = Object.values(accountProvider$.byId.peek());
  const contextKey = (
    bankId: number,
    businessId: string,
    branchId: string | null,
  ) => `${bankId}|${businessId}|${branchId ?? ""}`;

  const banksWithAccounts = new Set<string>();
  const banksWithDefaults = new Set<string>();
  const existingByNumber = new Map<string, Account>();

  for (const row of existingAll) {
    const key = contextKey(row.bank_id, row.business_id, row.branch_id);
    banksWithAccounts.add(key);
    if (row.is_default) banksWithDefaults.add(key);
    for (const candidate of accountNumberCandidates(row)) {
      existingByNumber.set(`${key}|${candidate}`, row);
    }
  }

  const preferredImportedDefaults = new Map<string, string>();
  for (const account of accounts) {
    const ctx = resolveContext({
      businessId: account.business_id,
      branchId: account.branch_id,
    });
    const key = contextKey(account.bank_id, ctx.businessId, ctx.branchId);
    const current = preferredImportedDefaults.get(key);
    if (current == null || account.is_default) {
      preferredImportedDefaults.set(key, account.account_match_key);
    }
  }

  batch(() => {
    for (const account of accounts) {
      const ctx = resolveContext({
        businessId: account.business_id,
        branchId: account.branch_id,
      });
      const key = contextKey(account.bank_id, ctx.businessId, ctx.branchId);
      const alreadyExists = accountNumberCandidates(account).some((candidate) =>
        existingByNumber.has(`${key}|${candidate}`),
      );
      if (alreadyExists) continue;

      const canChooseImportedDefault =
        !banksWithAccounts.has(key) && !banksWithDefaults.has(key);
      const isDefault =
        canChooseImportedDefault &&
        preferredImportedDefaults.get(key) === account.account_match_key;
      if (isDefault) banksWithDefaults.add(key);

      const created = createAccount({
        ...account,
        business_id: ctx.businessId,
        branch_id: ctx.branchId,
        is_default: isDefault,
      });
      accountProvider$.byId[created.id].set(created);
      for (const candidate of accountNumberCandidates(created)) {
        existingByNumber.set(`${key}|${candidate}`, created);
      }
    }
  });
}

export function updateAccountBalanceFromSms({
  accountId,
  balance,
  balanceUpdatedAt,
}: {
  accountId: string;
  balance: number;
  balanceUpdatedAt: string | null;
}): Account | null {
  const existing = accountProvider$.byId.peek()[accountId];
  if (!existing) return null;
  if (!Number.isFinite(balance)) return existing;

  if (existing.balance_updated_at != null) {
    if (balanceUpdatedAt == null) return existing;
    const existingMs = Date.parse(existing.balance_updated_at);
    const incomingMs = Date.parse(balanceUpdatedAt);
    if (
      !Number.isNaN(existingMs) &&
      !Number.isNaN(incomingMs) &&
      incomingMs < existingMs
    ) {
      return existing;
    }
  }

  const updated = copyAccountWith(existing, {
    balance,
    balance_updated_at: balanceUpdatedAt ?? existing.balance_updated_at,
  });
  accountProvider$.byId[existing.id].set(updated);
  return updated;
}

export function bindSmsSubscription({
  accountId,
  accountNumber,
  bankId,
  subscriptionId,
  businessId,
  branchId,
}: AccountLookupOptions & {
  bankId: number;
  subscriptionId: number;
}): boolean {
  if (!Number.isInteger(subscriptionId) || subscriptionId < 0) {
    return false;
  }

  const ctx = resolveContext({ businessId, branchId });
  const bankAccounts = getAccountsForBank(bankId, {
    ...ctx,
    ensureCash: false,
  });

  const target = bankAccounts.find((account) =>
    matchesAccountLookup(account, {
      ...(accountId ? { accountId } : {}),
      ...(accountNumber ? { accountNumber } : {}),
      bankId,
    }),
  );
  if (!target) return false;

  const hasConflict = bankAccounts.some(
    (candidate) =>
      candidate.id !== target.id &&
      candidate.sms_subscription_id === subscriptionId,
  );
  if (hasConflict) return false;

  if (target.sms_subscription_id === subscriptionId) return true;

  accountProvider$.byId[target.id].set(
    copyAccountWith(target, { sms_subscription_id: subscriptionId }),
  );
  return true;
}

export function setDefaultAccount({
  accountId,
  accountNumber,
  bankId,
  businessId,
  branchId,
}: AccountLookupOptions & { bankId: number }): boolean {
  const ctx = resolveContext({ businessId, branchId });
  const bankAccounts = getAccountsForBank(bankId, {
    ...ctx,
    ensureCash: false,
  });
  const target = bankAccounts.find((account) =>
    matchesAccountLookup(account, {
      ...(accountId ? { accountId } : {}),
      ...(accountNumber ? { accountNumber } : {}),
      bankId,
    }),
  );
  if (!target) return false;

  batch(() => {
    for (const account of bankAccounts) {
      const nextDefault = account.id === target.id;
      if (account.is_default !== nextDefault) {
        accountProvider$.byId[account.id].set(
          copyAccountWith(account, { is_default: nextDefault }),
        );
      }
    }
  });
  return true;
}

export function updateAccountPreferences({
  accountId,
  accountNumber,
  bankId,
  includeInTotals,
  isDormant,
  businessId,
  branchId,
}: AccountLookupOptions & {
  includeInTotals?: boolean;
  isDormant?: boolean;
}): boolean {
  if (includeInTotals === undefined && isDormant === undefined) {
    return false;
  }

  const ctx = resolveContext({ businessId, branchId });
  const accounts = getAccounts({ ...ctx, ensureCash: false });
  const target = accounts.find((account) =>
    matchesAccountLookup(account, {
      ...(accountId ? { accountId } : {}),
      ...(accountNumber ? { accountNumber } : {}),
      ...(bankId !== undefined ? { bankId } : {}),
    }),
  );
  if (!target) return false;

  const nextDormant = isDormant ?? target.is_dormant;
  const nextIncludeInTotals =
    isDormant === true ? false : (includeInTotals ?? target.include_in_totals);

  accountProvider$.byId[target.id].set(
    copyAccountWith(target, {
      include_in_totals: nextIncludeInTotals,
      is_dormant: nextDormant,
    }),
  );
  return true;
}

export function accountExists(
  accountNumber: string,
  bankId: number,
  banks?: readonly Bank[],
  options?: AccountContextOptions,
): boolean {
  const accounts = getAccountsForBank(bankId, {
    ...options,
    ensureCash: false,
  });
  const bankInfo = banks?.find((b) => b.id === bankId) ?? null;

  if (bankInfo == null) {
    const target = accountNumber.trim();
    return accounts.some((account) =>
      accountNumberCandidates(account).includes(target),
    );
  }

  return accounts.some((account) =>
    accountNumberCandidates(account).some((candidate) =>
      registeredAccountNumbersMatch(bankInfo, candidate, accountNumber),
    ),
  );
}

function ensureDefaultAccountForBank(
  bankId: number,
  businessId: string,
  branchId: string | null,
): void {
  const remaining = getAccountsForBank(bankId, {
    businessId,
    branchId,
    ensureCash: false,
  });
  if (remaining.length === 0 || remaining.some((a) => a.is_default)) {
    return;
  }
  const first = remaining[0]!;
  accountProvider$.byId[first.id].set(
    copyAccountWith(first, { is_default: true }),
  );
}

export function deleteAccount({
  accountId,
  accountNumber,
  bankId,
  businessId,
  branchId,
}: AccountLookupOptions & { bankId: number }): void {
  const ctx = resolveContext({ businessId, branchId });
  const bankAccounts = getAccountsForBank(bankId, {
    ...ctx,
    ensureCash: false,
  });
  const target = bankAccounts.find((account) =>
    matchesAccountLookup(account, {
      ...(accountId ? { accountId } : {}),
      ...(accountNumber ? { accountNumber } : {}),
      bankId,
    }),
  );
  if (!target) return;

  const isDeletingFinalAccount = bankAccounts.length <= 1;
  const bankInfo = BANK_OWNERSHIP_BY_ID.get(bankId) ?? null;
  const txIdsToDelete: string[] = [];
  for (const tx of Object.values(transactionProvider$.byId.peek())) {
    if (tx.business_id !== ctx.businessId || tx.bank_id !== bankId) {
      continue;
    }
    if (isDeletingFinalAccount) {
      txIdsToDelete.push(tx.id);
      continue;
    }
    if (
      tx.account_id === target.id ||
      (bankInfo != null &&
        transactionBelongsToAccount({
          transaction: tx,
          account: target,
          bank: bankInfo,
          accounts: bankAccounts,
        }))
    ) {
      txIdsToDelete.push(tx.id);
    }
  }

  batch(() => {
    if (txIdsToDelete.length > 0) {
      deleteTransactionsByIds(txIdsToDelete);
    }
    accountProvider$.byId[target.id].delete();
    ensureDefaultAccountForBank(bankId, ctx.businessId, ctx.branchId);
  });
}

export function clearAccounts(): void {
  accountProvider$.byId.set({});
}

export function clearBanks(bankIds: ReadonlySet<number>): void {
  if (bankIds.size === 0) return;
  const all = Object.values(accountProvider$.byId.peek());
  batch(() => {
    for (const account of all) {
      if (bankIds.has(account.bank_id)) {
        accountProvider$.byId[account.id].delete();
      }
    }
  });
}

