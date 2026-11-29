import { computed, observable } from "@legendapp/state";
import { persistObservable } from "@legendapp/state/persist";
import type { Branch } from "../models/branch";
import type { Business } from "../models/business";
import { ObservablePersistMMKVv4 } from "../repositories/mmkv_persistence";

export interface BusinessProviderState {
  businesses: Record<string, Business>;
  branches: Record<string, Branch>;
  activeBusinessId: string | null;
  activeBranchId: string | null;
}

export const businessProvider$ = observable<BusinessProviderState>({
  businesses: {},
  branches: {},
  activeBusinessId: null,
  activeBranchId: null,
});

persistObservable(businessProvider$, {
  local: "authentic_business_context",
  pluginLocal: ObservablePersistMMKVv4,
});

export const activeBusinessId$ = computed(
  () => businessProvider$.activeBusinessId.get(),
);

export const activeBranchId$ = computed(
  () => businessProvider$.activeBranchId.get(),
);

export const activeBusiness$ = computed<Business | null>(() => {
  const id = businessProvider$.activeBusinessId.get();
  if (!id) return null;
  return businessProvider$.businesses.get()[id] ?? null;
});

export const activeBranch$ = computed<Branch | null>(() => {
  const id = businessProvider$.activeBranchId.get();
  if (!id) return null;
  return businessProvider$.branches.get()[id] ?? null;
});
