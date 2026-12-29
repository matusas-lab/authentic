import {
  automaticOwnerAssignment,
  conflictingOwnerAssignment,
  copyTransactionWith,
  createTransaction,
  defaultOwnerAssignment,
  displayReference,
  hasManualOwnerAssignment,
  includesCategory,
  manualOwnerAssignment,
  normalizeCategoryIds,
  resolvePrimaryCategoryId,
  selectedCategoryIds,
  transactionSchema,
} from "../transaction";
import { UUID_V4_REGEX } from "../_id";
import { createAccount, accountSchema } from "../account";
import { createBank, parseBankSenderIds } from "../bank";
import {
  BUSINESS_STATUSES,
  BUSINESS_SUSPENSION_REASONS,
  DEFAULT_PREAUTH_BUSINESS_ID,
  businessSchema,
  createBusiness,
  createDefaultPreauthBusiness,
  getBusinessSuspensionReasonLabel,
  isBusinessSuspended,
} from "../business";
import {
  DEFAULT_PREAUTH_MAIN_BRANCH_ID,
  branchSchema,
  createBranch,
  createDefaultPreauthMainBranch,
} from "../branch";
import { createFailedParse, failedParseSchema } from "../failed_parse";
import {
  autoCategoryRuleSchema,
  createAutoCategoryRule,
  normalizeCounterparty,
} from "../auto_category_rule";
import {
  createLoanDebtEntry,
  createLoanDebtRepayment,
  loanDebtEntrySchema,
  loanDebtRepaymentSchema,
} from "../loan_debt_entry";

