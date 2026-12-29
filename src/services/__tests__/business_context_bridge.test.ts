import type { Session } from "@supabase/supabase-js";
import { supabase } from "../../lib/supabase/client";
import { createAccount } from "../../models/account";
import { createAutoCategoryRule } from "../../models/auto_category_rule";
import {
  createBranch,
  DEFAULT_PREAUTH_MAIN_BRANCH_ID,
} from "../../models/branch";
import {
  createBusiness,
  DEFAULT_PREAUTH_BUSINESS_ID,
} from "../../models/business";
import { createCategory } from "../../models/category";
import { createTransaction } from "../../models/transaction";
import { createTransactionSourceSmsRecord } from "../../models/transaction_source_sms";
import { accountProvider$ } from "../../providers/account_provider";
import { autoCategoryRuleProvider$ } from "../../providers/auto_category_rule_provider";
import {
  businessProvider$,
  canUsePaidFeatures$,
  isBusinessSuspended$,
} from "../../providers/business_provider";
import { categoryProvider$ } from "../../providers/category_provider";
import { failedParseProvider$ } from "../../providers/failed_parse_provider";
import {
  transactionList$,
  transactionProvider$,
} from "../../providers/transaction_provider";
import {
  configureSupabaseRemoteClient,
  resetSupabaseRemoteClient,
  type SupabaseRemoteClientLike,
} from "../../repositories/supabase_remote_plugin";
import { initializeDefaultBusinessContext } from "../../repositories/business_repository";
import { addFailedParse } from "../../repositories/failed_parse_repository";
import {
  listTransactionSourceSms,
  saveTransactionSourceSms,
} from "../../repositories/transaction_source_sms_repository";
import type { AuthClientPort } from "../auth_service";
import {
  businessContextBridgeState$,
  clearBusinessContextOnSignOut,
  prepareSignOut,
  refreshActiveBusinessStatus,
  restoreActiveBusinessContext,
  setActiveBusinessContextFromAuth,
  startAuthBusinessContextBridge,
  type BusinessContextBridgePort,
} from "../business_context_bridge";

const flushMicrotasks = async () => {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
};

function resetBridgeAndBusinessProvider() {
  accountProvider$.byId.set({});
  businessProvider$.businesses.set({});
  businessProvider$.branches.set({});
  businessProvider$.activeBusinessId.set(null);
  businessProvider$.activeBranchId.set(null);
  businessContextBridgeState$.set({
    status: "idle",
    needsOnboarding: false,
    lastError: null,
  });
}

function makeOwnerFixtures() {
  const business = createBusiness({
    id: "11111111-1111-4111-8111-111111111111",
    name: "Abyssinia Coffee",
    code: "ABYSSINIA",
    created_by: "user-owner-1",
  });
  const mainBranch = createBranch({
    id: "22222222-2222-4222-8222-222222222222",
    business_id: business.id,
    name: "Main Branch",
    code: "MAIN",
    is_main: true,
    is_active: true,
  });
  const secondBranch = createBranch({
    id: "22222222-2222-4222-8222-222222222223",
    business_id: business.id,
    name: "Bole Branch",
    code: "BOLE",
    is_main: false,
    is_active: true,
  });
  return { business, mainBranch, secondBranch };
}

