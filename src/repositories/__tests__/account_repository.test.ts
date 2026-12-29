import { mapPersistences } from "@legendapp/state/persist";
import { CASH_CONSTANTS } from "../../constants/cash_constants";
import { createAccount } from "../../models/account";
import { createBank } from "../../models/bank";
import {
  DEFAULT_PREAUTH_MAIN_BRANCH_ID,
  createBranch,
} from "../../models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../../models/business";
import { createTransaction } from "../../models/transaction";
import { accountList$, accountProvider$ } from "../../providers/account_provider";
import { businessProvider$ } from "../../providers/business_provider";
import { transactionProvider$ } from "../../providers/transaction_provider";
import {
  accountExists,
  bindSmsSubscription,
  clearAccounts,
  clearBanks,
  deleteAccount,
  ensureCashAccount,
  getAccounts,
  getAccountsForBank,
  saveAccount,
  saveAllAccounts,
  setDefaultAccount,
  updateAccountBalanceFromSms,
  updateAccountPreferences,
} from "../account_repository";
import {
  clearTransactions,
  upsertTransactions,
} from "../transaction_repository";
import {
  initializeDefaultBusinessContext,
  setActiveBusinessContext,
  upsertBranch,
} from "../business_repository";
import {
  ObservablePersistMMKVv4,
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
} from "../mmkv_persistence";

