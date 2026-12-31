import { batch, observable } from "@legendapp/state";
import * as Network from "expo-network";
import { supabase } from "../lib/supabase/client";
import type { Tables } from "../lib/supabase/database.types";
import type { Account } from "../models/account";
import type { Branch } from "../models/branch";
import type { Business } from "../models/business";
import {
  type ActiveBusinessMemberProfile,
  isRestrictedStaffRole,
} from "../models/business_member";
import { DEVICE_TYPES } from "../models/device";
import { accountProvider$ } from "../providers/account_provider";
import { businessProvider$ } from "../providers/business_provider";
import { unassignedTransactions$ } from "../providers/transaction_provider";
import {
  activateBusinessContext,
  clearBusinessContext,
  setActiveBusinessContext,
} from "../repositories/business_repository";
import { clearDeviceSessionState } from "../repositories/device_repository";
import { ensureDefaultCategories } from "../repositories/category_repository";
import {
  countPendingRemoteChanges,
  flushPendingRemoteSync,
  isRealAuthenticatedBusinessId,
  pruneForeignBusinessEntries,
  pullAllSyncedObservables,
} from "../repositories/supabase_remote_plugin";
import {
  type AuthClientPort,
  fetchBusinessMembershipForUser,
  onAuthStateChange,
  signOut,
} from "./auth_service";
import { recordDiagnostic } from "../utils/device_diagnostics";
import {
  createSupabaseCashierRegistrar,
  registerCurrentDevice,
  type RegisterDeviceOptions,
} from "./device_registration_service";
import { isNetworkOnline } from "./network_service";
import {
  clearLastSmsCatchupAt,
  recordSmsRecoverySinceOnSignOut,
} from "./sms_service";

export type BranchMembership = Pick<
  Tables<"branch_memberships">,
  "id" | "business_id" | "branch_id" | "member_id" | "is_active"
>;

export const SUSPENDED_STAFF_MESSAGE =
  "Your staff account has been suspended. Contact your business owner or administrator.";

export interface BusinessContextBridgeState {
  status:
    | "idle"
    | "restoring"
    | "restored"
    | "restored_offline"
    | "needs_onboarding"
    | "offline_no_cache"
    | "suspended"
    | "signed_out";
  needsOnboarding: boolean;
  lastError: string | null;
}

export const businessContextBridgeState$ =
  observable<BusinessContextBridgeState>({
    status: "idle",
    needsOnboarding: false,
    lastError: null,
  });

export interface BusinessContextBridgePort {
  getUser: () => Promise<{
    data: { user: { id: string } | null };
    error: { message: string } | null;
  }>;
  getSession?: () => Promise<{
    data: { session: { user: { id: string } } | null };
    error: { message: string } | null;
  }>;
  fetchBusinesses: () => Promise<{
    data: Business[] | null;
    error: { message: string } | null;
  }>;
  fetchBranches: (businessId: string) => Promise<{
    data: Branch[] | null;
    error: { message: string } | null;
  }>;
  fetchBranchMemberships: (
    businessId: string,
    userId: string,
  ) => Promise<{
    data: BranchMembership[] | null;
    error: { message: string } | null;
  }>;
  fetchAccounts?: (businessId: string) => Promise<{
    data: Account[] | null;
    error: { message: string } | null;
  }>;
  fetchBusinessMembership?: (
    userId: string,
    businessId?: string,
  ) => Promise<{
    data: ActiveBusinessMemberProfile | null;
    error: { message: string } | null;
  }>;
}

export type RestoreBusinessContextResult =
  | {
      status: "restored";
      businessId: string;
      branchId: string | null;
      source: "remote" | "offline_cache";
    }
  | {
      status: "needs_onboarding";
      userId: string;
    }
  | {
      status: "suspended";
      message: string;
    }
  | {
      status: "unauthenticated";
    }
  | {
      status: "offline_no_cache";
      message: string;
    };

