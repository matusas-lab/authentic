import { batch } from "@legendapp/state";
import {
  type Branch,
  createDefaultPreauthMainBranch,
  DEFAULT_PREAUTH_MAIN_BRANCH_ID,
} from "../models/branch";
import {
  type Business,
  createDefaultPreauthBusiness,
  DEFAULT_PREAUTH_BUSINESS_ID,
} from "../models/business";
import { accountProvider$ } from "../providers/account_provider";
import { autoCategoryRuleProvider$ } from "../providers/auto_category_rule_provider";
import { businessProvider$ } from "../providers/business_provider";
import { categoryProvider$ } from "../providers/category_provider";
import { failedParseProvider$ } from "../providers/failed_parse_provider";
import { transactionProvider$ } from "../providers/transaction_provider";
import { clearTransactionSourceSms } from "./transaction_source_sms_repository";

export function getActiveBusiness(): Business | null {
  const id = businessProvider$.activeBusinessId.peek();
  if (!id) return null;
  return businessProvider$.businesses.peek()[id] ?? null;
}

export function getActiveBranch(): Branch | null {
  const id = businessProvider$.activeBranchId.peek();
  if (!id) return null;
  return businessProvider$.branches.peek()[id] ?? null;
}

export function listBusinesses(): Business[] {
  return Object.values(businessProvider$.businesses.peek());
}

export function listBranches(businessId?: string): Branch[] {
  const all = Object.values(businessProvider$.branches.peek());
  if (!businessId) return all;
  return all.filter((branch) => branch.business_id === businessId);
}

export function upsertBusiness(business: Business): void {
  businessProvider$.businesses[business.id].set(business);
}

export function upsertBranch(branch: Branch): void {
  businessProvider$.branches[branch.id].set(branch);
}

export function setActiveBusinessContext(
  businessId: string,
  branchId?: string | null,
): void {
  batch(() => {
    businessProvider$.activeBusinessId.set(businessId);
    if (branchId !== undefined) {
      businessProvider$.activeBranchId.set(branchId);
    }
  });
}

/**
 * Activates a real business context inside a single batch, optionally clearing
 * pre-auth dev seed data (`DEFAULT_PREAUTH_BUSINESS_ID`).
 */
export function activateBusinessContext(params: {
  businessId: string;
  branchId: string | null;
  clearPreauthSeed?: boolean;
}): void {
  batch(() => {
    if (params.clearPreauthSeed ?? true) {
      clearPreauthDevSeedData();
    }
    setActiveBusinessContext(params.businessId, params.branchId);
  });
}

/**
 * Seeds a deterministic pre-auth Business and Main Branch idempotently
 * when no active business context exists yet.
 */
export function initializeDefaultBusinessContext(): {
  business: Business;
  branch: Branch;
} {
  const currentBusinesses = businessProvider$.businesses.peek();
  const currentBranches = businessProvider$.branches.peek();
  const activeBusinessId = businessProvider$.activeBusinessId.peek();
  const activeBranchId = businessProvider$.activeBranchId.peek();

  let business = activeBusinessId
    ? currentBusinesses[activeBusinessId]
    : Object.values(currentBusinesses)[0];

  let branch = activeBranchId
    ? currentBranches[activeBranchId]
    : business
      ? Object.values(currentBranches).find(
          (b) => b.business_id === business.id && b.is_main,
        ) ??
        Object.values(currentBranches).find(
          (b) => b.business_id === business.id,
        )
      : undefined;

  if (!business) {
    business = createDefaultPreauthBusiness();
  }
  if (!branch) {
    branch = createDefaultPreauthMainBranch(business.id);
  }

  batch(() => {
    if (!currentBusinesses[business.id]) {
      businessProvider$.businesses[business.id].set(business);
    }
    if (!currentBranches[branch.id]) {
      businessProvider$.branches[branch.id].set(branch);
    }
    if (businessProvider$.activeBusinessId.peek() !== business.id) {
      businessProvider$.activeBusinessId.set(business.id);
    }
    if (businessProvider$.activeBranchId.peek() !== branch.id) {
      businessProvider$.activeBranchId.set(branch.id);
    }
  });

  if (__DEV__ && process.env.JEST_WORKER_ID === undefined) {
    console.log("[business-context] initializeDefaultBusinessContext", {
      businessId: business.id,
      businessName: business.name,
      branchId: branch.id,
      branchName: branch.name,
    });
  }

  return { business, branch };
}

export function clearBusinessContext(): void {
  batch(() => {
    businessProvider$.businesses.set({});
    businessProvider$.branches.set({});
    businessProvider$.activeBusinessId.set(null);
    businessProvider$.activeBranchId.set(null);
    businessProvider$.activeMember.set(null);
    accountProvider$.byId.set({});
    transactionProvider$.byId.set({});
    categoryProvider$.byId.set({});
    autoCategoryRuleProvider$.byId.set({});
    failedParseProvider$.byId.set({});
    clearTransactionSourceSms();
  });
}

export function resetBusinessContextToDefault(): {
  business: Business;
  branch: Branch;
} {
  clearBusinessContext();
  return initializeDefaultBusinessContext();
}

function deleteRecordsForBusiness(
  byIdObs: { peek(): Record<string, { id: string; business_id: string | null }> },
  businessId: string,
): void {
  const entries = byIdObs.peek();
  const mapObs = byIdObs as unknown as Record<string, { delete(): void }>;
  for (const [id, row] of Object.entries(entries)) {
    if (row.business_id === businessId) {
      mapObs[id].delete();
    }
  }
}

/**
 * Removes deterministic pre-auth dev seed records (`DEFAULT_PREAUTH_BUSINESS_ID`)
 * from local MMKV-backed providers so real onboarded business data is never
 * mixed with development seed data. Records belonging to real businesses are
 * preserved untouched.
 */
export function clearPreauthDevSeedData(): { clearedBusiness: boolean } {
  const preauthId = DEFAULT_PREAUTH_BUSINESS_ID;
  const currentBusinesses = businessProvider$.businesses.peek();
  const currentBranches = businessProvider$.branches.peek();
  const clearedBusiness = Boolean(currentBusinesses[preauthId]);

  batch(() => {
    if (currentBusinesses[preauthId]) {
      businessProvider$.businesses[preauthId].delete();
    }

    for (const [id, branch] of Object.entries(currentBranches)) {
      if (
        id === DEFAULT_PREAUTH_MAIN_BRANCH_ID ||
        branch.business_id === preauthId
      ) {
        businessProvider$.branches[id].delete();
      }
    }

    if (businessProvider$.activeBusinessId.peek() === preauthId) {
      businessProvider$.activeBusinessId.set(null);
    }
    const activeBranchId = businessProvider$.activeBranchId.peek();
    if (
      activeBranchId === DEFAULT_PREAUTH_MAIN_BRANCH_ID ||
      (activeBranchId &&
        currentBranches[activeBranchId]?.business_id === preauthId)
    ) {
      businessProvider$.activeBranchId.set(null);
    }

    const scopedProviders = [
      accountProvider$.byId,
      transactionProvider$.byId,
      categoryProvider$.byId,
      autoCategoryRuleProvider$.byId,
      failedParseProvider$.byId,
    ] as const;
    for (const byIdObs of scopedProviders) {
      deleteRecordsForBusiness(byIdObs, preauthId);
    }
  });

  if (__DEV__ && process.env.JEST_WORKER_ID === undefined && clearedBusiness) {
    console.log("[business-context] clearPreauthDevSeedData", {
      clearedBusiness,
      preauthId,
    });
  }

  return { clearedBusiness };
}
