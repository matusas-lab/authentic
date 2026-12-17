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
  readonly note?: string | null;
  readonly timestamp?: Date;
}

export function recordCashWalletTransaction(
  params: RecordCashWalletTransactionParams,
): Transaction {
  const cashAccount = ensureCashAccount();
  const effectiveIso = (params.timestamp ?? new Date()).toISOString();
  const trimmedNote = params.note?.trim() || null;

  const tx = createTransaction({
    business_id: cashAccount.business_id,
    branch_id: cashAccount.branch_id,
    account_id: cashAccount.id,
    bank_id: CASH_CONSTANTS.BANK_ID,
    amount: Math.abs(params.amount),
    type: params.type,
    status: "CLEARED",
    flow_type: params.type === "CREDIT" ? "DIRECT_SALE" : "OPERATING_EXPENSE",
    creditor:
      trimmedNote ??
      (params.type === "CREDIT" ? "Cash Income" : "Cash Expense"),
    note: trimmedNote,
    reference: `CASH_${Date.now()}_${generateUuidV4().slice(0, 6)}`,
    account_number: cashAccount.account_number_masked,
    owner_account_number: cashAccount.account_number_masked,
    owner_assignment_source: manualOwnerAssignment,
    source_type: "MANUAL_CASH",
    source_fingerprint: `cash:${generateUuidV4()}`,
    captured_at: nowIsoString(),
    transaction_at: effectiveIso,
  });

  upsertTransaction(tx);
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
