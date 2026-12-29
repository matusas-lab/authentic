import { CASH_CONSTANTS } from "@/constants/cash_constants";
import { cashTransactionFormSchema } from "@/models/cash_transaction_form";
import { createTransaction } from "@/models/transaction";
import { transactionList$ } from "@/providers/transaction_provider";
import {
  computeHomeDashboardMetrics,
  homeDashboardMetrics$,
} from "@/providers/transaction_selectors";
import { clearAccounts } from "@/repositories/account_repository";
import { initializeDefaultBusinessContext } from "@/repositories/business_repository";
import {
  clearTransactions,
  upsertTransaction,
} from "@/repositories/transaction_repository";
import { recordCashWalletTransaction } from "@/services/cash_wallet_service";
import {
  transactionDebitOutflow,
  transactionExpenseAmount,
  transactionIncomeAmount,
} from "@/utils/transaction_amounts";

const BIZ_ID = "00000000-0000-4000-8000-000000000001";

describe("M2-03 Selectors & Services: Transaction Amounts, Home Metrics & Cash Wallet", () => {
  beforeEach(() => {
    initializeDefaultBusinessContext();
    clearTransactions();
    clearAccounts();
  });

  describe("transaction_amounts (Totals parity)", () => {
    it("includes service_charge and vat in debit outflow and excludes internal transfers from income/expense", () => {
      const debitWithFees = createTransaction({
        business_id: BIZ_ID,
        bank_id: 4,
        amount: 2000,
        service_charge: 5,
        vat: 0.75,
        type: "DEBIT",
        flow_type: "SUPPLIER_EXPENSE",
        source_fingerprint: "fp-debit-fees",
      });
      expect(transactionDebitOutflow(debitWithFees)).toBeCloseTo(2005.75);
      expect(
        transactionExpenseAmount(debitWithFees, { isSelfTransfer: false }),
      ).toBeCloseTo(2005.75);

      const selfCredit = createTransaction({
        business_id: BIZ_ID,
        bank_id: 6,
        amount: 1500,
        type: "CREDIT",
        flow_type: "INTERNAL_TRANSFER",
        source_fingerprint: "fp-self-credit",
      });
      expect(
        transactionIncomeAmount(selfCredit, { isSelfTransfer: true }),
      ).toBe(0);
    });
  });

  describe("computeHomeDashboardMetrics", () => {
    it("computes Today, rolling 7D, and 30D cashflow totals and trend series while excluding INTERNAL_TRANSFER", () => {
      const now = new Date(2026, 11, 6, 12, 0, 0); // Dec 6, 2026 local
      const todayIso = new Date(2026, 11, 6, 9, 0, 0).toISOString();
      const threeDaysAgoIso = new Date(2026, 11, 3, 14, 0, 0).toISOString();
      const twentyDaysAgoIso = new Date(2026, 10, 16, 10, 0, 0).toISOString();

      const txs = [
        createTransaction({
          business_id: BIZ_ID,
          bank_id: 1,
          amount: 500,
          type: "CREDIT",
          transaction_at: todayIso,
          captured_at: todayIso,
          source_fingerprint: "fp-today-in",
        }),
        createTransaction({
          business_id: BIZ_ID,
          bank_id: 1,
          amount: 120,
          service_charge: 5,
          type: "DEBIT",
          transaction_at: todayIso,
          captured_at: todayIso,
          source_fingerprint: "fp-today-out",
        }),
        createTransaction({
          business_id: BIZ_ID,
          bank_id: 6,
          amount: 1000,
          type: "CREDIT",
          transaction_at: threeDaysAgoIso,
          captured_at: threeDaysAgoIso,
          source_fingerprint: "fp-3d-in",
        }),
        createTransaction({
          business_id: BIZ_ID,
          bank_id: 1,
          amount: 999,
          type: "CREDIT",
          flow_type: "INTERNAL_TRANSFER",
          transaction_at: todayIso,
          captured_at: todayIso,
          source_fingerprint: "fp-self",
        }),
        createTransaction({
          business_id: BIZ_ID,
          bank_id: 4,
          amount: 300,
          type: "DEBIT",
          transaction_at: twentyDaysAgoIso,
          captured_at: twentyDaysAgoIso,
          source_fingerprint: "fp-20d-out",
        }),
      ];

      const metrics = computeHomeDashboardMetrics(txs, now);

      expect(metrics.todayCashFlowTotals.income).toBe(500);
      expect(metrics.todayCashFlowTotals.expense).toBe(125);

      expect(metrics.weekCashFlowTotals.income).toBe(1500);
      expect(metrics.weekCashFlowTotals.expense).toBe(125);

      expect(metrics.weekTrendSeries.incomePoints).toHaveLength(7);
      expect(metrics.weekTrendSeries.expensePoints).toHaveLength(7);
      expect(metrics.weekTrendSeries.totalIncome).toBe(1500);
      expect(metrics.weekTrendSeries.totalExpense).toBe(125);

      expect(metrics.monthTrendSeries.incomePoints).toHaveLength(30);
      expect(metrics.monthTrendSeries.totalIncome).toBe(1500);
      expect(metrics.monthTrendSeries.totalExpense).toBe(425);
    });

    it("reactively updates homeDashboardMetrics$ when transactions are persisted", () => {
      const nowIso = new Date().toISOString();
      upsertTransaction(
        createTransaction({
          business_id: BIZ_ID,
          account_id: "11111111-1111-4111-8111-111111111111",
          bank_id: 1,
          amount: 400,
          type: "CREDIT",
          transaction_at: nowIso,
          captured_at: nowIso,
          source_fingerprint: "fp-reactive-1",
        }),
      );

      expect(homeDashboardMetrics$.get().todayCashFlowTotals.income).toBe(400);
    });
  });

  describe("cashTransactionFormSchema & recordCashWalletTransaction", () => {
    it("rejects non-positive amounts and accepts valid Cash Wallet inputs", () => {
      expect(
        cashTransactionFormSchema.safeParse({
          type: "DEBIT",
          amount: "0",
          note: "Coffee",
        }).success,
      ).toBe(false);

      const valid = cashTransactionFormSchema.safeParse({
        type: "CREDIT",
        amount: "250.50",
        note: "Cash sale",
      });
      expect(valid.success).toBe(true);
    });

    it("persists a Cash Wallet transaction against bank_id=100", () => {
      const created = recordCashWalletTransaction({
        type: "DEBIT",
        amount: 75,
        note: "Petty cash supplies",
      });

      expect(created.bank_id).toBe(CASH_CONSTANTS.BANK_ID);
      expect(created.type).toBe("DEBIT");
      expect(created.amount).toBe(75);
      expect(created.note).toBe("Petty cash supplies");
      expect(transactionList$.get().some((tx) => tx.id === created.id)).toBe(
        true,
      );
    });
  });
});
