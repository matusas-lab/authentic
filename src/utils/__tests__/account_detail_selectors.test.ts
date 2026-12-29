import { createAccount } from "@/models/account";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "@/models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "@/models/business";
import { createTransaction } from "@/models/transaction";
import {
  clearCategories,
  getAllCategories,
  getCategoryById,
} from "@/repositories/category_repository";
import {
  clearTransactions,
  deleteTransactionsByIds,
  getAllTransactions,
  setTransactionCategory,
  upsertTransaction,
} from "@/repositories/transaction_repository";
import {
  computeAccountTransactionsSnapshot,
  flattenDateGroupsForList,
  formatDateHeaderLabel,
  groupTransactionsByDate,
} from "@/utils/account_detail_selectors";
import { formatCalendarDate } from "@/utils/date_formatter";

describe("M2-05 AccountDetail selectors, categories & transaction mutations", () => {
  beforeEach(() => {
    clearTransactions();
    clearCategories();
  });

  it("seeds built-in income and expense categories and resolves by id", () => {
    const categories = getAllCategories(DEFAULT_PREAUTH_BUSINESS_ID);
    expect(categories.length).toBeGreaterThanOrEqual(6);
    expect(categories.some((c) => c.flow === "income")).toBe(true);
    expect(categories.some((c) => c.flow === "expense")).toBe(true);

    const first = categories[0];
    expect(getCategoryById(first.id)?.name).toBe(first.name);
  });

  it("filters account transactions by type, search term, category, and date range, and groups by date", () => {
    const account = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala",
      balance: 2500,
    });

    const categories = getAllCategories(DEFAULT_PREAUTH_BUSINESS_ID);
    const expenseCat = categories.find((c) => c.flow === "expense")!;

    const txCredit = createTransaction({
      id: "11111111-1111-4111-8111-111111111111",
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: account.id,
      bank_id: 1,
      amount: 1000,
      type: "CREDIT",
      creditor: "Abebe Kebede",
      reference: "FT26305ABC",
      transaction_at: "2026-11-01T10:15:00.000Z",
      captured_at: "2026-11-01T10:15:00.000Z",
      source_fingerprint: "fp-1",
    });

    const txDebit = createTransaction({
      id: "22222222-2222-4222-8222-222222222222",
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: account.id,
      bank_id: 1,
      amount: 450,
      type: "DEBIT",
      receiver: "Ethio Telecom",
      reference: "FT26304XYZ",
      category_id: expenseCat.id,
      category_ids: [expenseCat.id],
      transaction_at: "2026-10-31T14:00:00.000Z",
      captured_at: "2026-10-31T14:00:00.000Z",
      source_fingerprint: "fp-2",
    });

    const txOtherAccount = createTransaction({
      id: "33333333-3333-4333-8333-333333333333",
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: "99999999-9999-4999-8999-999999999999",
      bank_id: 1,
      amount: 999,
      type: "CREDIT",
      creditor: "Other Person",
      reference: "FT999",
      transaction_at: "2026-11-01T12:00:00.000Z",
      captured_at: "2026-11-01T12:00:00.000Z",
      source_fingerprint: "fp-3",
    });

    const all = [txCredit, txDebit, txOtherAccount];

    const full = computeAccountTransactionsSnapshot(all, account, {
      typeFilter: "ALL",
      searchTerm: "",
      categoryIds: [],
      startDate: null,
      endDate: null,
    });
    expect(full.count).toBe(2);
    expect(full.totalIncome).toBe(1000);
    expect(full.totalExpenses).toBe(450);
    expect(full.dateGroups).toHaveLength(2);
    expect(full.dateGroups[0].items[0].id).toBe(txCredit.id);

    const bySearch = computeAccountTransactionsSnapshot(all, account, {
      typeFilter: "ALL",
      searchTerm: "FT26304XYZ",
      categoryIds: [],
      startDate: null,
      endDate: null,
    });
    expect(bySearch.count).toBe(1);
    expect(bySearch.transactions[0].id).toBe(txDebit.id);

    const byType = computeAccountTransactionsSnapshot(all, account, {
      typeFilter: "CREDIT",
      searchTerm: "",
      categoryIds: [],
      startDate: null,
      endDate: null,
    });
    expect(byType.count).toBe(1);
    expect(byType.transactions[0].id).toBe(txCredit.id);

    const byCategory = computeAccountTransactionsSnapshot(all, account, {
      typeFilter: "ALL",
      searchTerm: "",
      categoryIds: [expenseCat.id],
      startDate: null,
      endDate: null,
    });
    expect(byCategory.count).toBe(1);
    expect(byCategory.transactions[0].id).toBe(txDebit.id);

    const byDate = computeAccountTransactionsSnapshot(all, account, {
      typeFilter: "ALL",
      searchTerm: "",
      categoryIds: [],
      startDate: new Date("2026-11-01T00:00:00.000Z"),
      endDate: new Date("2026-11-01T23:59:59.999Z"),
    });
    expect(byDate.count).toBe(1);
    expect(byDate.transactions[0].id).toBe(txCredit.id);
  });

  it("updates category and multi-select deletes transactions in repository", () => {
    const categories = getAllCategories(DEFAULT_PREAUTH_BUSINESS_ID);
    const cat = categories[0];

    const tx1 = createTransaction({
      id: "11111111-1111-4111-8111-111111111111",
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      amount: 100,
      type: "DEBIT",
      source_fingerprint: "fp-mut-1",
    });
    const tx2 = createTransaction({
      id: "22222222-2222-4222-8222-222222222222",
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      amount: 200,
      type: "DEBIT",
      source_fingerprint: "fp-mut-2",
    });

    upsertTransaction(tx1);
    upsertTransaction(tx2);

    const updated = setTransactionCategory({
      transactionId: tx1.id,
      categoryId: cat.id,
    });
    expect(updated?.category_id).toBe(cat.id);
    expect(updated?.category_ids).toEqual([cat.id]);

    const cleared = setTransactionCategory({
      transactionId: tx1.id,
      categoryId: null,
    });
    expect(cleared?.category_id).toBeNull();
    expect(cleared?.category_ids).toBeNull();

    const deletedCount = deleteTransactionsByIds([tx1.id, tx2.id]);
    expect(deletedCount).toBe(2);
    expect(getAllTransactions()).toHaveLength(0);
  });

  it("matches non-BOA bank transactions (e.g. CBE masked and Telebirr sim-based) using bank ownership rules", () => {
    const cbeAccount = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala",
      balance: 2500,
      is_default: true,
    });

    const telebirrAccount = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 6,
      account_number_masked: "0911223344",
      account_match_key: "0911223344",
      account_holder_name: "Matusala",
      sms_subscription_id: 1,
      balance: 500,
      is_default: true,
    });

    const cbeTxNoAccountId = createTransaction({
      id: "44444444-4444-4444-8444-444444444444",
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: null,
      bank_id: 1,
      amount: 1200,
      type: "CREDIT",
      creditor: "CBE Sender",
      account_number: "1***4623",
      reference: "FT-CBE-1",
      source_fingerprint: "fp-cbe-1",
    });

    const telebirrTxNoAccountNumber = createTransaction({
      id: "55555555-5555-4555-8555-555555555555",
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: null,
      bank_id: 6,
      amount: 300,
      type: "DEBIT",
      receiver: "Telebirr Merchant",
      account_number: null,
      source_subscription_id: 1,
      reference: "TB-1",
      source_fingerprint: "fp-tb-1",
    });

    const cbeSnap = computeAccountTransactionsSnapshot(
      [cbeTxNoAccountId, telebirrTxNoAccountNumber],
      cbeAccount,
      {
        typeFilter: "ALL",
        searchTerm: "",
        categoryIds: [],
        startDate: null,
        endDate: null,
      },
      [cbeAccount, telebirrAccount],
    );
    expect(cbeSnap.count).toBe(1);
    expect(cbeSnap.transactions[0].id).toBe(cbeTxNoAccountId.id);

    const tbSnap = computeAccountTransactionsSnapshot(
      [cbeTxNoAccountId, telebirrTxNoAccountNumber],
      telebirrAccount,
      {
        typeFilter: "ALL",
        searchTerm: "",
        categoryIds: [],
        startDate: null,
        endDate: null,
      },
      [cbeAccount, telebirrAccount],
    );
    expect(tbSnap.count).toBe(1);
    expect(tbSnap.transactions[0].id).toBe(telebirrTxNoAccountNumber.id);
  });

  it("formats date group headers in Ethiopian Calendar (EC) when calendarMode is ec", () => {
    const account = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala",
    });
    const txDate = new Date(2025, 8, 11, 10, 0, 0);
    const tx = createTransaction({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_id: account.id,
      type: "CREDIT",
      amount: 500,
      reference: "FT-EC-HEADER",
      source_fingerprint: "fp-ec-header",
      transaction_at: txDate.toISOString(),
      captured_at: txDate.toISOString(),
    });

    const expectedEc = formatCalendarDate(txDate, "ec");
    expect(formatDateHeaderLabel(txDate, "ec")).toBe(expectedEc);
    expect(groupTransactionsByDate([tx], "ec")[0]?.label).toBe(expectedEc);

    const snap = computeAccountTransactionsSnapshot(
      [tx],
      account,
      {
        typeFilter: "ALL",
        searchTerm: "",
        categoryIds: [],
        startDate: null,
        endDate: null,
      },
      [account],
      "ec",
    );
    expect(snap.dateGroups[0]?.label).toBe(expectedEc);
  });

  it("excludes INTERNAL_TRANSFER principal from totalIncome and totalExpenses while keeping fees", () => {
    const account = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala",
    });

    const extCredit = createTransaction({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_id: account.id,
      type: "CREDIT",
      amount: 800,
      flow_type: "EXTERNAL",
      source_fingerprint: "fp-ad-parity-1",
    });
    const extDebit = createTransaction({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_id: account.id,
      type: "DEBIT",
      amount: 300,
      service_charge: 5,
      vat: 0.75,
      flow_type: "EXTERNAL",
      source_fingerprint: "fp-ad-parity-2",
    });
    const selfCredit = createTransaction({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_id: account.id,
      type: "CREDIT",
      amount: 1500,
      flow_type: "INTERNAL_TRANSFER",
      source_fingerprint: "fp-ad-parity-3",
    });
    const selfDebit = createTransaction({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_id: account.id,
      type: "DEBIT",
      amount: 1500,
      service_charge: 10,
      vat: 1.5,
      flow_type: "INTERNAL_TRANSFER",
      source_fingerprint: "fp-ad-parity-4",
    });

    const snap = computeAccountTransactionsSnapshot(
      [extCredit, extDebit, selfCredit, selfDebit],
      account,
      {
        typeFilter: "ALL",
        searchTerm: "",
        categoryIds: [],
        startDate: null,
        endDate: null,
      },
      [account],
    );

    expect(snap.count).toBe(4);
    expect(snap.totalIncome).toBe(800);
    expect(snap.totalExpenses).toBe(317.25);
  });

  it("groups transactions with invalid timestamps under Unknown date without NaN keys", () => {
    const account = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Test Owner",
    });

    const corruptTx = createTransaction({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_id: account.id,
      type: "DEBIT",
      amount: 50,
      transaction_at: null,
      sms_received_at: null,
      captured_at: "corrupt-timestamp",
      source_fingerprint: "fp-corrupt-date",
    });

    const groups = groupTransactionsByDate([corruptTx], "ec");
    expect(groups).toHaveLength(1);
    expect(groups[0]!.dateKey).toBe("unknown");
    expect(groups[0]!.label).toBe("Unknown date");

    const snap = computeAccountTransactionsSnapshot(
      [corruptTx],
      account,
      {
        typeFilter: "ALL",
        searchTerm: "",
        categoryIds: [],
        startDate: null,
        endDate: null,
      },
      [account],
      "ec",
    );
    expect(snap.dateGroups).toHaveLength(1);
    expect(snap.dateGroups[0]!.dateKey).toBe("unknown");

    const rows = flattenDateGroupsForList(snap.dateGroups);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      kind: "header",
      key: "hdr:unknown",
      dateKey: "unknown",
      label: "Unknown date",
    });
    expect(rows[1]).toEqual({
      kind: "transaction",
      key: `tx:${corruptTx.id}`,
      transaction: corruptTx,
    });
  });
});
