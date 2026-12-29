import { createAccount } from "@/models/account";
import { createTransaction } from "@/models/transaction";
import {
  includedAccountBalanceTotal,
  latestParsedBalanceAfter,
  resolveDisplayedAccountBalance,
} from "../account_balance_resolver";

const BUSINESS_ID = "00000000-0000-4000-8000-000000000001";

describe("account_balance_resolver (Totals parity)", () => {
  describe("latestParsedBalanceAfter", () => {
    it("returns null when no transaction has a valid current_balance", () => {
      const txs = [
        createTransaction({
          business_id: BUSINESS_ID,
          bank_id: 6,
          amount: 100,
          type: "CREDIT",
          current_balance: null,
          source_fingerprint: "fp-1",
        }),
      ];
      expect(latestParsedBalanceAfter(txs)).toBeNull();
    });

    it("selects current_balance from the transaction with the latest timestamp regardless of array order", () => {
      const older = createTransaction({
        business_id: BUSINESS_ID,
        bank_id: 6,
        amount: 500,
        type: "CREDIT",
        current_balance: 1200.5,
        transaction_at: "2026-12-01T10:00:00.000Z",
        captured_at: "2026-12-01T10:00:00.000Z",
        source_fingerprint: "fp-old",
      });
      const newest = createTransaction({
        business_id: BUSINESS_ID,
        bank_id: 6,
        amount: 721.74,
        type: "DEBIT",
        current_balance: 478.76,
        transaction_at: "2026-12-03T14:30:00.000Z",
        captured_at: "2026-12-03T14:30:00.000Z",
        source_fingerprint: "fp-new",
      });
      const middle = createTransaction({
        business_id: BUSINESS_ID,
        bank_id: 6,
        amount: 100,
        type: "DEBIT",
        current_balance: 1100.5,
        transaction_at: "2026-12-02T09:00:00.000Z",
        captured_at: "2026-12-02T09:00:00.000Z",
        source_fingerprint: "fp-mid",
      });

      expect(latestParsedBalanceAfter([newest, older, middle])).toBe(478.76);
      expect(latestParsedBalanceAfter([older, newest, middle])).toBe(478.76);
    });

    it("breaks equal-timestamp and null-timestamp ties deterministically regardless of array order", () => {
      const sameTimeFirst = createTransaction({
        id: "11111111-1111-4111-8111-111111111111",
        business_id: BUSINESS_ID,
        bank_id: 1,
        amount: 100,
        type: "CREDIT",
        current_balance: 1000,
        transaction_at: "2026-12-28T04:51:15.815Z",
        captured_at: "2026-12-28T04:51:15.815Z",
        created_at: "2026-12-28T04:51:15.815Z",
        source_fingerprint: "fp-a",
      });
      const sameTimeSecond = createTransaction({
        id: "22222222-2222-4222-8222-222222222222",
        business_id: BUSINESS_ID,
        bank_id: 1,
        amount: 200,
        type: "CREDIT",
        current_balance: 1200,
        transaction_at: "2026-12-28T04:51:15.815Z",
        captured_at: "2026-12-28T04:51:15.815Z",
        created_at: "2026-12-28T04:51:15.815Z",
        source_fingerprint: "fp-b",
      });

      expect(latestParsedBalanceAfter([sameTimeFirst, sameTimeSecond])).toBe(
        1200,
      );
      expect(latestParsedBalanceAfter([sameTimeSecond, sameTimeFirst])).toBe(
        1200,
      );
    });
  });

  describe("resolveDisplayedAccountBalance", () => {
    it("uses latestParsedBalanceAfter for a single-account bank even if account.balance is stale", () => {
      const telebirrAccount = createAccount({
        business_id: BUSINESS_ID,
        bank_id: 6,
        account_number_masked: "0911223344",
        account_match_key: "0911223344",
        account_holder_name: "Matusala",
        balance: 0,
      });

      const txs = [
        createTransaction({
          business_id: BUSINESS_ID,
          account_id: telebirrAccount.id,
          bank_id: 6,
          amount: 100,
          type: "DEBIT",
          current_balance: 478.76,
          transaction_at: "2026-12-03T14:30:00.000Z",
          source_fingerprint: "fp-tb-1",
        }),
      ];

      expect(
        resolveDisplayedAccountBalance({
          account: telebirrAccount,
          accountTransactions: txs,
          bankAccountCount: 1,
          cashBalanceDelta: 0,
          isCashAccount: false,
        }),
      ).toBe(478.76);
    });

    it("falls back to account.balance for multi-account banks", () => {
      const cbeAccount = createAccount({
        business_id: BUSINESS_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000181714623",
        account_holder_name: "Matusala",
        balance: 2500,
      });

      const txs = [
        createTransaction({
          business_id: BUSINESS_ID,
          account_id: cbeAccount.id,
          bank_id: 1,
          amount: 100,
          type: "CREDIT",
          current_balance: 9999,
          transaction_at: "2026-12-03T14:30:00.000Z",
          source_fingerprint: "fp-cbe-1",
        }),
      ];

      expect(
        resolveDisplayedAccountBalance({
          account: cbeAccount,
          accountTransactions: txs,
          bankAccountCount: 2,
          cashBalanceDelta: 0,
          isCashAccount: false,
        }),
      ).toBe(2500);
    });

    it("adds cashBalanceDelta for Cash Wallet accounts", () => {
      const cashAccount = createAccount({
        business_id: BUSINESS_ID,
        bank_id: 100,
        account_number_masked: "CASH",
        account_match_key: "CASH",
        account_holder_name: "Cash Wallet",
        balance: 500,
      });

      expect(
        resolveDisplayedAccountBalance({
          account: cashAccount,
          accountTransactions: [],
          bankAccountCount: 1,
          cashBalanceDelta: -120,
          isCashAccount: true,
        }),
      ).toBe(380);
    });
  });

  describe("includedAccountBalanceTotal", () => {
    it("sums resolved balances only for included non-dormant accounts", () => {
      const included = createAccount({
        id: "11111111-1111-4111-8111-111111111111",
        business_id: BUSINESS_ID,
        bank_id: 6,
        account_number_masked: "0911223344",
        account_match_key: "0911223344",
        account_holder_name: "Included",
        balance: 0,
        include_in_totals: true,
        is_dormant: false,
      });
      const dormant = createAccount({
        id: "22222222-2222-4222-8222-222222222222",
        business_id: BUSINESS_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000181714623",
        account_holder_name: "Dormant",
        balance: 900,
        include_in_totals: true,
        is_dormant: true,
      });

      expect(
        includedAccountBalanceTotal({
          accounts: [included, dormant],
          resolvedBalances: { [included.id]: 478.76 },
        }),
      ).toBe(478.76);
    });

    it("rounds floating-point sums to 2 decimal places deterministically", () => {
      const a = createAccount({
        id: "11111111-1111-4111-8111-111111111111",
        business_id: BUSINESS_ID,
        bank_id: 1,
        account_number_masked: "1***0001",
        account_match_key: "0001",
        account_holder_name: "A",
        balance: 0.1,
      });
      const b = createAccount({
        id: "22222222-2222-4222-8222-222222222222",
        business_id: BUSINESS_ID,
        bank_id: 1,
        account_number_masked: "1***0002",
        account_match_key: "0002",
        account_holder_name: "B",
        balance: 0.2,
      });

      expect(includedAccountBalanceTotal({ accounts: [a, b] })).toBe(0.3);
      expect(includedAccountBalanceTotal({ accounts: [b, a] })).toBe(0.3);
    });
  });
});