describe("account_repository & accountProvider$ (MMKV v4 persistence)", () => {
  beforeEach(() => {
    const backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);
    mapPersistences.delete(ObservablePersistMMKVv4);
    businessProvider$.set({
      businesses: {},
      branches: {},
      activeBusinessId: null,
      activeBranchId: null,
    });
    clearAccounts();
    initializeDefaultBusinessContext();
  });

  afterEach(() => {
    resetMmkvFactory();
  });

  it("ensures Cash Wallet (bank_id = 100) idempotently per Active Business Context", () => {
    const cash1 = ensureCashAccount();
    expect(cash1.bank_id).toBe(CASH_CONSTANTS.BANK_ID);
    expect(cash1.account_number_masked).toBe(
      CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
    );
    expect(cash1.account_match_key).toBe(CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER);
    expect(cash1.account_holder_name).toBe(
      CASH_CONSTANTS.DEFAULT_ACCOUNT_HOLDER_NAME,
    );
    expect(cash1.is_default).toBe(true);

    const cash2 = ensureCashAccount();
    expect(cash2.id).toBe(cash1.id);

    const accounts = getAccounts();
    expect(
      accounts.filter((a) => a.bank_id === CASH_CONSTANTS.BANK_ID),
    ).toHaveLength(1);
    expect(accountList$.peek()).toHaveLength(1);
  });

  it("auto-sets is_default on first bank account, preserves flags on saveAccount updates, and switches default cleanly", () => {
    const first = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000123454623",
        account_holder_name: "Matusala Abrha",
        balance: 500,
        include_in_totals: false,
        is_dormant: false,
        is_default: false,
        sms_subscription_id: 1,
      }),
    );
    // First account for bank+context is automatically default
    expect(first.is_default).toBe(true);
    expect(first.include_in_totals).toBe(false);

    const second = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***9867",
        account_match_key: "1000999999867",
        account_holder_name: "Branch Two",
        balance: 1000,
        is_default: true,
      }),
    );
    // Second account does not hijack is_default via saveAccount
    expect(second.is_default).toBe(false);

    // Updating first via saveAccount preserves user preferences & sms_subscription_id
    const updatedFirst = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000123454623",
        account_holder_name: "Matusala Abrha",
        balance: 1200,
        include_in_totals: true,
        is_dormant: true,
        is_default: false,
        sms_subscription_id: null,
      }),
    );
    expect(updatedFirst.id).toBe(first.id);
    expect(updatedFirst.balance).toBe(1200);
    expect(updatedFirst.include_in_totals).toBe(false);
    expect(updatedFirst.is_dormant).toBe(false);
    expect(updatedFirst.is_default).toBe(true);
    expect(updatedFirst.sms_subscription_id).toBe(1);

    // setDefaultAccount transfers default cleanly
    expect(
      setDefaultAccount({
        accountNumber: "1***9867",
        bankId: 1,
      }),
    ).toBe(true);
    const bankAccounts = getAccountsForBank(1);
    expect(bankAccounts.find((a) => a.id === first.id)?.is_default).toBe(false);
    expect(bankAccounts.find((a) => a.id === second.id)?.is_default).toBe(true);

    // updateAccountPreferences sets is_dormant -> forces include_in_totals = false
    expect(
      updateAccountPreferences({
        accountNumber: "1***9867",
        bankId: 1,
        includeInTotals: true,
        isDormant: true,
      }),
    ).toBe(true);
    const prefUpdated = accountProvider$.byId[second.id].peek();
    expect(prefUpdated?.is_dormant).toBe(true);
    expect(prefUpdated?.include_in_totals).toBe(false);
  });

  it("updates balance from SMS only when timestamp is newer/equal and preserves settings flags", () => {
    const acc = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000123454623",
        account_holder_name: "Matusala Abrha",
        balance: 1000,
        include_in_totals: false,
        is_dormant: true,
        is_default: true,
        sms_subscription_id: 2,
      }),
    );

    const newer = updateAccountBalanceFromSms({
      accountId: acc.id,
      balance: 2695.27,
      balanceUpdatedAt: "2026-11-20T12:00:00.000Z",
    });
    expect(newer?.balance).toBe(2695.27);
    expect(newer?.balance_updated_at).toBe("2026-11-20T12:00:00.000Z");
    expect(newer?.include_in_totals).toBe(false);
    expect(newer?.is_dormant).toBe(true);
    expect(newer?.is_default).toBe(true);
    expect(newer?.sms_subscription_id).toBe(2);

    // Older historical SMS must NOT overwrite newer balance
    const olderIgnored = updateAccountBalanceFromSms({
      accountId: acc.id,
      balance: 500.0,
      balanceUpdatedAt: "2026-11-19T12:00:00.000Z",
    });
    expect(olderIgnored?.balance).toBe(2695.27);
    expect(olderIgnored?.balance_updated_at).toBe("2026-11-20T12:00:00.000Z");

    // Newer-or-equal timestamp updates balance
    const equalUpdated = updateAccountBalanceFromSms({
      accountId: acc.id,
      balance: 3000.0,
      balanceUpdatedAt: "2026-11-20T12:00:00.000Z",
    });
    expect(equalUpdated?.balance).toBe(3000.0);
  });

  it("binds sms_subscription_id safely, rejecting negative IDs and same-bank conflicts", () => {
    const tb1 = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 6,
        account_number_masked: "0911223344",
        account_match_key: "0911223344",
        account_holder_name: "Matusala",
      }),
    );
    const tb2 = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 6,
        account_number_masked: "0922334455",
        account_match_key: "0922334455",
        account_holder_name: "Store Wallet",
      }),
    );

    expect(
      bindSmsSubscription({
        accountId: tb1.id,
        bankId: 6,
        subscriptionId: -1,
      }),
    ).toBe(false);

    expect(
      bindSmsSubscription({
        accountId: tb1.id,
        bankId: 6,
        subscriptionId: 1,
      }),
    ).toBe(true);
    expect(accountProvider$.byId[tb1.id].peek()?.sms_subscription_id).toBe(1);

    // Conflict with tb1 on subscriptionId 1
    expect(
      bindSmsSubscription({
        accountId: tb2.id,
        bankId: 6,
        subscriptionId: 1,
      }),
    ).toBe(false);
    expect(
      accountProvider$.byId[tb2.id].peek()?.sms_subscription_id,
    ).toBeNull();

    // Separate subscriptionId succeeds
    expect(
      bindSmsSubscription({
        accountId: tb2.id,
        bankId: 6,
        subscriptionId: 2,
      }),
    ).toBe(true);
    expect(accountProvider$.byId[tb2.id].peek()?.sms_subscription_id).toBe(2);
  });

  it("isolates branches, checks accountExists, and promotes remaining default on deleteAccount", () => {
    const telebirr = createBank({
      id: 6,
      code: "TELEBIRR",
      name: "Telebirr",
      short_name: "Telebirr",
      sender_ids: ["127"],
      sim_based: true,
    });

    const a1 = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 6,
        account_number_masked: "0911223344",
        account_match_key: "0911223344",
        account_holder_name: "Main",
      }),
    );
    const a2 = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 6,
        account_number_masked: "0922334455",
        account_match_key: "0922334455",
        account_holder_name: "Backup",
      }),
    );

    expect(accountExists("+251911223344", 6, [telebirr])).toBe(true);
    expect(accountExists("0999999999", 6, [telebirr])).toBe(false);

    // Deleting default promotes remaining account
    deleteAccount({ accountId: a1.id, bankId: 6 });
    expect(accountProvider$.byId[a2.id].peek()?.is_default).toBe(true);

    // Switch branch -> isolated accounts
    const secondBranch = createBranch({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      name: "Bole Branch",
    });
    upsertBranch(secondBranch);
    setActiveBusinessContext(DEFAULT_PREAUTH_BUSINESS_ID, secondBranch.id);

    const branchAccounts = getAccounts();
    expect(branchAccounts.some((a) => a.id === a2.id)).toBe(false);
    expect(
      branchAccounts.some((a) => a.bank_id === CASH_CONSTANTS.BANK_ID),
    ).toBe(true);

    // saveAllAccounts & clearBanks
    saveAllAccounts([
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: secondBranch.id,
        bank_id: 4,
        account_number_masked: "2940****211",
        account_match_key: "2940****211",
        account_holder_name: "Feysel",
        is_default: true,
      }),
    ]);
    expect(getAccountsForBank(4)).toHaveLength(1);
    clearBanks(new Set([4]));
    expect(getAccountsForBank(4)).toHaveLength(0);
  });

  it("deleteAccount cascades account transactions and deletes bank-wide transactions on final account (Totals parity)", () => {
    clearTransactions();
    const a1 = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000181714623",
        account_holder_name: "Primary",
      }),
    );
    const a2 = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***8888",
        account_match_key: "1000181718888",
        account_holder_name: "Secondary",
      }),
    );

    const tx1 = createTransaction({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: a1.id,
      bank_id: 1,
      amount: 500,
      type: "CREDIT",
      reference: "REF_A1",
      source_fingerprint: "fp-a1",
    });
    const tx2 = createTransaction({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: a2.id,
      bank_id: 1,
      amount: 300,
      type: "CREDIT",
      reference: "REF_A2",
      source_fingerprint: "fp-a2",
    });
    const txOther = createTransaction({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: null,
      bank_id: 1,
      amount: 100,
      type: "DEBIT",
      reference: "REF_OTHER",
      source_fingerprint: "fp-other",
    });
    upsertTransactions([tx1, tx2, txOther]);

    // Deleting non-final account removes only its transactions and preserves a2 + Other
    deleteAccount({ accountId: a1.id, bankId: 1 });
    expect(transactionProvider$.byId[tx1.id].peek()).toBeUndefined();
    expect(transactionProvider$.byId[tx2.id].peek()).toBeDefined();
    expect(transactionProvider$.byId[txOther.id].peek()).toBeDefined();

    // Deleting final account removes remaining account + Other transactions for that bank
    deleteAccount({ accountId: a2.id, bankId: 1 });
    expect(transactionProvider$.byId[tx2.id].peek()).toBeUndefined();
    expect(transactionProvider$.byId[txOther.id].peek()).toBeUndefined();
  });
});