describe("business_context_bridge (M4T4)", () => {
  beforeEach(() => {
    resetBridgeAndBusinessProvider();
  });

  it("loads businesses, branches, and branch_memberships online, sets active context, and flushes remote sync", async () => {
    const { business, mainBranch, secondBranch } = makeOwnerFixtures();
    const flushSync = jest.fn(async () => {});

    const port: BusinessContextBridgePort = {
      getUser: jest.fn().mockResolvedValue({
        data: { user: { id: "user-owner-1" } },
        error: null,
      }),
      fetchBusinesses: jest.fn().mockResolvedValue({
        data: [business],
        error: null,
      }),
      fetchBranches: jest.fn().mockResolvedValue({
        data: [mainBranch, secondBranch],
        error: null,
      }),
      fetchBranchMemberships: jest.fn().mockResolvedValue({
        data: [
          {
            id: "bm-1",
            business_id: business.id,
            branch_id: secondBranch.id,
            member_id: "member-1",
            is_active: true,
          },
        ],
        error: null,
      }),
    };

    const outcome = await restoreActiveBusinessContext({
      client: port,
      flushSync,
    });

    expect(port.fetchBranchMemberships).toHaveBeenCalledWith(
      business.id,
      "user-owner-1",
    );
    expect(outcome).toEqual({
      status: "restored",
      businessId: business.id,
      branchId: secondBranch.id,
      source: "remote",
    });
    expect(businessProvider$.activeBusinessId.peek()).toBe(business.id);
    expect(businessProvider$.activeBranchId.peek()).toBe(secondBranch.id);
    expect(businessProvider$.businesses.peek()[business.id]?.name).toBe(
      "Abyssinia Coffee",
    );
    expect(businessProvider$.branches.peek()[mainBranch.id]).toBeDefined();
    expect(businessProvider$.branches.peek()[secondBranch.id]).toBeDefined();
    expect(businessContextBridgeState$.peek().needsOnboarding).toBe(false);
    expect(flushSync).toHaveBeenCalledTimes(1);
  });

  it("signals onboarding is required when online and no business exists for the user", async () => {
    const flushSync = jest.fn(async () => {});
    const port: BusinessContextBridgePort = {
      getUser: jest.fn().mockResolvedValue({
        data: { user: { id: "user-new-1" } },
        error: null,
      }),
      fetchBusinesses: jest.fn().mockResolvedValue({
        data: [],
        error: null,
      }),
      fetchBranches: jest.fn(),
      fetchBranchMemberships: jest.fn(),
    };

    const outcome = await restoreActiveBusinessContext({
      client: port,
      flushSync,
    });

    expect(outcome).toEqual({
      status: "needs_onboarding",
      userId: "user-new-1",
    });
    expect(businessContextBridgeState$.peek().needsOnboarding).toBe(true);
    expect(businessContextBridgeState$.peek().status).toBe("needs_onboarding");
    expect(flushSync).not.toHaveBeenCalled();
  });

  it("falls back to MMKV-persisted businessProvider$ state when offline for a signed-in owner, but rejects DEFAULT_PREAUTH_BUSINESS_ID", async () => {
    const { business, mainBranch } = makeOwnerFixtures();
    const flushSync = jest.fn(async () => {});

    // 1. Real persisted business in businessProvider$
    businessProvider$.businesses.set({ [business.id]: business });
    businessProvider$.branches.set({ [mainBranch.id]: mainBranch });
    businessProvider$.activeBusinessId.set(business.id);
    businessProvider$.activeBranchId.set(mainBranch.id);

    const offlinePort: BusinessContextBridgePort = {
      getUser: jest.fn().mockResolvedValue({
        data: { user: { id: "user-owner-1" } },
        error: null,
      }),
      fetchBusinesses: jest.fn().mockResolvedValue({
        data: null,
        error: { message: "Network request failed" },
      }),
      fetchBranches: jest.fn(),
      fetchBranchMemberships: jest.fn(),
    };

    const offlineResult = await restoreActiveBusinessContext({
      client: offlinePort,
      flushSync,
    });

    expect(offlineResult).toEqual({
      status: "restored",
      businessId: business.id,
      branchId: mainBranch.id,
      source: "offline_cache",
    });
    expect(businessProvider$.activeBusinessId.peek()).toBe(business.id);
    expect(businessProvider$.activeBranchId.peek()).toBe(mainBranch.id);

    // 1b. Stale/missing cached activeBranchId falls back to Main Branch and persists it
    businessProvider$.activeBranchId.set("stale-branch-id");
    const staleBranchOfflineResult = await restoreActiveBusinessContext({
      client: offlinePort,
      flushSync,
    });
    expect(staleBranchOfflineResult).toEqual({
      status: "restored",
      businessId: business.id,
      branchId: mainBranch.id,
      source: "offline_cache",
    });
    expect(businessProvider$.activeBranchId.peek()).toBe(mainBranch.id);

    // 2. DEFAULT_PREAUTH_BUSINESS_ID must NOT be treated as a valid offline fallback
    const preauthBiz = createBusiness({
      id: DEFAULT_PREAUTH_BUSINESS_ID,
      name: "My Shop",
    });
    const preauthBranch = createBranch({
      id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      name: "Main Branch",
      is_main: true,
    });
    businessProvider$.businesses.set({ [preauthBiz.id]: preauthBiz });
    businessProvider$.branches.set({ [preauthBranch.id]: preauthBranch });
    businessProvider$.activeBusinessId.set(DEFAULT_PREAUTH_BUSINESS_ID);
    businessProvider$.activeBranchId.set(DEFAULT_PREAUTH_MAIN_BRANCH_ID);

    const preauthFallback = await restoreActiveBusinessContext({
      client: offlinePort,
      flushSync,
    });

    expect(preauthFallback.status).toBe("offline_no_cache");
  });

  it("setActiveBusinessContextFromAuth updates active context and flushes sync only for real business IDs", async () => {
    const flushSync = jest.fn(async () => {});

    await setActiveBusinessContextFromAuth(
      DEFAULT_PREAUTH_BUSINESS_ID,
      DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      { flushSync },
    );
    expect(flushSync).not.toHaveBeenCalled();

    await setActiveBusinessContextFromAuth(
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
      { flushSync },
    );
    expect(businessProvider$.activeBusinessId.peek()).toBe(
      "11111111-1111-4111-8111-111111111111",
    );
    expect(businessProvider$.activeBranchId.peek()).toBe(
      "22222222-2222-4222-8222-222222222222",
    );
    expect(flushSync).toHaveBeenCalledTimes(1);
  });

  it("clearBusinessContextOnSignOut clears businessProvider$ and signs out Supabase Auth", async () => {
    const { business, mainBranch } = makeOwnerFixtures();
    businessProvider$.businesses.set({ [business.id]: business });
    businessProvider$.branches.set({ [mainBranch.id]: mainBranch });
    businessProvider$.activeBusinessId.set(business.id);
    businessProvider$.activeBranchId.set(mainBranch.id);

    const signOutFn = jest
      .fn()
      .mockResolvedValue({ ok: true, errorMessage: null });
    await clearBusinessContextOnSignOut({ signOutFn });

    expect(signOutFn).toHaveBeenCalledTimes(1);
    expect(businessProvider$.activeBusinessId.peek()).toBeNull();
    expect(businessProvider$.activeBranchId.peek()).toBeNull();
    expect(businessProvider$.businesses.peek()).toEqual({});
    expect(businessProvider$.branches.peek()).toEqual({});
  });

  it("wires SIGNED_IN and SIGNED_OUT via onAuthStateChange", async () => {
    const { business, mainBranch } = makeOwnerFixtures();
    const flushSync = jest.fn(async () => {});
    const capturedRef: {
      cb: ((event: string, session: Session | null) => void) | null;
    } = { cb: null };
    const unsubscribe = jest.fn();

    const authPort: AuthClientPort = {
      signInWithOAuth: jest.fn(),
      setSession: jest.fn(),
      signOut: jest.fn(),
      getSession: jest.fn(),
      onAuthStateChange: (cb) => {
        capturedRef.cb = cb as unknown as (
          event: string,
          session: Session | null,
        ) => void;
        return { data: { subscription: { unsubscribe } } };
      },
    };

    const bridgePort: BusinessContextBridgePort = {
      getUser: jest.fn().mockResolvedValue({
        data: { user: { id: "user-owner-1" } },
        error: null,
      }),
      fetchBusinesses: jest.fn().mockResolvedValue({
        data: [business],
        error: null,
      }),
      fetchBranches: jest.fn().mockResolvedValue({
        data: [mainBranch],
        error: null,
      }),
      fetchBranchMemberships: jest.fn().mockResolvedValue({
        data: [],
        error: null,
      }),
    };

    const handle = startAuthBusinessContextBridge({
      auth: authPort,
      client: bridgePort,
      flushSync,
    });

    capturedRef.cb?.("SIGNED_IN", { user: { id: "user-owner-1" } } as Session);
    await flushMicrotasks();

    expect(businessProvider$.activeBusinessId.peek()).toBe(business.id);
    expect(businessProvider$.activeBranchId.peek()).toBe(mainBranch.id);

    capturedRef.cb?.("SIGNED_OUT", null);
    await flushMicrotasks();

    expect(businessProvider$.activeBusinessId.peek()).toBeNull();
    expect(businessProvider$.activeBranchId.peek()).toBeNull();
    expect(businessProvider$.businesses.peek()).toEqual({});
    expect(businessProvider$.branches.peek()).toEqual({});

    handle.unsubscribe();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("clears pre-auth seed data on remote restore while preserving real business records", async () => {
    const { business, mainBranch } = makeOwnerFixtures();
    initializeDefaultBusinessContext();

    const preauthAccount = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      bank_id: 1,
      account_number_masked: "****0001",
      account_match_key: "0001",
      account_holder_name: "Dev Shop",
    });
    const realAccount = createAccount({
      business_id: business.id,
      bank_id: 1,
      account_number_masked: "****9999",
      account_match_key: "9999",
      account_holder_name: "Abyssinia Coffee",
    });
    accountProvider$.byId.set({
      [preauthAccount.id]: preauthAccount,
      [realAccount.id]: realAccount,
    });

    const port: BusinessContextBridgePort = {
      getUser: jest.fn().mockResolvedValue({
        data: { user: { id: "user-owner-1" } },
        error: null,
      }),
      fetchBusinesses: jest.fn().mockResolvedValue({
        data: [business],
        error: null,
      }),
      fetchBranches: jest.fn().mockResolvedValue({
        data: [mainBranch],
        error: null,
      }),
      fetchBranchMemberships: jest.fn().mockResolvedValue({
        data: [],
        error: null,
      }),
    };

    await restoreActiveBusinessContext({
      client: port,
      flushSync: jest.fn(async () => {}),
    });

    expect(accountProvider$.byId[preauthAccount.id].peek()).toBeUndefined();
    expect(accountProvider$.byId[realAccount.id].peek()?.id).toBe(
      realAccount.id,
    );
  });

  it("triggers offline fallback when fetchBranchMemberships fails instead of silently defaulting to Main Branch", async () => {
    const { business, mainBranch, secondBranch } = makeOwnerFixtures();
    businessProvider$.businesses.set({ [business.id]: business });
    businessProvider$.branches.set({
      [mainBranch.id]: mainBranch,
      [secondBranch.id]: secondBranch,
    });
    businessProvider$.activeBusinessId.set(business.id);
    businessProvider$.activeBranchId.set(secondBranch.id);

    const port: BusinessContextBridgePort = {
      getUser: jest.fn().mockResolvedValue({
        data: { user: { id: "user-owner-1" } },
        error: null,
      }),
      fetchBusinesses: jest.fn().mockResolvedValue({
        data: [business],
        error: null,
      }),
      fetchBranches: jest.fn().mockResolvedValue({
        data: [mainBranch, secondBranch],
        error: null,
      }),
      fetchBranchMemberships: jest.fn().mockResolvedValue({
        data: null,
        error: { message: "Network request failed" },
      }),
    };

    const outcome = await restoreActiveBusinessContext({
      client: port,
      flushSync: jest.fn(async () => {}),
    });

    expect(outcome).toEqual({
      status: "restored",
      businessId: business.id,
      branchId: secondBranch.id,
      source: "offline_cache",
    });
    expect(businessProvider$.activeBranchId.peek()).toBe(secondBranch.id);
  });

  it("wipes all business-scoped MMKV stores and transaction_source_sms on sign-out (ADR 0007)", async () => {
    const { business, mainBranch } = makeOwnerFixtures();
    businessProvider$.businesses.set({ [business.id]: business });
    businessProvider$.branches.set({ [mainBranch.id]: mainBranch });
    businessProvider$.activeBusinessId.set(business.id);
    businessProvider$.activeBranchId.set(mainBranch.id);

    const acc = createAccount({
      business_id: business.id,
      branch_id: mainBranch.id,
      bank_id: 1,
      account_number_masked: "****1234",
      account_match_key: "1234",
      account_holder_name: "Abyssinia Coffee",
    });
    const cat = createCategory({
      business_id: business.id,
      name: "Inventory",
      flow: "expense",
    });
    const rule = createAutoCategoryRule({
      business_id: business.id,
      flow: "expense",
      category_id: cat.id,
      counterparty: "Supplier",
    });
    const tx = createTransaction({
      business_id: business.id,
      branch_id: mainBranch.id,
      account_id: acc.id,
      amount: 500,
      type: "DEBIT",
      reference: "FT-SIGN-OUT-1",
      source_fingerprint: "fp-signout-1",
    });
    accountProvider$.byId.set({ [acc.id]: acc });
    categoryProvider$.byId.set({ [cat.id]: cat });
    autoCategoryRuleProvider$.byId.set({ [rule.id]: rule });
    transactionProvider$.byId.set({ [tx.id]: tx });
    addFailedParse({
      sender: "CBE",
      body: "unparsed",
      reason: "test",
    });
    saveTransactionSourceSms(
      createTransactionSourceSmsRecord({
        transaction_reference: "FT-SIGN-OUT-1",
        body: "Raw SMS",
        sender_address: "CBE",
      }),
    );

    const outcome = await clearBusinessContextOnSignOut({
      signOutFn: async () => ({ ok: true, errorMessage: null }),
    });

    expect(outcome.ok).toBe(true);
    expect(businessProvider$.activeBusinessId.peek()).toBeNull();
    expect(businessProvider$.activeBranchId.peek()).toBeNull();
    expect(accountProvider$.byId.peek()).toEqual({});
    expect(transactionProvider$.byId.peek()).toEqual({});
    expect(categoryProvider$.byId.peek()).toEqual({});
    expect(autoCategoryRuleProvider$.byId.peek()).toEqual({});
    expect(failedParseProvider$.byId.peek()).toEqual({});
    expect(listTransactionSourceSms()).toEqual([]);
  });

  it("hydrates accounts from Supabase before marking context restored and falls back to MMKV when offline (ADR 0007)", async () => {
    const { business, mainBranch } = makeOwnerFixtures();
    const remoteAccount = createAccount({
      business_id: business.id,
      branch_id: mainBranch.id,
      bank_id: 1,
      account_number_masked: "1****4623",
      account_match_key: "1000181714623",
      account_holder_name: "Abyssinia Coffee",
    });

    const events: string[] = [];
    const port: BusinessContextBridgePort = {
      getUser: jest.fn().mockResolvedValue({
        data: { user: { id: "user-owner-1" } },
        error: null,
      }),
      fetchBusinesses: jest.fn().mockResolvedValue({
        data: [business],
        error: null,
      }),
      fetchBranches: jest.fn().mockResolvedValue({
        data: [mainBranch],
        error: null,
      }),
      fetchBranchMemberships: jest.fn().mockResolvedValue({
        data: [],
        error: null,
      }),
      fetchAccounts: jest.fn(async () => {
        events.push("fetchAccounts");
        return { data: [remoteAccount], error: null };
      }),
    };

    const outcome = await restoreActiveBusinessContext({
      client: port,
      flushSync: jest.fn(async () => {
        events.push("flushSync");
      }),
    });

    expect(outcome.status).toBe("restored");
    expect(events).toEqual(["fetchAccounts", "flushSync"]);
    expect(accountProvider$.byId[remoteAccount.id].peek()?.id).toBe(
      remoteAccount.id,
    );

    // Offline fallback: fetchAccounts fails -> cached MMKV accounts preserved
    const offlinePort: BusinessContextBridgePort = {
      ...port,
      fetchAccounts: jest.fn(async () => ({
        data: null,
        error: { message: "Network offline" },
      })),
    };
    const offlineOutcome = await restoreActiveBusinessContext({
      client: offlinePort,
      flushSync: jest.fn(async () => {}),
    });
    expect(offlineOutcome.status).toBe("restored");
    expect(accountProvider$.byId[remoteAccount.id].peek()?.id).toBe(
      remoteAccount.id,
    );

    // Needs onboarding -> never calls fetchAccounts
    const onboardingFetchAccounts = jest.fn();
    const onboardingPort: BusinessContextBridgePort = {
      getUser: jest.fn().mockResolvedValue({
        data: { user: { id: "user-new-1" } },
        error: null,
      }),
      fetchBusinesses: jest.fn().mockResolvedValue({
        data: [],
        error: null,
      }),
      fetchBranches: jest.fn(),
      fetchBranchMemberships: jest.fn(),
      fetchAccounts: onboardingFetchAccounts,
    };
    const onboardingOutcome = await restoreActiveBusinessContext({
      client: onboardingPort,
      flushSync: jest.fn(async () => {}),
    });
    expect(onboardingOutcome.status).toBe("needs_onboarding");
    expect(onboardingFetchAccounts).not.toHaveBeenCalled();
  });

  it("hydrates remote transactions automatically when a user signs in again after sign-out", async () => {
    const { business, mainBranch } = makeOwnerFixtures();
    const remoteAccount = createAccount({
      business_id: business.id,
      branch_id: mainBranch.id,
      bank_id: 1,
      account_number_masked: "1****4623",
      account_match_key: "1000181714623",
      account_holder_name: "Abyssinia Coffee",
    });
    const remoteTx = createTransaction({
      business_id: business.id,
      branch_id: mainBranch.id,
      account_id: remoteAccount.id,
      bank_id: 1,
      amount: 1850,
      type: "CREDIT",
      reference: "FT-RELOGIN-1",
      source_fingerprint: "fp-relogin-1",
    });

    const remoteClient = {
      from(table: string) {
        const rows =
          table === "transactions"
            ? [remoteTx]
            : table === "accounts"
              ? [remoteAccount]
              : [];
        const query = {
          eq: () => query,
          then: <T>(
            onfulfilled?:
              | ((value: { data: unknown[]; error: null }) => T | PromiseLike<T>)
              | null,
          ) => Promise.resolve({ data: rows, error: null }).then(onfulfilled),
        };
        return {
          select: () => query,
          upsert: () => Promise.resolve({ data: [], error: null }),
          delete: () => ({
            eq: () => ({
              in: () => Promise.resolve({ data: [], error: null }),
            }),
          }),
        };
      },
    } as unknown as SupabaseRemoteClientLike;
    configureSupabaseRemoteClient(remoteClient);

    try {
      await clearBusinessContextOnSignOut({
        signOutFn: async () => ({ ok: true, errorMessage: null }),
      });
      expect(transactionList$.get()).toHaveLength(0);

      const port: BusinessContextBridgePort = {
        getUser: jest.fn().mockResolvedValue({
          data: { user: { id: "user-owner-1" } },
          error: null,
        }),
        fetchBusinesses: jest.fn().mockResolvedValue({
          data: [business],
          error: null,
        }),
        fetchBranches: jest.fn().mockResolvedValue({
          data: [mainBranch],
          error: null,
        }),
        fetchBranchMemberships: jest.fn().mockResolvedValue({
          data: [],
          error: null,
        }),
        fetchAccounts: jest.fn().mockResolvedValue({
          data: [remoteAccount],
          error: null,
        }),
      };

      const outcome = await restoreActiveBusinessContext({ client: port });
      expect(outcome.status).toBe("restored");
      expect(transactionList$.get().map((t) => t.id)).toContain(remoteTx.id);
    } finally {
      resetSupabaseRemoteClient();
    }
  });

  it("prepareSignOut flushes pending changes when online and reports remaining unsynced changes when offline", async () => {
    const { business, mainBranch } = makeOwnerFixtures();
    businessProvider$.businesses.set({ [business.id]: business });
    businessProvider$.branches.set({ [mainBranch.id]: mainBranch });
    businessProvider$.activeBusinessId.set(business.id);
    businessProvider$.activeBranchId.set(mainBranch.id);

    // Clear any prior pending state
    await clearBusinessContextOnSignOut({
      signOutFn: async () => ({ ok: true, errorMessage: null }),
    });
    businessProvider$.businesses.set({ [business.id]: business });
    businessProvider$.branches.set({ [mainBranch.id]: mainBranch });
    businessProvider$.activeBusinessId.set(business.id);
    businessProvider$.activeBranchId.set(mainBranch.id);

    const acc = createAccount({
      business_id: business.id,
      branch_id: mainBranch.id,
      bank_id: 1,
      account_number_masked: "1****4623",
      account_match_key: "1000181714623",
      account_holder_name: "Abyssinia Coffee",
    });

    // Offline mutation -> pending > 0
    const offlineClient = {
      from: () => ({
        select: () => ({
          eq: () =>
            Promise.resolve({ data: null, error: { message: "Offline" } }),
        }),
        upsert: () =>
          Promise.resolve({ data: null, error: { message: "Offline" } }),
        delete: () => ({
          eq: () => ({
            in: () =>
              Promise.resolve({ data: null, error: { message: "Offline" } }),
          }),
        }),
      }),
    } as unknown as SupabaseRemoteClientLike;
    configureSupabaseRemoteClient(offlineClient);

    try {
      accountProvider$.byId[acc.id].set(acc);
      await flushMicrotasks();

      const offlinePrep = await prepareSignOut();
      expect(offlinePrep.hasUnsyncedChanges).toBe(true);
      expect(offlinePrep.pendingCount).toBeGreaterThan(0);

      // Also verify via upsertTransaction (same path as sms_service.ts)
      const tx = createTransaction({
        business_id: business.id,
        branch_id: mainBranch.id,
        account_id: acc.id,
        bank_id: 1,
        amount: 500,
        type: "CREDIT",
        reference: "FT-OFFLINE-POPUP-1",
        source_fingerprint: "fp-offline-popup-1",
      });
      transactionProvider$.byId[tx.id].set(tx);
      await flushMicrotasks();
      const txOfflinePrep = await prepareSignOut();
      expect(txOfflinePrep.hasUnsyncedChanges).toBe(true);
      // 1 account + 1 transaction for this business = 2 (auto-seeded categories excluded)
      expect(txOfflinePrep.pendingCount).toBe(2);

      // Foreign business pending row does not inflate active business's pendingCount
      const foreignTx = createTransaction({
        business_id: "88888888-8888-4888-8888-888888888888",
        branch_id: mainBranch.id,
        account_id: acc.id,
        bank_id: 1,
        amount: 999,
        type: "CREDIT",
        reference: "FT-FOREIGN-PENDING",
        source_fingerprint: "fp-foreign-pending",
      });
      transactionProvider$.byId[foreignTx.id].set(foreignTx);
      await flushMicrotasks();
      const afterForeignPrep = await prepareSignOut();
      expect(afterForeignPrep.pendingCount).toBe(2);

      // Online flush -> pending cleared
      const onlineClient = {
        from: () => ({
          select: () => ({
            eq: () => Promise.resolve({ data: [], error: null }),
          }),
          upsert: () => Promise.resolve({ data: [], error: null }),
          delete: () => ({
            eq: () => ({
              in: () => Promise.resolve({ data: [], error: null }),
            }),
          }),
        }),
      } as unknown as SupabaseRemoteClientLike;
      configureSupabaseRemoteClient(onlineClient);

      const onlinePrep = await prepareSignOut();
      expect(onlinePrep).toEqual({
        hasUnsyncedChanges: false,
        pendingCount: 0,
      });
    } finally {
      resetSupabaseRemoteClient();
    }
  });
});

