import { computed, observable } from "@legendapp/state";
import type { Account } from "../models/account";
import { persistSyncedObservable } from "../repositories/supabase_remote_plugin";
import {
  businessProvider$,
  matchesActiveBusinessBranchScope,
} from "./business_provider";

export const ACCOUNT_STORAGE_KEY = "authentic_accounts";

export interface AccountProviderState {
  byId: Record<string, Account>;
}

export const accountProvider$ = observable<AccountProviderState>({
  byId: {},
});

persistSyncedObservable<"accounts", AccountProviderState>(accountProvider$, {
  local: ACCOUNT_STORAGE_KEY,
  table: "accounts",
  onConflict: "business_id,bank_id,account_match_key",
  syncPriority: 0,
});

export const accountList$ = computed<Account[]>(() => {
  const activeBusinessId = businessProvider$.activeBusinessId.get();
  if (!activeBusinessId) return [];
  const activeBranchId = businessProvider$.activeBranchId.get();
  return Object.values(accountProvider$.byId.get())
    .filter((acc) =>
      matchesActiveBusinessBranchScope(acc, activeBusinessId, activeBranchId),
    )
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
});

/**
 * All active accounts across every branch of the active Business (used by
 * Owner unassigned-transaction review so cross-branch accounts are selectable).
 */
export const businessAccountList$ = computed<Account[]>(() => {
  const activeBusinessId = businessProvider$.activeBusinessId.get();
  if (!activeBusinessId) return [];
  return Object.values(accountProvider$.byId.get())
    .filter(
      (acc) => acc.business_id === activeBusinessId && acc.is_active,
    )
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
});
