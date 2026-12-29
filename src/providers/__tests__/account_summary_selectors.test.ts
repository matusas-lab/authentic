import { CASH_CONSTANTS } from "@/constants/cash_constants";
import { createAccount } from "@/models/account";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "@/models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "@/models/business";
import { createTransaction } from "@/models/transaction";
import {
  accountsOverviewSummary$,
  bankSummaries$,
  computeBankDetailSnapshot,
} from "@/providers/transaction_selectors";
import { clearAccounts, saveAccount } from "@/repositories/account_repository";
import {
  clearBusinessContext,
  setActiveBusinessContext,
} from "@/repositories/business_repository";
import {
  clearTransactions,
  getAllTransactions,
  upsertTransaction,
} from "@/repositories/transaction_repository";

describe("M2-02 Providers: bankSummaries$ & accountsOverviewSummary$", () => {
  beforeEach(() => {
    clearBusinessContext();
    clearTransactions();
    clearAccounts();
    setActiveBusinessContext("00000000-0000-4000-8000-000000000001", null);
  });

  it("computes bankSummaries$ with Cash Wallet first and excludes Cash Wallet + excluded accounts from grand total balance", () => {
    saveAccount(
      createAccount({
        business_id: "00000000-0000-4000-8000-000000000001",
        branch_id: null,
        bank_id: CASH_CONSTANTS.BANK_ID,
        account_number_masked: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
        account_match_key: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
        account_holder_name: CASH_CONSTANTS.DEFAULT_ACCOUNT_HOLDER_NAME,
        balance: 500,
        include_in_totals: false,
      }),
    );

    const cbeAccount = createAccount({
      business_id: "00000000-0000-4000-8000-000000000001",
      branch_id: null,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala",
      balance: 2500,
      include_in_totals: true,
    });
    saveAccount(cbeAccount);

    saveAccount(
      createAccount({
        business_id: "00000000-0000-4000-8000-000000000001",
        branch_id: null,
        bank_id: 4,
        account_number_masked: "2940****211",
        account_match_key: "2940****211",
        account_holder_name: "Feysel",
        balance: 1000,
        include_in_totals: false,
      }),
    );

    upsertTransaction(
      createTransaction({
        business_id: "00000000-0000-4000-8000-000000000001",
        account_id: cbeAccount.id,
        bank_id: 1,
        amount: 2500,
        type: "CREDIT",
        source_fingerprint: "fp-credit-1",
      }),
    );

    upsertTransaction(
      createTransaction({
        business_id: "00000000-0000-4000-8000-000000000001",
        account_id: cbeAccount.id,
        bank_id: 1,
        amount: 300,
        type: "DEBIT",
        source_fingerprint: "fp-debit-1",
      }),
    );

    const summaries = bankSummaries$.get();
    expect(summaries.map((s) => s.bankId)).toEqual([
      CASH_CONSTANTS.BANK_ID,
      1,
      4,
    ]);

    const cashSummary = summaries[0];
    expect(cashSummary.hasAccountsIncludedInTotalBalance).toBe(false);

    const cbeSummary = summaries[1];
    expect(cbeSummary.accountCount).toBe(1);
    expect(cbeSummary.totalBalance).toBe(2500);
    expect(cbeSummary.totalCredit).toBe(2500);
    expect(cbeSummary.totalDebit).toBe(300);
    expect(cbeSummary.hasAccountsIncludedInTotalBalance).toBe(true);

    const overview = accountsOverviewSummary$.get();
    expect(overview.bankCount).toBe(3);
    expect(overview.accountCount).toBe(3);
    expect(overview.transactionCount).toBe(2);
    expect(overview.totalBalance).toBe(2500);
    expect(overview.totalCredit).toBe(2500);
    expect(overview.totalDebit).toBe(300);
  });

  it("resolves single-account Telebirr balance from the latest transaction current_balance even when stored account.balance is 0", () => {
    const telebirrAccount = createAccount({
      business_id: "00000000-0000-4000-8000-000000000001",
      branch_id: null,
      bank_id: 6,
      account_number_masked: "0911223344",
      account_match_key: "0911223344",
      account_holder_name: "Matusala",
      balance: 0,
      include_in_totals: true,
    });
    saveAccount(telebirrAccount);

    upsertTransaction(
      createTransaction({
        business_id: "00000000-0000-4000-8000-000000000001",
        account_id: telebirrAccount.id,
        bank_id: 6,
        amount: 200,
        type: "DEBIT",
        current_balance: 1200.5,
        transaction_at: "2026-12-01T10:00:00.000Z",
        source_fingerprint: "fp-tb-old",
      }),
    );
    upsertTransaction(
      createTransaction({
        business_id: "00000000-0000-4000-8000-000000000001",
        account_id: telebirrAccount.id,
        bank_id: 6,
        amount: 721.74,
        type: "DEBIT",
        current_balance: 478.76,
        transaction_at: "2026-12-03T14:30:00.000Z",
        source_fingerprint: "fp-tb-new",
      }),
    );

    const summaries = bankSummaries$.get();
    const telebirrSummary = summaries.find((s) => s.bankId === 6)!;
    expect(telebirrSummary.totalBalance).toBe(478.76);
    expect(accountsOverviewSummary$.get().totalBalance).toBe(478.76);
  });

  it("computes totalCredit and totalDebit with Totals parity (includes fees and excludes INTERNAL_TRANSFER principal)", () => {
    setActiveBusinessContext(
      DEFAULT_PREAUTH_BUSINESS_ID,
      DEFAULT_PREAUTH_MAIN_BRANCH_ID,
    );
    const cbe = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala",
      balance: 5000,
    });
    saveAccount(cbe);

    upsertTransaction(
      createTransaction({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_id: cbe.id,
        type: "CREDIT",
        amount: 500,
        flow_type: "EXTERNAL",
        source_fingerprint: "fp-parity-1",
      }),
    );
    upsertTransaction(
      createTransaction({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_id: cbe.id,
        type: "DEBIT",
        amount: 1000,
        service_charge: 5,
        vat: 0.75,
        disaster_recovery: 0.25,
        flow_type: "EXTERNAL",
        source_fingerprint: "fp-parity-2",
      }),
    );
    upsertTransaction(
      createTransaction({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_id: cbe.id,
        type: "CREDIT",
        amount: 2000,
        flow_type: "INTERNAL_TRANSFER",
        source_fingerprint: "fp-parity-3",
      }),
    );
    upsertTransaction(
      createTransaction({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_id: cbe.id,
        type: "DEBIT",
        amount: 2000,
        service_charge: 10,
        vat: 1.5,
        flow_type: "INTERNAL_TRANSFER",
        source_fingerprint: "fp-parity-4",
      }),
    );

    const summary = bankSummaries$.get().find((s) => s.bankId === 1)!;
    const detail = computeBankDetailSnapshot(1, [cbe], getAllTransactions());

    expect(summary.totalCredit).toBe(500);
    expect(summary.totalDebit).toBe(1017.5);
    expect(summary.totalCredit).toBe(detail.totalCredit);
    expect(summary.totalDebit).toBe(detail.totalDebit);
  });
});