describe("Pure snake_case domain models", () => {
  describe("Transaction model & helpers", () => {
    it("exports Totals exact owner assignment constants", () => {
      expect(manualOwnerAssignment).toBe("manual");
      expect(automaticOwnerAssignment).toBe("automatic");
      expect(defaultOwnerAssignment).toBe("default");
      expect(conflictingOwnerAssignment).toBe("conflict");
    });

    it("creates a snake_case Transaction with client UUID, defaults, and normalized categories", () => {
      const tx = createTransaction({
        business_id: "11111111-1111-4111-8111-111111111111",
        source_fingerprint: "fp-abc-123",
        amount: 2500,
        reference: "FT26012345",
        category_id: "cat-food",
        category_ids: ["cat-rent", "cat-food", "  ", "cat-rent"],
        owner_assignment_source: manualOwnerAssignment,
      });

      expect(tx.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      expect(tx.currency_code).toBe("ETB");
      expect(tx.flow_type).toBe("DIRECT_SALE");
      expect(tx.category_id).toBe("cat-food");
      expect(selectedCategoryIds(tx)).toEqual(["cat-food", "cat-rent"]);
      expect(includesCategory(tx, "cat-rent")).toBe(true);
      expect(includesCategory(tx, "cat-unknown")).toBe(false);
      expect(hasManualOwnerAssignment(tx)).toBe(true);
      expect(transactionSchema.safeParse(tx).success).toBe(true);
    });

    it("normalizes and resolves category IDs consistently", () => {
      expect(
        normalizeCategoryIds({
          ids: ["b", "a", "", "b"],
          primaryCategoryId: "a",
        }),
      ).toEqual(["a", "b"]);

      expect(
        resolvePrimaryCategoryId({
          categoryId: null,
          categoryIds: ["", "cat-2", "cat-1"],
        }),
      ).toBe("cat-2");
    });

    it("computes displayReference and supports immutable copyTransactionWith", () => {
      const tx = createTransaction({
        business_id: "11111111-1111-4111-8111-111111111111",
        source_fingerprint: "fp-1",
        amount: 100,
        bank_id: 6,
        reference: "FT12345__totals_tb_leg_debit",
        note: "initial",
        owner_account_number: "1***4623",
        owner_assignment_source: manualOwnerAssignment,
      });

      expect(displayReference(tx)).toBe("FT12345");

      const updated = copyTransactionWith(tx, {
        clearNote: true,
        clearOwnerAccountNumber: true,
        owner_assignment_source: automaticOwnerAssignment,
      });

      expect(updated.note).toBeNull();
      expect(updated.owner_account_number).toBeNull();
      expect(hasManualOwnerAssignment(updated)).toBe(false);
      expect(tx.note).toBe("initial");
    });
  });

  describe("Account, Bank, Business, Branch, FailedParse, AutoCategoryRule, LoanDebt", () => {
    it("creates valid Account, Bank, Business, Branch, FailedParse, AutoCategoryRule, and LoanDebt records", () => {
      const business = createDefaultPreauthBusiness();
      expect(business.id).toBe(DEFAULT_PREAUTH_BUSINESS_ID);
      expect(business.name).toBe("My Shop");
      expect(business.code).toBe("MY_SHOP");
      expect(business.normalized_code).toBe("my_shop");
      expect(businessSchema.safeParse(business).success).toBe(true);

      const branch = createDefaultPreauthMainBranch(business.id);
      expect(branch.id).toBe(DEFAULT_PREAUTH_MAIN_BRANCH_ID);
      expect(branch.is_main).toBe(true);
      expect(branchSchema.safeParse(branch).success).toBe(true);

      const customBusiness = createBusiness({ name: "Addis Mart" });
      expect(customBusiness.status).toBe("active");
      expect(customBusiness.suspension_reason).toBeNull();
      expect(customBusiness.suspended_at).toBeNull();
      expect(isBusinessSuspended(customBusiness)).toBe(false);
      expect(isBusinessSuspended(null)).toBe(false);
      expect(isBusinessSuspended(undefined)).toBe(false);

      const suspendedBusiness = createBusiness({
        name: "Suspended Mart",
        status: "suspended",
        suspension_reason: "subscription_expired",
        suspended_at: "2026-12-29T00:00:00.000Z",
      });
      expect(BUSINESS_STATUSES).toEqual(["active", "suspended"]);
      expect(BUSINESS_SUSPENSION_REASONS).toEqual([
        "subscription_expired",
        "payment_failed",
        "admin_suspended",
      ]);
      expect(businessSchema.safeParse(suspendedBusiness).success).toBe(true);
      expect(
        businessSchema.safeParse({
          ...suspendedBusiness,
          suspended_at: "2026-12-29T00:00:00+03:00",
        }).success,
      ).toBe(true);
      expect(isBusinessSuspended(suspendedBusiness)).toBe(true);
      expect(getBusinessSuspensionReasonLabel("subscription_expired")).toBe(
        "Subscription expired",
      );
      expect(getBusinessSuspensionReasonLabel("payment_failed")).toBe(
        "Payment failed",
      );
      expect(getBusinessSuspensionReasonLabel("admin_suspended")).toBe(
        "Suspended by administrator",
      );
      expect(getBusinessSuspensionReasonLabel(null)).toBe("Account suspended");
      expect(getBusinessSuspensionReasonLabel(undefined)).toBe(
        "Account suspended",
      );
      expect(
        businessSchema.safeParse({
          ...customBusiness,
          status: "inactive",
        }).success,
      ).toBe(false);
      expect(
        businessSchema.safeParse({
          ...customBusiness,
          suspension_reason: "admin_suspended",
        }).success,
      ).toBe(false);
      expect(
        businessSchema.safeParse({
          ...suspendedBusiness,
          suspension_reason: "unknown_reason",
        }).success,
      ).toBe(false);
      expect(
        businessSchema.safeParse({
          ...suspendedBusiness,
          suspended_at: "not-a-timestamp",
        }).success,
      ).toBe(false);

      const customBranch = createBranch({
        business_id: customBusiness.id,
        name: "Bole Branch",
      });
      expect(businessSchema.safeParse(customBusiness).success).toBe(true);
      expect(branchSchema.safeParse(customBranch).success).toBe(true);

      const account = createAccount({
        business_id: business.id,
        branch_id: branch.id,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1***4623",
        account_holder_name: "Matusala",
      });
      expect(accountSchema.safeParse(account).success).toBe(true);

      const bank = createBank({
        id: 1,
        code: "CBE",
        name: "Commercial Bank of Ethiopia",
        short_name: "CBE",
        sender_ids: '["CBE","127"]',
      });
      expect(parseBankSenderIds(bank)).toEqual(["CBE", "127"]);

      const failed = createFailedParse({
        sender: "CBE",
        body: "Unrecognized SMS",
      });
      expect(failed.id).toMatch(UUID_V4_REGEX);
      expect(failedParseSchema.safeParse(failed).success).toBe(true);

      const rule = createAutoCategoryRule({
        business_id: business.id,
        category_id: "22222222-2222-4222-8222-222222222222",
        counterparty: "  Ethio   Telecom ",
        flow: "expense",
      });
      expect(normalizeCounterparty("  Ethio   Telecom ")).toBe("ethio telecom");
      expect(rule.normalized_counterparty).toBe("ethio telecom");
      expect(rule.flow).toBe("expense");
      expect(autoCategoryRuleSchema.safeParse(rule).success).toBe(true);

      const loan = createLoanDebtEntry({
        business_id: business.id,
        customer_name: "Abebe",
        direction: "lent",
        transaction_reference: "FT999",
        principal_amount: 500,
      });
      expect(loanDebtEntrySchema.safeParse(loan).success).toBe(true);

      const repayment = createLoanDebtRepayment({
        business_id: business.id,
        loan_debt_entry_id: loan.id,
        loan_debt_transaction_reference: loan.transaction_reference,
        repayment_transaction_reference: "FT1000",
        applied_amount: 250,
      });
      expect(loanDebtRepaymentSchema.safeParse(repayment).success).toBe(true);
    });
  });
});