describe("business_context_bridge status-agnostic sync & refresh (M4T9-2)", () => {
  beforeEach(() => {
    resetBridgeAndBusinessProvider();
  });

  it("restores a suspended business without triggering needs_onboarding and updates entitlement selectors", async () => {
    const { business, mainBranch } = makeOwnerFixtures();
    const suspendedBusiness = {
      ...business,
      status: "suspended" as const,
      suspension_reason: "subscription_expired" as const,
      suspended_at: "2026-12-29T00:00:00.000Z",
    };
    const flushSync = jest.fn(async () => {});

    const port: BusinessContextBridgePort = {
      getUser: async () => ({
        data: { user: { id: "user-owner-1" } },
        error: null,
      }),
      fetchBusinesses: async () => ({
        data: [suspendedBusiness],
        error: null,
      }),
      fetchBranches: async () => ({
        data: [mainBranch],
        error: null,
      }),
      fetchBranchMemberships: async () => ({
        data: [],
        error: null,
      }),
      fetchAccounts: async () => ({
        data: [],
        error: null,
      }),
    };

    const result = await restoreActiveBusinessContext({
      client: port,
      flushSync,
    });

    expect(result).toEqual({
      status: "restored",
      businessId: suspendedBusiness.id,
      branchId: mainBranch.id,
      source: "remote",
    });
    expect(businessContextBridgeState$.needsOnboarding.peek()).toBe(false);
    expect(businessProvider$.businesses[suspendedBusiness.id].peek()?.status).toBe(
      "suspended",
    );
    expect(isBusinessSuspended$.peek()).toBe(true);
    expect(canUsePaidFeatures$.peek()).toBe(false);
  });

  it("refreshActiveBusinessStatus updates suspended/active state reactively and preserves cache on error", async () => {
    const { business } = makeOwnerFixtures();
    businessProvider$.businesses[business.id].set(business);
    businessProvider$.activeBusinessId.set(business.id);

    expect(isBusinessSuspended$.peek()).toBe(false);
    expect(canUsePaidFeatures$.peek()).toBe(true);

    // Remote suspends the business
    const suspendedBusiness = {
      ...business,
      status: "suspended" as const,
      suspension_reason: "payment_failed" as const,
      suspended_at: "2026-12-29T01:00:00.000Z",
    };
    const suspendResult = await refreshActiveBusinessStatus({
      client: {
        fetchBusinesses: async () => ({
          data: [suspendedBusiness],
          error: null,
        }),
      },
    });
    expect(suspendResult.ok).toBe(true);
    expect(isBusinessSuspended$.peek()).toBe(true);
    expect(canUsePaidFeatures$.peek()).toBe(false);
    expect(businessProvider$.businesses[business.id].peek()?.suspension_reason).toBe(
      "payment_failed",
    );

    // Offline / error preserves cached state without throwing
    const errorResult = await refreshActiveBusinessStatus({
      client: {
        fetchBusinesses: async () => ({
          data: null,
          error: { message: "Network request failed" },
        }),
      },
    });
    expect(errorResult.ok).toBe(false);
    expect(isBusinessSuspended$.peek()).toBe(true);
    expect(canUsePaidFeatures$.peek()).toBe(false);

    // Remote reactivates the business
    const reactivatedBusiness = {
      ...business,
      status: "active" as const,
      suspension_reason: null,
      suspended_at: null,
    };
    const reactivateResult = await refreshActiveBusinessStatus({
      client: {
        fetchBusinesses: async () => ({
          data: [reactivatedBusiness],
          error: null,
        }),
      },
    });
    expect(reactivateResult.ok).toBe(true);
    expect(isBusinessSuspended$.peek()).toBe(false);
    expect(canUsePaidFeatures$.peek()).toBe(true);
  });

  it("refreshActiveBusinessStatus skips unauthenticated and preauth contexts", async () => {
    const fetchBusinesses = jest.fn(async () => ({
      data: [],
      error: null,
    }));

    const unauthResult = await refreshActiveBusinessStatus({
      client: { fetchBusinesses },
    });
    expect(unauthResult).toEqual({ ok: false, skipped: true });
    expect(fetchBusinesses).not.toHaveBeenCalled();

    initializeDefaultBusinessContext();
    expect(businessProvider$.activeBusinessId.peek()).toBe(
      DEFAULT_PREAUTH_BUSINESS_ID,
    );

    const preauthResult = await refreshActiveBusinessStatus({
      client: { fetchBusinesses },
    });
    expect(preauthResult).toEqual({ ok: false, skipped: true });
    expect(fetchBusinesses).not.toHaveBeenCalled();
  });

  it("default fetchBusinesses query is status-agnostic (does not filter status = active)", async () => {
    const orderMock = jest.fn(async () => ({ data: [], error: null }));
    const eqMock = jest.fn(() => ({ order: orderMock }));
    const selectMock = jest.fn(() => ({
      order: orderMock,
      eq: eqMock,
    }));
    const fromSpy = jest.spyOn(supabase, "from").mockReturnValue({
      select: selectMock,
    } as never);

    try {
      const { business } = makeOwnerFixtures();
      businessProvider$.businesses[business.id].set(business);
      businessProvider$.activeBusinessId.set(business.id);

      await refreshActiveBusinessStatus();

      expect(fromSpy).toHaveBeenCalledWith("businesses");
      expect(selectMock).toHaveBeenCalledWith("*");
      expect(eqMock).not.toHaveBeenCalled();
      expect(orderMock).toHaveBeenCalledWith("created_at", {
        ascending: true,
      });
    } finally {
      fromSpy.mockRestore();
    }
  });
});
