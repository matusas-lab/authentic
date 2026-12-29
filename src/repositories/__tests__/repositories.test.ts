import { mapPersistences } from "@legendapp/state/persist";
import {
  ObservablePersistMMKVv4,
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
} from "../mmkv_persistence";
import {
  DEFAULT_PREAUTH_BUSINESS_ID,
} from "../../models/business";
import {
  DEFAULT_PREAUTH_MAIN_BRANCH_ID,
} from "../../models/branch";
import { createTransaction } from "../../models/transaction";
import { createAutoCategoryRule } from "../../models/auto_category_rule";
import { createTransactionSourceSmsRecord } from "../../models/transaction_source_sms";
import {
  activeBranch$,
  activeBusiness$,
  businessProvider$,
} from "../../providers/business_provider";
import { transactionProvider$ } from "../../providers/transaction_provider";
import { autoCategoryRuleProvider$ } from "../../providers/auto_category_rule_provider";
import {
  getActiveBranch,
  getActiveBusiness,
  initializeDefaultBusinessContext,
  resetBusinessContextToDefault,
} from "../business_repository";
import {
  clearTransactions,
  findBySourceFingerprint,
  getAllTransactions,
  upsertTransaction,
} from "../transaction_repository";
import {
  findMatchingAutoCategoryRule,
  findMatchingAutoCategoryRules,
  listAutoCategoryRules,
  replaceAutoCategoryRules,
  upsertAutoCategoryRule,
} from "../auto_category_rule_repository";
import {
  getTransactionSourceSmsByReference,
  listTransactionSourceSms,
  saveTransactionSourceSms,
} from "../transaction_source_sms_repository";

describe("MMKV v4 Repositories & Legend-State v2 Providers", () => {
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
    clearTransactions();
    autoCategoryRuleProvider$.byId.set({});
  });

  afterEach(() => {
    resetMmkvFactory();
  });

  it("seeds deterministic pre-auth Business and Main Branch idempotently", () => {
    const first = initializeDefaultBusinessContext();
    expect(first.business.id).toBe(DEFAULT_PREAUTH_BUSINESS_ID);
    expect(first.branch.id).toBe(DEFAULT_PREAUTH_MAIN_BRANCH_ID);
    expect(first.branch.is_main).toBe(true);
    expect(getActiveBusiness()?.id).toBe(DEFAULT_PREAUTH_BUSINESS_ID);
    expect(getActiveBranch()?.id).toBe(DEFAULT_PREAUTH_MAIN_BRANCH_ID);
    expect(activeBusiness$.peek()?.id).toBe(DEFAULT_PREAUTH_BUSINESS_ID);
    expect(activeBranch$.peek()?.id).toBe(DEFAULT_PREAUTH_MAIN_BRANCH_ID);

    // Calling a second time is idempotent
    const second = initializeDefaultBusinessContext();
    expect(second.business.id).toBe(DEFAULT_PREAUTH_BUSINESS_ID);
    expect(Object.keys(businessProvider$.businesses.peek())).toHaveLength(1);

    // Resetting replaces stale cached business with fresh default ("My Shop")
    businessProvider$.businesses[DEFAULT_PREAUTH_BUSINESS_ID].name.set(
      "Stale Name",
    );
    const reset = resetBusinessContextToDefault();
    expect(reset.business.name).toBe("My Shop");
    expect(activeBusiness$.peek()?.name).toBe("My Shop");
  });

  it("upserts and queries Transactions by source_fingerprint and business_id", () => {
    const tx = createTransaction({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      source_fingerprint: "fp-cbe-001",
      amount: 1200,
      reference: "FT123",
      captured_at: "2026-04-01T10:00:00.000Z",
    });

    upsertTransaction(tx);

    expect(getAllTransactions(DEFAULT_PREAUTH_BUSINESS_ID)).toHaveLength(1);
    expect(transactionProvider$.byId[tx.id].peek()?.amount).toBe(1200);
    expect(
      findBySourceFingerprint("fp-cbe-001", DEFAULT_PREAUTH_BUSINESS_ID)?.id,
    ).toBe(tx.id);
  });

  it("stores and matches AutoCategoryRule by normalized counterparty and flow", () => {
    const rule = createAutoCategoryRule({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      category_id: "22222222-2222-4222-8222-222222222222",
      counterparty: "Ethio Telecom",
      flow: "expense",
    });

    upsertAutoCategoryRule(rule);

    expect(listAutoCategoryRules(DEFAULT_PREAUTH_BUSINESS_ID)).toHaveLength(1);
    const matched = findMatchingAutoCategoryRule({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      counterparty: "  ethio   telecom ",
      flow: "DEBIT",
    });
    expect(matched?.id).toBe(rule.id);
  });

  it("replaces multi-category AutoCategoryRules atomically, preserving retained rule IDs and deleting removed ones", () => {
    const catA = "22222222-2222-4222-8222-222222222221";
    const catB = "22222222-2222-4222-8222-222222222222";
    const catC = "22222222-2222-4222-8222-222222222223";

    const firstPass = replaceAutoCategoryRules({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      counterparty: "  Wubnesh   Bakery ",
      flow: "expense",
      categoryIds: [catA, catB, catA],
      primaryCategoryId: catB,
    });
    expect(firstPass).toHaveLength(2);
    expect(firstPass[0]?.category_id).toBe(catB);
    expect(firstPass[0]?.is_primary).toBe(true);
    expect(firstPass[1]?.category_id).toBe(catA);
    expect(firstPass[1]?.is_primary).toBe(false);
    const retainedRuleBId = firstPass[0]!.id;

    // Replace with [catB, catC] -> catA deleted, catB retained with same ID, catC added
    const secondPass = replaceAutoCategoryRules({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      counterparty: "Wubnesh Bakery",
      flow: "DEBIT",
      categoryIds: [catB, catC],
      primaryCategoryId: catC,
    });
    expect(secondPass).toHaveLength(2);
    expect(
      findMatchingAutoCategoryRules({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        counterparty: "wubnesh bakery",
        flow: "expense",
      }).map((r) => ({ id: r.id, cat: r.category_id, primary: r.is_primary })),
    ).toEqual([
      { id: secondPass[0]!.id, cat: catC, primary: true },
      { id: retainedRuleBId, cat: catB, primary: false },
    ]);

    // Empty array clears all rules for that counterparty + flow
    expect(
      replaceAutoCategoryRules({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        counterparty: "wubnesh bakery",
        flow: "expense",
        categoryIds: [],
      }),
    ).toEqual([]);
    expect(listAutoCategoryRules(DEFAULT_PREAUTH_BUSINESS_ID)).toHaveLength(0);
  });

  it("stores local-only TransactionSourceSmsRecord in MMKV v4", () => {
    const record = createTransactionSourceSmsRecord({
      transaction_reference: "FT999",
      body: "Credited ETB 500.00",
      sender_address: "CBE",
      received_at: "2026-04-01T10:00:00.000Z",
      message_id: "sms-42",
    });

    saveTransactionSourceSms(record);

    expect(getTransactionSourceSmsByReference("FT999")?.body).toBe(
      "Credited ETB 500.00",
    );
    expect(listTransactionSourceSms()).toHaveLength(1);
  });
});