function getDefaultBridgePort(): BusinessContextBridgePort {
  return {
    getUser: () => supabase.auth.getUser(),
    getSession: () => supabase.auth.getSession(),
    fetchBusinesses: async () => {
      const { data, error } = await supabase
        .from("businesses")
        .select("*")
        .order("created_at", { ascending: true });
      return {
        data: (data as Business[] | null) ?? null,
        error: error ? { message: error.message } : null,
      };
    },
    fetchBranches: async (businessId: string) => {
      const { data, error } = await supabase
        .from("branches")
        .select("*")
        .eq("business_id", businessId)
        .eq("is_active", true)
        .order("is_main", { ascending: false });
      return {
        data: (data as Branch[] | null) ?? null,
        error: error ? { message: error.message } : null,
      };
    },
    fetchBranchMemberships: async (businessId: string, userId: string) => {
      const { data: member, error: memberError } = await supabase
        .from("business_members")
        .select("id")
        .eq("business_id", businessId)
        .eq("user_id", userId)
        .eq("status", "active")
        .maybeSingle();

      if (memberError) {
        return { data: null, error: { message: memberError.message } };
      }
      if (!member) {
        return { data: [], error: null };
      }

      const { data, error } = await supabase
        .from("branch_memberships")
        .select("id, business_id, branch_id, member_id, is_active")
        .eq("business_id", businessId)
        .eq("member_id", member.id)
        .eq("is_active", true);
      return {
        data: (data as BranchMembership[] | null) ?? null,
        error: error ? { message: error.message } : null,
      };
    },
    fetchAccounts: async (businessId: string) => {
      const { data, error } = await supabase
        .from("accounts")
        .select("*")
        .eq("business_id", businessId)
        .order("created_at", { ascending: true });
      return {
        data: (data as Account[] | null) ?? null,
        error: error ? { message: error.message } : null,
      };
    },
    fetchBusinessMembership: async (userId: string, businessId?: string) => {
      const { member, errorMessage } = await fetchBusinessMembershipForUser(
        userId,
        businessId,
      );
      return {
        data: member,
        error: errorMessage ? { message: errorMessage } : null,
      };
    },
  };
}

function setBridgeStatus(
  status: BusinessContextBridgeState["status"],
  options?: { needsOnboarding?: boolean; lastError?: string | null },
): void {
  businessContextBridgeState$.set({
    status,
    needsOnboarding: options?.needsOnboarding ?? false,
    lastError: options?.lastError ?? null,
  });
}

function logBridge(event: string, details?: Record<string, unknown>): void {
  if (!__DEV__ || process.env.JEST_WORKER_ID !== undefined) return;
  console.log(`[business-context] ${event}`, details ?? {});
}

function pickMainOrFirstBranchId(branches: Branch[]): string | null {
  return branches.find((b) => b.is_main)?.id ?? branches[0]?.id ?? null;
}

function resolveOfflineFallback(reason: string): RestoreBusinessContextResult {
  const cachedBusinessId = businessProvider$.activeBusinessId.peek();
  const cachedBusinesses = businessProvider$.businesses.peek();

  if (
    isRealAuthenticatedBusinessId(cachedBusinessId) &&
    cachedBusinesses[cachedBusinessId]
  ) {
    const cachedBranchId = businessProvider$.activeBranchId.peek();
    const cachedBranches = Object.values(
      businessProvider$.branches.peek(),
    ).filter((b) => b.business_id === cachedBusinessId);
    const resolvedBranchId =
      cachedBranchId && cachedBranches.some((b) => b.id === cachedBranchId)
        ? cachedBranchId
        : pickMainOrFirstBranchId(cachedBranches);

    if (cachedBranchId !== resolvedBranchId) {
      businessProvider$.activeBranchId.set(resolvedBranchId);
    }

    setBridgeStatus("restored_offline");

    logBridge("restored_offline", {
      businessId: cachedBusinessId,
      branchId: resolvedBranchId,
      reason,
    });

    return {
      status: "restored",
      businessId: cachedBusinessId,
      branchId: resolvedBranchId,
      source: "offline_cache",
    };
  }

  setBridgeStatus("offline_no_cache", { lastError: reason });

  logBridge("offline_no_cache", { reason });

  return {
    status: "offline_no_cache",
    message: reason,
  };
}

function resolveActiveBranchId(params: {
  branches: Branch[];
  memberships: BranchMembership[];
  currentBranchId: string | null;
}): string | null {
  const { branches, memberships, currentBranchId } = params;
  const branchIds = new Set(branches.map((b) => b.id));

  const assignedBranchId = memberships.find(
    (m) => m.is_active && branchIds.has(m.branch_id),
  )?.branch_id;
  if (assignedBranchId) return assignedBranchId;

  if (currentBranchId && branchIds.has(currentBranchId)) {
    return currentBranchId;
  }

  return pickMainOrFirstBranchId(branches);
}

function resetBridgeToSignedOut(options?: {
  status?: BusinessContextBridgeState["status"];
  lastError?: string | null;
}): void {
  clearBusinessContext();
  clearDeviceSessionState();
  setBridgeStatus(options?.status ?? "signed_out", {
    lastError: options?.lastError ?? null,
  });
  logBridge(options?.status ?? "signed_out");
}

