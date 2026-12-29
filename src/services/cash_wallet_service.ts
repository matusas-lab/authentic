import { batch } from "@legendapp/state";
import { CASH_CONSTANTS } from "../constants/cash_constants";
import { copyAccountWith } from "../models/account";
import { generateUuidV4, nowIsoString } from "../models/_id";
import {
  type Transaction,
  createTransaction,
  manualOwnerAssignment,
} from "../models/transaction";
import {
  ensureCashAccount,
  getAccountsForBank,
  saveAccount,
} from "../repositories/account_repository";
import {
  ensureDefaultCategories,
} from "../repositories/category_repository";
import {
  getAllTransactions,
  upsertTransaction,
} from "../repositories/transaction_repository";
import {
  resolveDisplayedAccountBalance,
  transactionBalanceDelta,
} from "../utils/account_balance_resolver";

export interface RecordCashWalletTransactionParams {
  readonly type: "CREDIT" | "DEBIT";
  readonly amount: number;
  readonly bankId?: number;
  readonly accountId?: string | null;
  readonly note?: string | null;
  readonly categoryIds?: readonly string[];
  readonly timestamp?: Date;
  readonly balanceAfter?: number | null;
}

export function prepareManualTransactionCategories(): void {
  ensureDefaultCategories();
}

export function recordCashWalletTransaction(
  params: RecordCashWalletTransactionParams,
): Transaction {
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    throw new Error("Transaction amount must be a positive finite number.");
  }

  const timestamp = params.timestamp ?? new Date();
  if (!(timestamp instanceof Date) || !Number.isFinite(timestamp.getTime())) {
    throw new Error("Transaction timestamp must be a valid Date.");
  }

  if (
    params.balanceAfter !== undefined &&
    params.balanceAfter !== null &&
    (!Number.isFinite(params.balanceAfter) || params.balanceAfter < 0)
  ) {
    throw new Error(
      "Transaction balanceAfter must be a non-negative finite number.",
    );
  }

  const targetBankId = params.bankId ?? CASH_CONSTANTS.BANK_ID;
  const isCash = targetBankId === CASH_CONSTANTS.BANK_ID;

  const targetAccount = isCash
    ? ensureCashAccount()
    : (() => {
        const bankAccounts = getAccountsForBank(targetBankId, {
          ensureCash: false,
        });
        const matched =
          (params.accountId
            ? bankAccounts.find((a) => a.id === params.accountId)
            : undefined) ??
          bankAccounts.find((a) => a.is_default) ??
          bankAccounts[0];
        if (!matched) {
          throw new Error(`No account found for bank ${targetBankId}`);
        }
        return matched;
      })();

  const effectiveIso = timestamp.toISOString();
  const trimmedNote = params.note?.trim() || null;
  const categoryIds = (params.categoryIds ?? []).filter(Boolean);
  const hasBalanceAfter =
    params.balanceAfter !== undefined && params.balanceAfter !== null;

  const tx = createTransaction({
    business_id: targetAccount.business_id,
    branch_id: targetAccount.branch_id,
    account_id: targetAccount.id,
    bank_id: targetBankId,
    amount: Math.abs(params.amount),
    type: params.type,
    status: "CLEARED",
    flow_type: params.type === "CREDIT" ? "DIRECT_SALE" : "OPERATING_EXPENSE",
    creditor:
      params.type === "CREDIT"
        ? (trimmedNote ?? (isCash ? "Cash Income" : "Manual Income"))
        : null,
    receiver: params.type === "DEBIT" && trimmedNote ? trimmedNote : null,
    note: trimmedNote,
    category_id: categoryIds[0] ?? null,
    category_ids: categoryIds.length > 0 ? [...categoryIds] : null,
    current_balance: hasBalanceAfter ? params.balanceAfter! : null,
    reference: `${isCash ? "CASH" : "MANUAL"}_${Date.now()}_${generateUuidV4().slice(0, 6)}`,
    account_number: targetAccount.account_number_masked,
    owner_account_number: targetAccount.account_number_masked,
    owner_assignment_source: manualOwnerAssignment,
    source_type: isCash ? "MANUAL_CASH" : "MANUAL",
    source_fingerprint: `${isCash ? "cash" : "manual"}:${generateUuidV4()}`,
    captured_at: nowIsoString(),
    transaction_at: effectiveIso,
  });

  batch(() => {
    upsertTransaction(tx);

    if (hasBalanceAfter) {
      if (isCash) {
        setCashWalletBalance({ targetBalance: params.balanceAfter! });
      } else {
        saveAccount(
          copyAccountWith(targetAccount, {
            balance: params.balanceAfter!,
          }),
        );
      }
    }
  });

  return tx;
}

export function setCashWalletBalance(params: {
  readonly targetBalance: number;
}): number {
  const { targetBalance } = params;
  if (!Number.isFinite(targetBalance) || targetBalance < 0) {
    throw new Error("Target balance cannot be negative");
  }

  const cashAccount = ensureCashAccount();
  const cashAccounts = getAccountsForBank(CASH_CONSTANTS.BANK_ID, {
    businessId: cashAccount.business_id,
    branchId: cashAccount.branch_id,
    ensureCash: false,
  });
  const allCashTxs = getAllTransactions(cashAccount.business_id).filter(
    (tx) => tx.bank_id === CASH_CONSTANTS.BANK_ID,
  );

  let currentBalance = 0;
  for (const account of cashAccounts) {
    const accountTxs = allCashTxs.filter((tx) => tx.account_id === account.id);
    const cashBalanceDelta = accountTxs.reduce(
      (sum, tx) => sum + transactionBalanceDelta(tx),
      0,
    );
    currentBalance += resolveDisplayedAccountBalance({
      account,
      accountTransactions: accountTxs,
      bankAccountCount: cashAccounts.length,
      cashBalanceDelta,
      isCashAccount: true,
    });
  }

  const delta = targetBalance - currentBalance;
  if (Math.abs(delta) < 0.0001) {
    return 0;
  }

  saveAccount(
    copyAccountWith(cashAccount, {
      balance: (cashAccount.balance ?? 0) + delta,
    }),
  );
  return delta;
}

export function clearCashWallet(): number {
  return setCashWalletBalance({ targetBalance: 0 });
}
