import { resolveTransactionCounterparty } from "../../models/auto_category_rule";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../../models/business";
import { createTransaction } from "../../models/transaction";
import {
  autoCategoryRuleProvider$,
  setAutoCategorizationEnabled,
} from "../../providers/auto_category_rule_provider";
import { findMatchingAutoCategoryRules } from "../../repositories/auto_category_rule_repository";
import {
  clearTransactions,
  upsertTransaction,
} from "../../repositories/transaction_repository";
import { categorizeTransactionWithRules } from "../categorization_service";

describe("categorization_service & resolveTransactionCounterparty", () => {
  beforeEach(() => {
    clearTransactions();
    autoCategoryRuleProvider$.byId.set({});
    autoCategoryRuleProvider$.enabled.set(true);
  });

  it("resolves counterparty and flow consistently for CREDIT and DEBIT", () => {
    expect(
      resolveTransactionCounterparty({
        type: "CREDIT",
        creditor: "  Abubeker   Demissise ",
        receiver: "Fallback",
      }),
    ).toEqual({ counterparty: "Abubeker Demissise", flow: "income" });

    expect(
      resolveTransactionCounterparty({
        type: "DEBIT",
        creditor: "Fallback",
        receiver: "  Wubnesh   Bakery ",
      }),
    ).toEqual({ counterparty: "Wubnesh Bakery", flow: "expense" });

    expect(
      resolveTransactionCounterparty({
        type: "DEBIT",
        creditor: "   ",
        receiver: null,
      }),
    ).toEqual({ counterparty: null, flow: "expense" });
  });

  it("atomically updates transaction categories, replaces auto-rules, and re-enables auto-categorization", () => {
    setAutoCategorizationEnabled(false);

    const tx = createTransaction({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      amount: 500,
      type: "DEBIT",
      receiver: "Wubnesh Bakery",
      reference: "FT-CAT-BATCH-1",
      source_fingerprint: "fp-cat-batch-1",
    });
    upsertTransaction(tx);

    const outcome = categorizeTransactionWithRules({
      transaction: tx,
      categoryIds: ["cat-1", "cat-2"],
      primaryCategoryId: "cat-2",
      rememberRules: true,
      rememberedCategoryIds: ["cat-2"],
    });

    expect(outcome.primaryCategoryId).toBe("cat-2");
    expect(outcome.categoryIds).toEqual(["cat-2", "cat-1"]);
    expect(outcome.updatedTransaction?.category_id).toBe("cat-2");
    expect(outcome.updatedTransaction?.category_ids).toEqual([
      "cat-2",
      "cat-1",
    ]);
    expect(autoCategoryRuleProvider$.enabled.peek()).toBe(true);

    const rules = findMatchingAutoCategoryRules({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      counterparty: "wubnesh bakery",
      flow: "expense",
    });
    expect(rules.map((r) => r.category_id)).toEqual(["cat-2"]);

    // Unchecking rememberRules clears existing rules for that counterparty + flow
    categorizeTransactionWithRules({
      transaction: tx,
      categoryIds: ["cat-1"],
      primaryCategoryId: "cat-1",
      rememberRules: false,
    });
    expect(
      findMatchingAutoCategoryRules({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        counterparty: "wubnesh bakery",
        flow: "expense",
      }),
    ).toEqual([]);
  });
});
