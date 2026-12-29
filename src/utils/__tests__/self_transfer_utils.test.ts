import { createAccount } from "../../models/account";
import { createBank } from "../../models/bank";
import { createCategory } from "../../models/category";
import { createTransaction } from "../../models/transaction";
import {
  computeBankDetailSnapshot,
  computeBankSummaries,
  computeHomeDashboardMetrics,
} from "../../providers/transaction_selectors";
import { computeAccountTransactionsSnapshot } from "../account_detail_selectors";
import {
  DEFAULT_ACTIVITY_FILTER,
  computeActivityLedgerSnapshot,
} from "../activity_selectors";
import {
  buildSelfTransferLabelByReference,
  getSelfTransferLabel,
  isSelfTransferTransaction,
} from "../self_transfer_utils";

describe("Self-transfer detection & Totals 1:1 parity", () => {
  const businessId = "00000000-0000-4000-8000-000000000001";
  const now = new Date("2026-12-21T08:00:00.000Z");

  const cbeBank = createBank({
    id: 1,
    code: "CBE",
    name: "Commercial Bank Of Ethiopia",
    short_name: "CBE",
    sender_ids: ["CBE"],
    mask_pattern: 3,
    uniform_masking: true,
  });
  const telebirrBank = createBank({
    id: 6,
    code: "TELEBIRR",
    name: "Telebirr",
    short_name: "Telebirr",
    sender_ids: ["127", "Telebirr"],
    mask_pattern: 0,
    uniform_masking: false,
  });

  const cbeAccount = createAccount({
    id: "acc-cbe-1",
    business_id: businessId,
    bank_id: 1,
    account_number_masked: "1***4623",
    account_match_key: "1000181714623",
    account_holder_name: "Matusala Abrha",
    balance: 10000,
    include_in_totals: true,
  });
  const telebirrAccount = createAccount({
    id: "acc-tb-1",
    business_id: businessId,
    bank_id: 6,
    account_number_masked: "0911223344",
    account_match_key: "0911223344",
    account_holder_name: "Matusala Abrha",
    balance: 5000,
    include_in_totals: true,
  });

  const selfCategory = createCategory({
    id: "cat-self",
    business_id: businessId,
    name: "Self",
    flow: "expense",
  });

  it("matches bank-to-bank self-transfers and ATM cash pairs with 'to self' / 'from self' labels", () => {
    const debitLeg = createTransaction({
      id: "tx-debit-self",
      business_id: businessId,
      account_id: cbeAccount.id,
      bank_id: 1,
      amount: 1000,
      service_charge: 5,
      vat: 0.75,
      type: "DEBIT",
      reference: "FT_CBE_TB_1",
      source_fingerprint: "fp-debit-1",
      receiver: "Telebirr Matusala Abrha",
      account_number: "1***4623",
      owner_account_number: "1***4623",
      transaction_at: "2026-12-21T07:55:00.000Z",
      captured_at: "2026-12-21T07:55:00.000Z",
    });
    const creditLeg = createTransaction({
      id: "tx-credit-self",
      business_id: businessId,
      account_id: telebirrAccount.id,
      bank_id: 6,
      amount: 1000,
      type: "CREDIT",
      reference: "FT_TB_IN_1",
      source_fingerprint: "fp-credit-1",
      creditor: "CBE Matusala Abrha",
      account_number: "0911223344",
      owner_account_number: "0911223344",
      transaction_at: "2026-12-21T07:56:00.000Z",
      captured_at: "2026-12-21T07:56:00.000Z",
    });
    const atmDebit = createTransaction({
      id: "tx-atm-debit",
      business_id: businessId,
      account_id: cbeAccount.id,
      bank_id: 1,
      amount: 500,
      type: "DEBIT",
      reference: "FT_ATM_1",
      source_fingerprint: "fp-atm-debit-1",
      transaction_at: "2026-12-21T07:00:00.000Z",
      captured_at: "2026-12-21T07:00:00.000Z",
    });
    const atmCashCredit = createTransaction({
      id: "tx-atm-cash",
      business_id: businessId,
      bank_id: 100,
      amount: 500,
      type: "CREDIT",
      reference: "cash_atm_FT_ATM_1",
      source_fingerprint: "fp-atm-cash-1",
      transaction_at: "2026-12-21T07:00:00.000Z",
      captured_at: "2026-12-21T07:00:00.000Z",
    });
    const manualSelfTx = createTransaction({
      id: "tx-manual-self",
      business_id: businessId,
      bank_id: 1,
      amount: 200,
      type: "DEBIT",
      reference: "FT_MANUAL_SELF",
      source_fingerprint: "fp-manual-self-1",
      category_id: selfCategory.id,
      transaction_at: "2026-12-21T06:00:00.000Z",
      captured_at: "2026-12-21T06:00:00.000Z",
    });

    const labels = buildSelfTransferLabelByReference({
      transactions: [debitLeg, creditLeg, atmDebit, atmCashCredit, manualSelfTx],
      banks: [cbeBank, telebirrBank],
      accounts: [cbeAccount, telebirrAccount],
    });

    expect(labels[debitLeg.reference!]).toBe("to self");
    expect(labels[creditLeg.reference!]).toBe("from self");
    expect(labels[atmDebit.reference!]).toBe("to self");
    expect(labels[atmCashCredit.reference!]).toBe("from self");

    const ctx = {
      selfTransferLabelByReference: labels,
      categoriesById: { [selfCategory.id]: selfCategory },
    };
    expect(isSelfTransferTransaction(debitLeg, ctx)).toBe(true);
    expect(isSelfTransferTransaction(creditLeg, ctx)).toBe(true);
    expect(isSelfTransferTransaction(manualSelfTx, ctx)).toBe(true);
    expect(getSelfTransferLabel(manualSelfTx, ctx)).toBe("to self");
  });

  it("excludes matched bank-to-bank self-transfer principal from Home, Bank, Account, and Activity totals while keeping fees", () => {
    const debitLeg = createTransaction({
      id: "tx-debit-self",
      business_id: businessId,
      account_id: cbeAccount.id,
      bank_id: 1,
      amount: 1000,
      service_charge: 5,
      vat: 0.75,
      type: "DEBIT",
      flow_type: "DIRECT_SALE", // Not pre-tagged INTERNAL_TRANSFER; must be detected via matcher
      reference: "FT_CBE_TB_2",
      source_fingerprint: "fp-debit-2",
      receiver: "Telebirr Matusala Abrha",
      account_number: "1***4623",
      owner_account_number: "1***4623",
      transaction_at: "2026-12-21T07:55:00.000Z",
      captured_at: "2026-12-21T07:55:00.000Z",
    });
    const creditLeg = createTransaction({
      id: "tx-credit-self",
      business_id: businessId,
      account_id: telebirrAccount.id,
      bank_id: 6,
      amount: 1000,
      type: "CREDIT",
      flow_type: "DIRECT_SALE",
      reference: "FT_TB_IN_2",
      source_fingerprint: "fp-credit-2",
      creditor: "CBE Matusala Abrha",
      account_number: "0911223344",
      owner_account_number: "0911223344",
      transaction_at: "2026-12-21T07:56:00.000Z",
      captured_at: "2026-12-21T07:56:00.000Z",
    });
    const normalIncome = createTransaction({
      id: "tx-normal-in",
      business_id: businessId,
      account_id: cbeAccount.id,
      bank_id: 1,
      amount: 2500,
      type: "CREDIT",
      reference: "FT_SALE_1",
      source_fingerprint: "fp-sale-1",
      account_number: "1***4623",
      owner_account_number: "1***4623",
      transaction_at: "2026-12-21T07:30:00.000Z",
      captured_at: "2026-12-21T07:30:00.000Z",
    });

    const allTxs = [debitLeg, creditLeg, normalIncome];
    const allAccounts = [cbeAccount, telebirrAccount];
    const labels = buildSelfTransferLabelByReference({
      transactions: allTxs,
      banks: [cbeBank, telebirrBank],
      accounts: allAccounts,
    });

    // Home dashboard totals: income = 2500 (1000 self-credit excluded), expense = 5.75 (fees only)
    const home = computeHomeDashboardMetrics(allTxs, now, {
      selfTransferLabelByReference: labels,
    });
    expect(home.todayCashFlowTotals.income).toBeCloseTo(2500, 2);
    expect(home.todayCashFlowTotals.expense).toBeCloseTo(5.75, 2);

    // Bank summaries: CBE credit = 2500, debit = 5.75; Telebirr credit = 0, debit = 0
    const summaries = computeBankSummaries(allAccounts, allTxs, {
      selfTransferLabelByReference: labels,
    });
    const cbeSummary = summaries.find((s) => s.bankId === 1)!;
    const tbSummary = summaries.find((s) => s.bankId === 6)!;
    expect(cbeSummary.totalCredit).toBeCloseTo(2500, 2);
    expect(cbeSummary.totalDebit).toBeCloseTo(5.75, 2);
    expect(tbSummary.totalCredit).toBeCloseTo(0, 2);
    expect(tbSummary.totalDebit).toBeCloseTo(0, 2);

    // Bank detail summary
    const cbeDetail = computeBankDetailSnapshot(1, allAccounts, allTxs, {
      selfTransferLabelByReference: labels,
    });
    expect(cbeDetail.totalCredit).toBeCloseTo(2500, 2);
    expect(cbeDetail.totalDebit).toBeCloseTo(5.75, 2);

    // Account detail snapshot
    const cbeAccountVm = computeAccountTransactionsSnapshot(
      allTxs,
      cbeAccount,
      {
        typeFilter: "ALL",
        searchTerm: "",
        categoryIds: [],
        startDate: null,
        endDate: null,
      },
      [cbeAccount],
      "gc",
      { selfTransferLabelByReference: labels },
    );
    expect(cbeAccountVm.totalIncome).toBeCloseTo(2500, 2);
    expect(cbeAccountVm.totalExpenses).toBeCloseTo(5.75, 2);

    // Activity ledger snapshot
    const activityVm = computeActivityLedgerSnapshot(
      allTxs,
      allAccounts,
      DEFAULT_ACTIVITY_FILTER,
      1,
      20,
      "gc",
      { selfTransferLabelByReference: labels },
    );
    expect(activityVm.totalIncome).toBeCloseTo(2500, 2);
    expect(activityVm.totalExpenses).toBeCloseTo(5.75, 2);
  });
});
