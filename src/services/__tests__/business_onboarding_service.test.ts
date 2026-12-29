import { createAccount } from "../../models/account";
import {
  createBranch,
  DEFAULT_PREAUTH_MAIN_BRANCH_ID,
} from "../../models/branch";
import {
  createBusiness,
  DEFAULT_PREAUTH_BUSINESS_ID,
} from "../../models/business";
import { createTransaction } from "../../models/transaction";
import { accountProvider$ } from "../../providers/account_provider";
import { autoCategoryRuleProvider$ } from "../../providers/auto_category_rule_provider";
import { businessProvider$ } from "../../providers/business_provider";
import { categoryProvider$ } from "../../providers/category_provider";
import { failedParseProvider$ } from "../../providers/failed_parse_provider";
import { transactionProvider$ } from "../../providers/transaction_provider";
import { initializeDefaultBusinessContext } from "../../repositories/business_repository";
import {
  type OnboardingSupabasePort,
  onboardOwnerBusiness,
} from "../business_onboarding_service";

function makeRealFixtures(ownerId = "user-owner-1") {
  const business = createBusiness({
    id: "11111111-1111-4111-8111-111111111111",
    name: "Abyssinia Coffee",
    code: "ABYSSINIA_1234",
    created_by: ownerId,
  });
  const branch = createBranch({
    id: "22222222-2222-4222-8222-222222222222",
    business_id: business.id,
    name: "Main Branch",
    code: "MAIN",
    is_main: true,
    is_active: true,
  });
  return { business, branch, memberId: "33333333-3333-4333-8333-333333333333" };
}

function resetProviders() {
  businessProvider$.businesses.set({});
  businessProvider$.branches.set({});
  businessProvider$.activeBusinessId.set(null);
  businessProvider$.activeBranchId.set(null);
  accountProvider$.byId.set({});
  transactionProvider$.byId.set({});
  categoryProvider$.byId.set({});
  autoCategoryRuleProvider$.byId.set({});
  failedParseProvider$.byId.set({});
}