async function resolveAuthenticatedUserId(
  client: BusinessContextBridgePort,
): Promise<string | null> {
  try {
    const userRes = await client.getUser();
    if (userRes.data.user?.id) {
      return userRes.data.user.id;
    }
  } catch {
    // Fall through to cached local session for offline launches.
  }

  if (!client.getSession) return null;
  try {
    const sessionRes = await client.getSession();
    return sessionRes.data.session?.user?.id ?? null;
  } catch {
    return null;
  }
}

export {
  clearBusinessContext as clearLocalBusinessContext,
};
export { isRealAuthenticatedBusinessId };

export async function hydrateBusinessAccounts(
  businessId: string,
  client: Pick<BusinessContextBridgePort, "fetchAccounts"> = getDefaultBridgePort(),
): Promise<{ ok: boolean; source: "remote" | "offline_cache" | "skipped" }> {
  if (!isRealAuthenticatedBusinessId(businessId) || !client.fetchAccounts) {
    return { ok: false, source: "skipped" };
  }
  try {
    const res = await client.fetchAccounts(businessId);
    if (res.error || !res.data) {
      return { ok: false, source: "offline_cache" };
    }
    const remoteById: Record<string, Account> = {};
    for (const acc of res.data) {
      remoteById[acc.id] = acc;
    }
    batch(() => {
      pruneForeignBusinessEntries(
        accountProvider$.byId as unknown as Record<string, { delete?: () => void }>,
        accountProvider$.byId.peek(),
        businessId,
      );
      for (const [id, acc] of Object.entries(remoteById)) {
        accountProvider$.byId[id].set(acc);
      }
    });
    return { ok: true, source: "remote" };
  } catch {
    return { ok: false, source: "offline_cache" };
  }
}

export type RefreshBusinessStatusResult =
  | { ok: true }
  | { ok: false; skipped: true }
  | { ok: false; skipped: false; error: string };

/**
 * Refreshes the authenticated owner's businesses from Supabase so remote
 * status changes (`active` <-> `suspended`) propagate into MMKV and reactive
 * entitlement selectors on foreground or reconnect, preserving cached state
 * when offline or unauthenticated.
 */
export async function refreshActiveBusinessStatus(options?: {
  client?: Pick<BusinessContextBridgePort, "fetchBusinesses">;
}): Promise<RefreshBusinessStatusResult> {
  const activeBusinessId = businessProvider$.activeBusinessId.peek();
  if (!isRealAuthenticatedBusinessId(activeBusinessId)) {
    return { ok: false, skipped: true };
  }

  const client = options?.client ?? getDefaultBridgePort();
  try {
    const res = await client.fetchBusinesses();
    if (res.error || !res.data) {
      const error = res.error?.message ?? "Unable to fetch businesses.";
      recordDiagnostic({
        category: "sync",
        severity: "warn",
        code: "BUSINESS_STATUS_REFRESH_FAILED",
        message: error,
      });
      return { ok: false, skipped: false, error };
    }

    batch(() => {
      for (const biz of res.data!) {
        businessProvider$.businesses[biz.id].set(biz);
      }
    });

    return { ok: true };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    recordDiagnostic({
      category: "sync",
      severity: "warn",
      code: "BUSINESS_STATUS_REFRESH_FAILED",
      error: err,
    });
    return { ok: false, skipped: false, error };
  }
}

/**
 * Sets the active business/branch context after authentication or onboarding
 * and triggers remote sync when a real authenticated business ID is active.
 */
export async function setActiveBusinessContextFromAuth(
  businessId: string,
  branchId: string | null,
  options?: {
    flushSync?: () => Promise<unknown>;
  },
): Promise<void> {
  setActiveBusinessContext(businessId, branchId);

  if (!isRealAuthenticatedBusinessId(businessId)) {
    return;
  }

  ensureDefaultCategories(businessId);
  setBridgeStatus("restored");

  logBridge("set_active_from_auth", { businessId, branchId });

  await pullAllSyncedObservables();

  const flush = options?.flushSync ?? flushPendingRemoteSync;
  await flush();
}

let inFlightRestore: Promise<RestoreBusinessContextResult> | null = null;

/**
 * Restores the authenticated owner's active business and branch from Supabase
 * (or falls back to MMKV-persisted `businessProvider$` state when offline).
 */
async function rejectSuspendedMember(
  signOutFn?: () => Promise<{ ok: boolean; errorMessage: string | null }>,
): Promise<RestoreBusinessContextResult> {
  const performSignOut = signOutFn ?? (() => signOut());
  await performSignOut().catch(() => {});
  resetBridgeToSignedOut({
    status: "suspended",
    lastError: SUSPENDED_STAFF_MESSAGE,
  });
  return {
    status: "suspended",
    message: SUSPENDED_STAFF_MESSAGE,
  };
}

