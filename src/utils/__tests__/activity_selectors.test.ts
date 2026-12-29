import { createAccount } from "@/models/account";
import { createTransaction } from "@/models/transaction";
import { UNCATEGORIZED_FILTER_ID } from "@/utils/account_detail_selectors";
import {
  DEFAULT_ACTIVITY_FILTER,
  buildVisiblePageNumbers,
  computeActivityLedgerSnapshot,
  countActiveActivityFilters,
} from "@/utils/activity_selectors";
import { formatCalendarDate } from "@/utils/date_formatter";

const BUSINESS_ID = "b0000000-0000-4000-8000-000000000001";
const BRANCH_ID = "b1000000-0000-4000-8000-000000000001";
const CAT_FOOD = "c0000000-0000-4000-8000-000000000011";

describe("activity_selectors", () => {
  const cbeAccount = createAccount({
    id: "a0000000-0000-4000-8000-000000000001",
    business_id: BUSINESS_ID,
    branch_id: BRANCH_ID,
    bank_id: 1,
    account_number_masked: "1***4623",
    account_match_key: "1000181714623",
    account_holder_name: "Matusala",
  });

  const boaAccount = createAccount({
    id: "a0000000-0000-4000-8000-000000000002",
    business_id: BUSINESS_ID,
    branch_id: BRANCH_ID,
    bank_id: 2,
    account_number_masked: "2***9988",
    account_match_key: "2000181719988",
    account_holder_name: "Matusala BOA",
  });

  const tx1 = createTransaction({
    id: "t0000000-0000-4000-8000-000000000001",
    business_id: BUSINESS_ID,
    branch_id: BRANCH_ID,
    bank_id: 1,
    account_id: cbeAccount.id,
    type: "CREDIT",
    amount: 2500,
    creditor: "Abubeker",
    reference: "REF-100",
    source_fingerprint: "fp-100",
    transaction_at: "2026-11-01T10:00:00.000Z",
    captured_at: "2026-11-01T10:00:00.000Z",
    category_id: null,
  });

  const tx2 = createTransaction({
    id: "t0000000-0000-4000-8000-000000000002",
    business_id: BUSINESS_ID,
    branch_id: BRANCH_ID,
    bank_id: 1,
    account_id: cbeAccount.id,
    type: "DEBIT",
    amount: 400,
    service_charge: 5,
    vat: 0.75,
    receiver: "Cafe Selam",
    reference: "REF-200",
    source_fingerprint: "fp-200",
    transaction_at: "2026-11-02T12:30:00.000Z",
    captured_at: "2026-11-02T12:30:00.000Z",
    category_id: CAT_FOOD,
  });

  const tx3 = createTransaction({
    id: "t0000000-0000-4000-8000-000000000003",
    business_id: BUSINESS_ID,
    branch_id: BRANCH_ID,
    bank_id: 2,
    account_id: boaAccount.id,
    type: "DEBIT",
    amount: 1000,
    flow_type: "INTERNAL_TRANSFER",
    receiver: "Self Transfer",
    reference: "REF-300",
    source_fingerprint: "fp-300",
    transaction_at: "2026-11-03T08:00:00.000Z",
    captured_at: "2026-11-03T08:00:00.000Z",
    category_id: null,
  });

  const allAccounts = [cbeAccount, boaAccount];
  const allTxs = [tx1, tx2, tx3];

  it("computes totals excluding INTERNAL_TRANSFER and groups newest-first", () => {
    const snap = computeActivityLedgerSnapshot(
      allTxs,
      allAccounts,
      DEFAULT_ACTIVITY_FILTER,
      1,
      20,
    );

    expect(snap.count).toBe(3);
    expect(snap.totalIncome).toBe(2500);
    expect(snap.totalExpenses).toBeCloseTo(405.75, 2);
    expect(snap.dateGroups.map((g) => g.dateKey)).toEqual([
      "2026-11-03",
      "2026-11-02",
      "2026-11-01",
    ]);
  });

  it("filters by type, bank, account, category, amount range, date range, and search", () => {
    const filtered = computeActivityLedgerSnapshot(
      allTxs,
      allAccounts,
      {
        typeFilter: "DEBIT",
        bankId: 1,
        accountId: cbeAccount.id,
        categoryIds: [CAT_FOOD],
        minAmount: 100,
        maxAmount: 500,
        startDate: new Date("2026-11-02T00:00:00"),
        endDate: new Date("2026-11-02T00:00:00"),
        searchTerm: "selam",
      },
      1,
      20,
    );

    expect(filtered.count).toBe(1);
    expect(filtered.transactions[0]?.id).toBe(tx2.id);
    expect(filtered.activeFilterCount).toBe(6);

    const uncat = computeActivityLedgerSnapshot(
      allTxs,
      allAccounts,
      {
        ...DEFAULT_ACTIVITY_FILTER,
        categoryIds: [UNCATEGORIZED_FILTER_ID],
      },
      1,
      20,
    );
    expect(uncat.count).toBe(2);
    expect(countActiveActivityFilters(DEFAULT_ACTIVITY_FILTER)).toBe(0);
  });

  it("paginates transactions and clamps out-of-range page numbers", () => {
    const many = Array.from({ length: 25 }, (_, i) =>
      createTransaction({
        id: `t0000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
        business_id: BUSINESS_ID,
        branch_id: BRANCH_ID,
        bank_id: 1,
        account_id: cbeAccount.id,
        type: "CREDIT",
        amount: 100 + i,
        reference: `REF-${i + 1}`,
        source_fingerprint: `fp-${i + 1}`,
        transaction_at: `2026-11-${String((i % 28) + 1).padStart(2, "0")}T10:00:00.000Z`,
        captured_at: `2026-11-${String((i % 28) + 1).padStart(2, "0")}T10:00:00.000Z`,
      }),
    );

    const page1 = computeActivityLedgerSnapshot(
      many,
      allAccounts,
      DEFAULT_ACTIVITY_FILTER,
      1,
      20,
    );
    expect(page1.totalPages).toBe(2);
    expect(page1.pageItems).toHaveLength(20);

    const page2 = computeActivityLedgerSnapshot(
      many,
      allAccounts,
      DEFAULT_ACTIVITY_FILTER,
      99,
      20,
    );
    expect(page2.page).toBe(2);
    expect(page2.pageItems).toHaveLength(5);
  });

  it("formats activity dateGroups in Ethiopian Calendar (EC) when calendarMode is ec", () => {
    const txDate = new Date(2025, 8, 11, 10, 0, 0);
    const tx = createTransaction({
      business_id: BUSINESS_ID,
      branch_id: BRANCH_ID,
      bank_id: 1,
      account_id: cbeAccount.id,
      type: "CREDIT",
      amount: 850,
      reference: "ACT-EC-1",
      source_fingerprint: "fp-act-ec-1",
      transaction_at: txDate.toISOString(),
      captured_at: txDate.toISOString(),
    });

    const ecSnap = computeActivityLedgerSnapshot(
      [tx],
      allAccounts,
      DEFAULT_ACTIVITY_FILTER,
      1,
      20,
      "ec",
    );
    expect(ecSnap.dateGroups[0]?.label).toBe(formatCalendarDate(txDate, "ec"));
  });

  it("caps pagination tokens cleanly with ellipsis so wide page counts never overflow", () => {
    expect(buildVisiblePageNumbers(1, 3)).toEqual([1, 2, 3]);
    expect(buildVisiblePageNumbers(1, 50)).toEqual([1, 2, 3, 4, "ellipsis", 50]);
    expect(buildVisiblePageNumbers(25, 50)).toEqual([
      1,
      "ellipsis",
      24,
      25,
      26,
      "ellipsis",
      50,
    ]);
    expect(buildVisiblePageNumbers(50, 50)).toEqual([
      1,
      "ellipsis",
      47,
      48,
      49,
      50,
    ]);
  });
});