describe("business_onboarding_service (M4T3)", () => {
  beforeEach(() => {
    resetProviders();
  });

  it("rejects blank business names and empty businessTypes via Zod validation without calling Supabase", async () => {
    const rpc = jest.fn();
    const getUser = jest.fn();
    const blankNameOutcome = await onboardOwnerBusiness(
      { businessName: "   ", businessTypes: ["retail_shop"] },
      { client: { getUser, rpc } },
    );

    expect(blankNameOutcome.status).toBe("error");

    const emptyTypesOutcome = await onboardOwnerBusiness(
      { businessName: "Abyssinia Coffee", businessTypes: [] },
      { client: { getUser, rpc } },
    );

    expect(emptyTypesOutcome).toEqual({
      status: "error",
      message: "Select at least one business type",
    });
    expect(getUser).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns an error when the user is not authenticated", async () => {
    const rpc = jest.fn();
    const client: OnboardingSupabasePort = {
      getUser: jest.fn().mockResolvedValue({
        data: { user: null },
        error: null,
      }),
      rpc,
    };

    const outcome = await onboardOwnerBusiness(
      { businessName: "Abyssinia Coffee", businessTypes: ["retail_shop"] },
      { client },
    );

    expect(outcome).toEqual({
      status: "error",
      message: "You must be signed in to onboard a business.",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("calls atomic onboard_owner_business RPC, clears pre-auth dev seed data, and activates the real business context", async () => {
    // Seed pre-auth dev business + records
    initializeDefaultBusinessContext();
    const devAccount = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      bank_id: 1,
      account_number_masked: "1****0001",
      account_match_key: "0001",
      account_holder_name: "Dev Shop",
    });
    const realAccount = createAccount({
      business_id: "11111111-1111-4111-8111-111111111111",
      bank_id: 1,
      account_number_masked: "1****9999",
      account_match_key: "9999",
      account_holder_name: "Abyssinia Coffee",
    });
    accountProvider$.byId.set({
      [devAccount.id]: devAccount,
      [realAccount.id]: realAccount,
    });

    const devTx = createTransaction({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: devAccount.id,
      bank_id: 1,
      amount: 100,
      type: "CREDIT",
      source_fingerprint: "dev-fp-1",
    });
    const realTx = createTransaction({
      business_id: "11111111-1111-4111-8111-111111111111",
      branch_id: "22222222-2222-4222-8222-222222222222",
      account_id: realAccount.id,
      bank_id: 1,
      amount: 250,
      type: "CREDIT",
      source_fingerprint: "real-fp-1",
    });
    transactionProvider$.byId.set({
      [devTx.id]: devTx,
      [realTx.id]: realTx,
    });

    const fixtures = makeRealFixtures();
    const rpc = jest.fn().mockResolvedValue({
      data: {
        business: fixtures.business,
        branch: fixtures.branch,
        member_id: fixtures.memberId,
        already_existed: false,
      },
      error: null,
    });
    const client: OnboardingSupabasePort = {
      getUser: jest.fn().mockResolvedValue({
        data: {
          user: {
            id: "user-owner-1",
            email: "owner@example.com",
            user_metadata: { full_name: "Abebe Kebede" },
          },
        },
        error: null,
      }),
      rpc,
    };

    const outcome = await onboardOwnerBusiness(
      {
        businessName: "Abyssinia Coffee",
        displayName: "Abebe Kebede",
        businessTypes: ["wholesale", "retail_shop"],
        city: "Addis Ababa",
        staffSize: "2-5",
        currencyCode: "etb",
      },
      { client },
    );

    expect(rpc).toHaveBeenCalledWith("onboard_owner_business", {
      p_business_name: "Abyssinia Coffee",
      p_display_name: "Abebe Kebede",
      p_business_code: null,
      p_currency_code: "ETB",
      p_timezone: "Africa/Addis_Ababa",
      p_business_types: ["wholesale", "retail_shop"],
      p_city: "Addis Ababa",
      p_staff_size: "2-5",
    });
    expect(outcome).toEqual({
      status: "ok",
      userId: "user-owner-1",
      businessId: fixtures.business.id,
      branchId: fixtures.branch.id,
      alreadyExisted: false,
    });

    // Dev seed cleared, real records preserved
    expect(
      businessProvider$.businesses.peek()[DEFAULT_PREAUTH_BUSINESS_ID],
    ).toBeUndefined();
    expect(
      businessProvider$.branches.peek()[DEFAULT_PREAUTH_MAIN_BRANCH_ID],
    ).toBeUndefined();
    expect(accountProvider$.byId.peek()[devAccount.id]).toBeUndefined();
    expect(accountProvider$.byId.peek()[realAccount.id]).toBeDefined();
    expect(transactionProvider$.byId.peek()[devTx.id]).toBeUndefined();
    expect(transactionProvider$.byId.peek()[realTx.id]).toBeDefined();

    // Real business context activated
    expect(businessProvider$.activeBusinessId.peek()).toBe(
      fixtures.business.id,
    );
    expect(businessProvider$.activeBranchId.peek()).toBe(fixtures.branch.id);
  });

  it("is idempotent when the RPC returns already_existed: true without re-running dev seed cleanup", async () => {
    initializeDefaultBusinessContext();
    const fixtures = makeRealFixtures();
    const client: OnboardingSupabasePort = {
      getUser: jest.fn().mockResolvedValue({
        data: { user: { id: "user-owner-1", email: "owner@example.com" } },
        error: null,
      }),
      rpc: jest.fn().mockResolvedValue({
        data: {
          business: fixtures.business,
          branch: fixtures.branch,
          member_id: fixtures.memberId,
          already_existed: true,
        },
        error: null,
      }),
    };

    const outcome = await onboardOwnerBusiness(
      { businessName: "Abyssinia Coffee", businessTypes: ["retail_shop"] },
      { client },
    );

    expect(outcome.status).toBe("ok");
    if (outcome.status === "ok") {
      expect(outcome.alreadyExisted).toBe(true);
      expect(outcome.businessId).toBe(fixtures.business.id);
      expect(outcome.branchId).toBe(fixtures.branch.id);
    }
    expect(
      businessProvider$.businesses.peek()[DEFAULT_PREAUTH_BUSINESS_ID],
    ).toBeDefined();
    expect(businessProvider$.activeBusinessId.peek()).toBe(
      fixtures.business.id,
    );
  });

  it("surfaces RLS/RPC errors cleanly without mutating local business context", async () => {
    initializeDefaultBusinessContext();
    const client: OnboardingSupabasePort = {
      getUser: jest.fn().mockResolvedValue({
        data: { user: { id: "user-owner-1" } },
        error: null,
      }),
      rpc: jest.fn().mockResolvedValue({
        data: null,
        error: {
          message: "new row violates row-level security policy",
          code: "42501",
        },
      }),
    };

    const outcome = await onboardOwnerBusiness(
      { businessName: "Blocked Biz", businessTypes: ["retail_shop"] },
      { client },
    );

    expect(outcome).toEqual({
      status: "error",
      message: "new row violates row-level security policy",
    });
    expect(businessProvider$.activeBusinessId.peek()).toBe(
      DEFAULT_PREAUTH_BUSINESS_ID,
    );
  });
});
