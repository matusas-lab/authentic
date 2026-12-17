import { batch } from "@legendapp/state";
import {
  type Branch,
  createDefaultPreauthMainBranch,
} from "../models/branch";
import {
  type Business,
  createDefaultPreauthBusiness,
} from "../models/business";
import { businessProvider$ } from "../providers/business_provider";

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

  return { business, branch };
}

export function resetBusinessContextToDefault(): {
  business: Business;
  branch: Branch;
} {
  batch(() => {
    businessProvider$.businesses.set({});
    businessProvider$.branches.set({});
    businessProvider$.activeBusinessId.set(null);
    businessProvider$.activeBranchId.set(null);
  });
  return initializeDefaultBusinessContext();
}
