import { CASH_CONSTANTS } from "../../constants/cash_constants";
import { createAccount } from "../../models/account";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../../models/business";
import { accountList$ } from "../../providers/account_provider";
import { clearAccounts, saveAccount } from "../../repositories/account_repository";
import { clearTransactions } from "../../repositories/transaction_repository";
import { resolveDisplayedAccountBalance, transactionBalanceDelta } from "../../utils/account_balance_resolver";
import { recordCashWalletTransaction } from "../cash_wallet_service";

describe("recordCashWalletTransaction (manual cash & bank transactions)", () => {
  beforeEach(() => {
    clearAccounts();
    clearTransactions();
  });

  it("records a Cash Wallet expense with category, receiver/note, timestamp, and balanceAfter", () => {
    const customTime = new Date("2026-12-13T14:43:00.000Z");
    const tx = recordCashWalletTransaction({
      type: "DEBIT",
      amount: 120,
      note: "Lunch",
      categoryIds: ["cat-food"],
      timestamp: customTime,
      balanceAfter: 380,
    });

    expect(tx.bank_id).toBe(CASH_CONSTANTS.BANK_ID);
    expect(tx.type).toBe("DEBIT");
    expect(tx.amount).toBe(120);
    expect(tx.note).toBe("Lunch");
    expect(tx.receiver).toBe("Lunch");
    expect(tx.category_id).toBe("cat-food");
    expect(tx.category_ids).toEqual(["cat-food"]);
    expect(tx.transaction_at).toBe(customTime.toISOString());
    expect(tx.current_balance).toBe(380);

    const cashAccount = accountList$
      .get()
      .find((a) => a.bank_id === CASH_CONSTANTS.BANK_ID);
    expect(cashAccount).toBeDefined();
    if (cashAccount) {
      const displayed = resolveDisplayedAccountBalance({
        account: cashAccount,
        accountTransactions: [tx],
        bankAccountCount: 1,
        cashBalanceDelta: transactionBalanceDelta(tx),
        isCashAccount: true,
      });
      expect(displayed).toBeCloseTo(380, 2);
    }
  });

  it("records a manual bank income transaction on a selected bank account and updates balance when balanceAfter is provided", () => {
    const cbeAccount = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000181714623",
        account_holder_name: "Matusala Abrha",
        balance: 1000,
      }),
    );

    const tx = recordCashWalletTransaction({
      type: "CREDIT",
      amount: 500,
      bankId: 1,
      accountId: cbeAccount.id,
      note: "Client Payment",
      categoryIds: ["cat-business"],
      balanceAfter: 1500,
    });

    expect(tx.bank_id).toBe(1);
    expect(tx.account_id).toBe(cbeAccount.id);
    expect(tx.type).toBe("CREDIT");
    expect(tx.amount).toBe(500);
    expect(tx.creditor).toBe("Client Payment");
    expect(tx.note).toBe("Client Payment");
    expect(tx.source_type).toBe("MANUAL");
    expect(tx.category_id).toBe("cat-business");
    expect(tx.current_balance).toBe(1500);

    const updated = accountList$.get().find((a) => a.id === cbeAccount.id);
    expect(updated?.balance).toBe(1500);
  });

  it("rejects NaN, Infinity, non-positive amounts, invalid timestamps, and negative balanceAfter", () => {
    expect(() =>
      recordCashWalletTransaction({ type: "DEBIT", amount: Number.NaN }),
    ).toThrow("positive finite number");
    expect(() =>
      recordCashWalletTransaction({ type: "CREDIT", amount: Number.POSITIVE_INFINITY }),
    ).toThrow("positive finite number");
    expect(() =>
      recordCashWalletTransaction({ type: "DEBIT", amount: 0 }),
    ).toThrow("positive finite number");
    expect(() =>
      recordCashWalletTransaction({ type: "DEBIT", amount: -25 }),
    ).toThrow("positive finite number");
    expect(() =>
      recordCashWalletTransaction({
        type: "DEBIT",
        amount: 25,
        timestamp: new Date("invalid"),
      }),
    ).toThrow("valid Date");
    expect(() =>
      recordCashWalletTransaction({
        type: "DEBIT",
        amount: 25,
        balanceAfter: Number.NaN,
      }),
    ).toThrow("non-negative finite number");
    expect(() =>
      recordCashWalletTransaction({
        type: "DEBIT",
        amount: 25,
        balanceAfter: -10,
      }),
    ).toThrow("non-negative finite number");
  });
});
