import { computed, observable } from "@legendapp/state";
import { persistObservable } from "@legendapp/state/persist";
import type { Branch } from "../models/branch";
import {
  type Business,
  DEFAULT_PREAUTH_BUSINESS_ID,
  isBusinessSuspended,
} from "../models/business";
import {
  type ActiveBusinessMemberProfile,
  type BusinessMemberRole,
  type TransactionVisibilityWindow,
  isRestrictedStaffRole,
} from "../models/business_member";
import { ObservablePersistMMKVv4 } from "../repositories/mmkv_persistence";

export type AppThemeMode = "system" | "light" | "dark";
export type AppCalendarMode = "gc" | "ec";

export interface BusinessProviderState {
  businesses: Record<string, Business>;
  branches: Record<string, Branch>;
  activeBusinessId: string | null;
  activeBranchId: string | null;
  activeMember?: ActiveBusinessMemberProfile | null;
  themeMode?: AppThemeMode;
  calendarMode?: AppCalendarMode;
}

export const businessProvider$ = observable<BusinessProviderState>({
  businesses: {},
  branches: {},
  activeBusinessId: null,
  activeBranchId: null,
  activeMember: null,
  themeMode: "dark",
  calendarMode: "gc",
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

export const activeMember$ = computed<ActiveBusinessMemberProfile | null>(
  () => businessProvider$.activeMember.get() ?? null,
);

export const activeMemberRole$ = computed<BusinessMemberRole | null>(
  () => activeMember$.get()?.role ?? null,
);

export const mustChangePassword$ = computed<boolean>(
  () => activeMember$.get()?.must_change_password === true,
);

export const isSmsSource$ = computed<boolean>(
  () => activeMember$.get()?.is_sms_source === true,
);

export const transactionVisibilityWindow$ =
  computed<TransactionVisibilityWindow>(
    () => activeMember$.get()?.transaction_visibility_window ?? "1_day",
  );

/**
 * Returns `true` when the active member is allowed to prompt for SMS
 * permissions and ingest Bank SMS. Cashiers/viewers without `is_sms_source`
 * skip SMS permissions and ingestion completely.
 */
export function isSmsIngestionAllowedForMember(
  member:
    | Pick<ActiveBusinessMemberProfile, "role" | "is_sms_source">
    | null
    | undefined,
): boolean {
  if (!member) return true;
  if (isRestrictedStaffRole(member.role)) {
    return member.is_sms_source === true;
  }
  return true;
}

export const canIngestSms$ = computed<boolean>(() =>
  isSmsIngestionAllowedForMember(activeMember$.get()),
);

/**
 * Reactive entitlement selector: `true` when the active business is suspended.
 */
export const isBusinessSuspended$ = computed<boolean>(() =>
  isBusinessSuspended(activeBusiness$.get()),
);

/**
 * Reactive entitlement selector: `true` when an authenticated (non-preauth)
 * active business exists and is not suspended. Local offline ledger and SMS
 * ingestion remain available regardless of this selector.
 */
export const canUsePaidFeatures$ = computed<boolean>(() => {
  const business = activeBusiness$.get();
  if (!business || business.id === DEFAULT_PREAUTH_BUSINESS_ID) {
    return false;
  }
  return !isBusinessSuspended(business);
});

/**
 * Matches records belonging to `activeBusinessId` and either `activeBranchId`
 * (when a branch is selected) or business-wide (`branch_id == null`).
 */
export function matchesActiveBusinessBranchScope(
  row: { business_id: string; branch_id: string | null },
  activeBusinessId: string,
  activeBranchId: string | null,
): boolean {
  return (
    row.business_id === activeBusinessId &&
    (activeBranchId == null ||
      row.branch_id === activeBranchId ||
      row.branch_id == null)
  );
}

export const activeBranch$ = computed<Branch | null>(() => {
  const id = businessProvider$.activeBranchId.get();
  if (!id) return null;
  return businessProvider$.branches.get()[id] ?? null;
});

/**
 * Active branches belonging to the currently selected Business, sorted with
 * Main Branch first and alphabetically thereafter.
 */
export const activeBusinessBranches$ = computed<Branch[]>(() => {
  const businessId = businessProvider$.activeBusinessId.get();
  if (!businessId) return [];
  const allBranches = Object.values(businessProvider$.branches.get());
  return allBranches
    .filter((branch) => branch.business_id === businessId && branch.is_active)
    .sort((a, b) => {
      if (a.is_main !== b.is_main) {
        return a.is_main ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
});

/**
 * Resolves the default selected Branch IDs for creating a Staff member:
 * - Single-branch Business -> auto-selects that branch
 * - Multi-branch Business -> auto-selects Main Branch (or active/first branch)
 */
export function getDefaultStaffBranchIds(
  branches: readonly Branch[],
  activeBranchId?: string | null,
): string[] {
  if (branches.length === 0) {
    return [];
  }
  if (branches.length === 1) {
    return [branches[0].id];
  }
  const mainBranch = branches.find((branch) => branch.is_main);
  if (mainBranch) {
    return [mainBranch.id];
  }
  if (activeBranchId && branches.some((branch) => branch.id === activeBranchId)) {
    return [activeBranchId];
  }
  return [branches[0].id];
}

export const themeMode$ = computed<AppThemeMode>(
  () => businessProvider$.themeMode.get() ?? "dark",
);

export const calendarMode$ = computed<AppCalendarMode>(
  () => businessProvider$.calendarMode.get() ?? "gc",
);

export function resolveTamaguiThemeName(
  mode: AppThemeMode,
  systemColorScheme: "light" | "dark" | "unspecified" | null | undefined,
): "light" | "dark" {
  if (mode === "light") return "light";
  if (mode === "dark") return "dark";
  return systemColorScheme === "light" ? "light" : "dark";
}

export function getThemeModeLabel(mode: AppThemeMode): string {
  switch (mode) {
    case "system":
      return "System";
    case "light":
      return "Light";
    case "dark":
      return "Dark";
  }
}

export function getCalendarModeLabel(mode: AppCalendarMode): string {
  return mode === "ec" ? "EC" : "GC";
}

export function setThemeMode(mode: AppThemeMode): void {
  businessProvider$.themeMode.set(mode);
}

export function cycleThemeMode(): AppThemeMode {
  const current = businessProvider$.themeMode.peek() ?? "dark";
  const next: AppThemeMode =
    current === "system" ? "light" : current === "light" ? "dark" : "system";
  businessProvider$.themeMode.set(next);
  return next;
}

export function setCalendarMode(mode: AppCalendarMode): void {
  businessProvider$.calendarMode.set(mode);
}