export async function restoreActiveBusinessContext(options?: {
  client?: BusinessContextBridgePort;
  flushSync?: () => Promise<unknown>;
  signOutFn?: () => Promise<{ ok: boolean; errorMessage: string | null }>;
  cashierRegistrar?: RegisterDeviceOptions["cashierRegistrar"];
}): Promise<RestoreBusinessContextResult> {
  if (inFlightRestore && !options?.client) {
    return inFlightRestore;
  }

  const run = async (): Promise<RestoreBusinessContextResult> => {
    const client = options?.client ?? getDefaultBridgePort();
    businessContextBridgeState$.status.set("restoring");

    const userId = await resolveAuthenticatedUserId(client);
    if (!userId) {
      setBridgeStatus("signed_out");
      logBridge("restore_unauthenticated");
      return { status: "unauthenticated" };
    }

    try {
      let resolvedMember: ActiveBusinessMemberProfile | null = null;
      if (client.fetchBusinessMembership) {
        const memberRes = await client.fetchBusinessMembership(userId);
        if (!memberRes.error && memberRes.data) {
          if (memberRes.data.status === "suspended") {
            return rejectSuspendedMember(options?.signOutFn);
          }
          resolvedMember = memberRes.data;
        }
      }

      const businessesRes = await client.fetchBusinesses();
      if (businessesRes.error || !businessesRes.data) {
        return resolveOfflineFallback(
          businessesRes.error?.message ?? "Unable to fetch businesses.",
        );
      }

      const businesses = businessesRes.data;
      if (businesses.length === 0) {
        businessContextBridgeState$.set({
          status: "needs_onboarding",
          needsOnboarding: true,
          lastError: null,
        });
        logBridge("needs_onboarding", { userId });
        return { status: "needs_onboarding", userId };
      }

      const currentBusinessId = businessProvider$.activeBusinessId.peek();
      const activeBusiness =
        (isRealAuthenticatedBusinessId(currentBusinessId)
          ? businesses.find((b) => b.id === currentBusinessId)
          : undefined) ?? businesses[0];

      const [branchesRes, membershipsRes] = await Promise.all([
        client.fetchBranches(activeBusiness.id),
        client.fetchBranchMemberships(activeBusiness.id, userId),
      ]);

      if (branchesRes.error || !branchesRes.data) {
        return resolveOfflineFallback(
          branchesRes.error?.message ?? "Unable to fetch branches.",
        );
      }
      if (membershipsRes.error || !membershipsRes.data) {
        return resolveOfflineFallback(
          membershipsRes.error?.message ??
            "Unable to fetch branch memberships.",
        );
      }

      const branches = branchesRes.data;
      const memberships = membershipsRes.data;
      const activeBranchId = resolveActiveBranchId({
        branches,
        memberships,
        currentBranchId: businessProvider$.activeBranchId.peek(),
      });

      if (
        client.fetchBusinessMembership &&
        (!resolvedMember || resolvedMember.business_id !== activeBusiness.id)
      ) {
        const scopedMemberRes = await client.fetchBusinessMembership(
          userId,
          activeBusiness.id,
        );
        if (!scopedMemberRes.error && scopedMemberRes.data) {
          if (scopedMemberRes.data.status === "suspended") {
            return rejectSuspendedMember(options?.signOutFn);
          }
          resolvedMember = scopedMemberRes.data;
        }
      }

      const businessMap: Record<string, Business> = {};
      for (const biz of businesses) {
        businessMap[biz.id] = biz;
      }
      const branchMap: Record<string, Branch> = {};
      for (const br of branches) {
        branchMap[br.id] = br;
      }

      batch(() => {
        businessProvider$.businesses.set(businessMap);
        businessProvider$.branches.set(branchMap);
        if (resolvedMember) {
          businessProvider$.activeMember.set(resolvedMember);
        }
        // Note: setting activeBusinessId allows HomeDashboard to mount before
        // hydrateBusinessAccounts() resolves; catch-up effects must gate on accounts.
        activateBusinessContext({
          businessId: activeBusiness.id,
          branchId: activeBranchId,
        });
      });

      await hydrateBusinessAccounts(activeBusiness.id, client);

      await setActiveBusinessContextFromAuth(
        activeBusiness.id,
        activeBranchId,
        {
          flushSync: options?.flushSync,
        },
      );

      const isRestrictedStaff = isRestrictedStaffRole(resolvedMember?.role);
      const deviceType = isRestrictedStaff
        ? resolvedMember?.is_sms_source
          ? DEVICE_TYPES.smsSource
          : DEVICE_TYPES.cashierTerminal
        : DEVICE_TYPES.smsSource;

      void registerCurrentDevice({
        businessId: activeBusiness.id,
        branchId: activeBranchId,
        deviceType,
        cashierRegistrar: isRestrictedStaff
          ? (options?.cashierRegistrar ?? createSupabaseCashierRegistrar())
          : undefined,
      }).catch(() => {});

      logBridge("restored_remote", {
        userId,
        businessCount: businesses.length,
        businessId: activeBusiness.id,
        businessName: activeBusiness.name,
        branchId: activeBranchId,
      });

      return {
        status: "restored",
        businessId: activeBusiness.id,
        branchId: activeBranchId,
        source: "remote",
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return resolveOfflineFallback(message);
    }
  };

  if (options?.client) {
    return run();
  }

  inFlightRestore = run().finally(() => {
    inFlightRestore = null;
  });
  return inFlightRestore;
}

/**
 * Flushes any queued offline mutations before sign-out and reports whether
 * unsynced changes still remain (e.g. when offline).
 */
export async function prepareSignOut(): Promise<{
  hasUnsyncedChanges: boolean;
  pendingCount: number;
}> {
  const activeBusinessId = businessProvider$.activeBusinessId.peek();
  const pendingOpts = {
    businessId: activeBusinessId,
    excludeTables: ["authentic_categories"],
  } as const;
  const initialPending = countPendingRemoteChanges(pendingOpts);
  const unassignedCount = unassignedTransactions$.peek().length;
  if (initialPending === 0 && unassignedCount === 0) {
    return { hasUnsyncedChanges: false, pendingCount: 0 };
  }

  let canAttemptFlush = initialPending > 0;
  if (canAttemptFlush && process.env.JEST_WORKER_ID === undefined) {
    try {
      const state = await Network.getNetworkStateAsync();
      canAttemptFlush = isNetworkOnline(state);
    } catch {
      canAttemptFlush = false;
    }
  }

  if (canAttemptFlush) {
    await flushPendingRemoteSync();
  }

  const remaining =
    countPendingRemoteChanges(pendingOpts) +
    unassignedTransactions$.peek().length;
  recordDiagnostic({
    category: "security",
    severity: "info",
    code: "SIGN_OUT_PREPARE",
    message: `initialPending=${initialPending} unassigned=${unassignedCount} canAttemptFlush=${canAttemptFlush} remaining=${remaining}`,
  });
  return {
    hasUnsyncedChanges: remaining > 0,
    pendingCount: remaining,
  };
}

/**
 * Clears active business context and signs out of Supabase Auth.
 */
export async function clearBusinessContextOnSignOut(options?: {
  signOutFn?: () => Promise<{ ok: boolean; errorMessage: string | null }>;
}): Promise<{ ok: boolean; errorMessage: string | null }> {
  const activeBusinessId = businessProvider$.activeBusinessId.peek();
  const performSignOut = options?.signOutFn ?? (() => signOut());
  const outcome = await performSignOut();

  recordSmsRecoverySinceOnSignOut(activeBusinessId);
  clearLastSmsCatchupAt(activeBusinessId);
  resetBridgeToSignedOut();

  return outcome;
}

/**
 * Subscribes to Supabase auth state changes (`SIGNED_IN`, `SIGNED_OUT`)
 * to keep `businessProvider$` synchronized with the authenticated session.
 */
export function startAuthBusinessContextBridge(options?: {
  auth?: AuthClientPort;
  client?: BusinessContextBridgePort;
  flushSync?: () => Promise<unknown>;
  onAuthChange?: (
    event: "SIGNED_IN" | "SIGNED_OUT" | "TOKEN_REFRESHED" | "USER_DELETED",
  ) => void;
}): { unsubscribe: () => void } {
  return onAuthStateChange(
    {
      onSignedIn: () => {
        void restoreActiveBusinessContext({
          client: options?.client,
          flushSync: options?.flushSync,
        });
        options?.onAuthChange?.("SIGNED_IN");
      },
      onTokenRefreshed: () => {
        options?.onAuthChange?.("TOKEN_REFRESHED");
      },
      onSignedOut: () => {
        if (businessContextBridgeState$.status.peek() !== "suspended") {
          resetBridgeToSignedOut();
        }
        options?.onAuthChange?.("SIGNED_OUT");
      },
      onUserDeleted: () => {
        resetBridgeToSignedOut();
        options?.onAuthChange?.("USER_DELETED");
      },
    },
    options?.auth ? { auth: options.auth } : undefined,
  );
}
