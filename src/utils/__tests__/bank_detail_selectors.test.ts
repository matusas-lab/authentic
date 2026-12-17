import { CASH_CONSTANTS } from "@/constants/cash_constants";
import { createAccount } from "@/models/account";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "@/models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "@/models/business";
import { setCashAmountSchema } from "@/models/cash_transaction_form";
import { createTransaction } from "@/models/transaction";
import { computeBankDetailSnapshot } from "@/providers/transaction_selectors";
import {
  clearAccounts,
  saveAccount,
  setDefaultAccount,
  updateAccountPreferences,
} from "@/repositories/account_repository";
import { clearTransactions } from "@/repositories/transaction_repository";
import {
  clearCashWallet,
  recordCashWalletTransaction,
  setCashWalletBalance,
} from "@/services/cash_wallet_service";

describe("M2-04 BankDetail selectors & Cash Wallet reconciliation", () => {
  beforeEach(() => {
    clearTransactions();
    clearAccounts();
  });

  it("validates setCashAmountSchema (allows zero and positive numbers, rejects negative/non-numeric)", () => {
    expect(setCashAmountSchema.safeParse({ amount: "0" }).success).toBe(true);
    expect(setCashAmountSchema.safeParse({ amount: "1,250.50" }).success).toBe(
      true,
    );
    expect(setCashAmountSchema.safeParse({ amount: "-10" }).success).toBe(
      false,
    );
    expect(setCashAmountSchema.safeParse({ amount: "" }).success).toBe(false);
  });

  it("reconciles Cash Wallet balance via setCashWalletBalance and clearCashWallet", () => {
    recordCashWalletTransaction({ type: "CREDIT", amount: 500 });
    recordCashWalletTransaction({ type: "DEBIT", amount: 120 });

    const deltaUp = setCashWalletBalance({ targetBalance: 600 });
    expect(deltaUp).toBeCloseTo(220);

    const noopDelta = setCashWalletBalance({ targetBalance: 600 });
    expect(noopDelta).toBe(0);

    const clearDelta = clearCashWallet();
    expect(clearDelta).toBeCloseTo(-600);
  });

  it("computes BankDetailSnapshot with unmatched Other transactions and excluded/dormant accounts", () => {
    const acc1 = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Primary",
      balance: 2000,
      is_default: true,
    });
    const acc2 = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***9999",
      account_match_key: "1000181719999",
      account_holder_name: "Secondary",
      balance: 500,
      is_default: false,
    });
    saveAccount(acc1);
    saveAccount(acc2);

    updateAccountPreferences({
      accountId: acc2.id,
      bankId: 1,
      includeInTotals: false,
    });
    setDefaultAccount({ accountId: acc2.id, bankId: 1 });

    const matchedTx = createTransaction({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: acc1.id,
      bank_id: 1,
      reference: "CBE-1",
      amount: 300,
      type: "CREDIT",
      source_fingerprint: "fp-1",
    });
    const unmatchedTx = createTransaction({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      reference: "CBE-UNMATCHED",
      amount: 150,
      type: "DEBIT",
      account_number: "1***0000",
      source_fingerprint: "fp-2",
    });

    const snapshot = computeBankDetailSnapshot(
      1,
      [acc1, { ...acc2, include_in_totals: false, is_default: true }],
      [matchedTx, unmatchedTx],
    );

    expect(snapshot.totalBalance).toBe(2000);
    expect(snapshot.accounts).toHaveLength(2);
    expect(snapshot.unmatchedTransactions).toHaveLength(1);
    expect(snapshot.unmatchedDebit).toBe(150);
    expect(snapshot.totalCredit).toBe(300);
    expect(snapshot.totalDebit).toBe(150);

    const cashSnapshot = computeBankDetailSnapshot(
      CASH_CONSTANTS.BANK_ID,
      [],
      [],
    );
    expect(cashSnapshot.isCash).toBe(true);
    expect(cashSnapshot.unmatchedTransactions).toEqual([]);
  });
});
