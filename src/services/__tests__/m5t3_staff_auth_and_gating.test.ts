import { supabase } from "@/lib/supabase/client";
import { createBranch } from "@/models/branch";
import { createBusiness } from "@/models/business";
import type { ActiveBusinessMemberProfile } from "@/models/business_member";
import { DEVICE_TYPES, createDevice } from "@/models/device";
import {
  activeMember$,
  activeMemberRole$,
  businessProvider$,
  canIngestSms$,
  isSmsIngestionAllowedForMember,
  mustChangePassword$,
  transactionVisibilityWindow$,
} from "@/providers/business_provider";
import { clearBusinessContext } from "@/repositories/business_repository";
import {
  type AuthClientPort,
  signInWithStaffCredentials,
  updateStaffPassword,
} from "@/services/auth_service";
import {
  type BusinessContextBridgePort,
  SUSPENDED_STAFF_MESSAGE,
  businessContextBridgeState$,
  restoreActiveBusinessContext,
} from "@/services/business_context_bridge";
import {
  createSupabaseCashierRegistrar,
  flushPendingDeviceRegistrationAndHeartbeat,
  registerCurrentDevice,
  resetDeviceRegistrationServiceForTests,
} from "@/services/device_registration_service";
import { onBackgroundMessage, startSmsIngestion } from "@/services/sms_service";
import type { Session } from "@supabase/supabase-js";

const BUSINESS_ID = "b1000000-0000-4000-8000-000000000001";
const BRANCH_ID = "b2000000-0000-4000-8000-000000000001";
const USER_ID = "u1000000-0000-4000-8000-000000000001";

function createFakeAuthPort(overrides?: Partial<AuthClientPort>): AuthClientPort {
  return {
    signInWithOAuth: jest.fn(),
    setSession: jest.fn(),
    signOut: jest.fn(async () => ({ error: null })),
    getSession: jest.fn(async () => ({
      data: { session: null },
      error: null,
    })),
    onAuthStateChange: jest.fn(() => ({
      data: { subscription: { unsubscribe: jest.fn() } },
    })),
    ...overrides,
  };
}

function createBridgeClient(
  member: ActiveBusinessMemberProfile | null,
): BusinessContextBridgePort {
  const business = createBusiness({
    id: BUSINESS_ID,
    name: "Merkato Shop",
    code: "MERKATO",
    normalized_code: "merkato",
  });
  const branch = createBranch({
    id: BRANCH_ID,
    business_id: BUSINESS_ID,
    name: "Main Branch",
    is_main: true,
  });

  return {
    getUser: async () => ({
      data: { user: { id: USER_ID } },
      error: null,
    }),
    fetchBusinessMembership: async () => ({
      data: member,
      error: null,
    }),
    fetchBusinesses: async () => ({
      data: member?.status === "suspended" ? [] : [business],
      error: null,
    }),
    fetchBranches: async () => ({
      data: [branch],
      error: null,
    }),
    fetchBranchMemberships: async () => ({
      data: [
        {
          id: "bm-1",
          business_id: BUSINESS_ID,
          branch_id: BRANCH_ID,
          member_id: member?.id ?? "m-1",
          is_active: true,
        },
      ],
      error: null,
    }),
    fetchAccounts: async () => ({
      data: [],
      error: null,
    }),
  };
}

describe("M5T3 Staff Auth, Bridge Hydration, Cashier RPC & SMS Gating", () => {
  beforeEach(() => {
    clearBusinessContext();
    resetDeviceRegistrationServiceForTests();
    businessContextBridgeState$.set({
      status: "idle",
      needsOnboarding: false,
      lastError: null,
    });
  });

  it("signs in staff with lowercased trimmed email and maps invalid credentials", async () => {
    const signInWithPassword = jest
      .fn()
      .mockResolvedValueOnce({
        data: { session: { access_token: "staff-tok" } as Session },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { session: null },
        error: { message: "Invalid login credentials" },
      });

    const auth = createFakeAuthPort({ signInWithPassword });

    const ok = await signInWithStaffCredentials(
      { staffEmail: "  Abel@MerkatoShop.com ", password: "Password123!" },
      { auth },
    );
    expect(ok.status).toBe("signed_in");
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: "abel@merkatoshop.com",
      password: "Password123!",
    });

    const bad = await signInWithStaffCredentials(
      { staffEmail: "abel@merkatoshop.com", password: "wrong" },
      { auth },
    );
    expect(bad).toEqual({
      status: "error",
      message:
        "Invalid staff email or password. Please check your credentials and try again.",
    });
  });

  it("rotates staff password and clears mustChangePassword$ in businessProvider$", async () => {
    businessProvider$.activeMember.set({
      id: "m-1",
      business_id: BUSINESS_ID,
      role: "cashier",
      display_name: "Abel",
      status: "active",
      transaction_visibility_window: "1_week",
      is_sms_source: false,
      must_change_password: true,
    });
    expect(mustChangePassword$.get()).toBe(true);

    const updateUser = jest.fn(async () => ({
      data: { user: { id: USER_ID } },
      error: null,
    }));
    const clearMustChangeRpc = jest.fn(async () => ({ error: null }));

    const result = await updateStaffPassword(
      { newPassword: "NewPassword123!" },
      {
        auth: createFakeAuthPort({ updateUser }),
        clearMustChangeRpc,
      },
    );

    expect(result).toEqual({ ok: true, errorMessage: null });
    expect(updateUser).toHaveBeenCalledWith({ password: "NewPassword123!" });
    expect(clearMustChangeRpc).toHaveBeenCalledTimes(1);
    expect(mustChangePassword$.get()).toBe(false);
  });

  it("hydrates member role, visibility window, is_sms_source, and must_change_password on restore", async () => {
    const member: ActiveBusinessMemberProfile = {
      id: "m-cashier-1",
      business_id: BUSINESS_ID,
      role: "cashier",
      display_name: "Abel Cashier",
      status: "active",
      transaction_visibility_window: "1_month",
      is_sms_source: true,
      must_change_password: true,
    };

    const cashierRegistrar = jest.fn(async () => ({
      deviceId: "dev-sms-source-1",
    }));

    const res = await restoreActiveBusinessContext({
      client: createBridgeClient(member),
      flushSync: async () => {},
      cashierRegistrar,
    });

    expect(res).toEqual({
      status: "restored",
      businessId: BUSINESS_ID,
      branchId: BRANCH_ID,
      source: "remote",
    });

    expect(activeMember$.get()).toEqual(member);
    expect(activeMemberRole$.get()).toBe("cashier");
    expect(transactionVisibilityWindow$.get()).toBe("1_month");
    expect(mustChangePassword$.get()).toBe(true);
    expect(canIngestSms$.get()).toBe(true);

    await new Promise((r) => setTimeout(r, 10));
    expect(cashierRegistrar).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: BUSINESS_ID,
        branchId: BRANCH_ID,
        payload: expect.objectContaining({
          device_type: "sms_source",
        }),
      }),
    );
  });

  it("registers non-SMS-source cashier device as cashier_terminal via cashierRegistrar", async () => {
    const member: ActiveBusinessMemberProfile = {
      id: "m-cashier-2",
      business_id: BUSINESS_ID,
      role: "cashier",
      display_name: "Terminal Cashier",
      status: "active",
      transaction_visibility_window: "1_day",
      is_sms_source: false,
      must_change_password: false,
    };

    const cashierRegistrar = jest.fn(async () => ({
      deviceId: "dev-terminal-1",
    }));

    await restoreActiveBusinessContext({
      client: createBridgeClient(member),
      flushSync: async () => {},
      cashierRegistrar,
    });

    await new Promise((r) => setTimeout(r, 10));
    expect(cashierRegistrar).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: BUSINESS_ID,
        payload: expect.objectContaining({
          device_type: "cashier_terminal",
        }),
      }),
    );
  });

  it("blocks and signs out suspended staff members with a clear message", async () => {
    const suspendedMember: ActiveBusinessMemberProfile = {
      id: "m-suspended-1",
      business_id: BUSINESS_ID,
      role: "cashier",
      display_name: "Suspended Cashier",
      status: "suspended",
      transaction_visibility_window: "1_day",
      is_sms_source: false,
      must_change_password: false,
    };
    const signOutFn = jest.fn(async () => ({ ok: true, errorMessage: null }));

    const res = await restoreActiveBusinessContext({
      client: createBridgeClient(suspendedMember),
      signOutFn,
    });

    expect(res).toEqual({
      status: "suspended",
      message: SUSPENDED_STAFF_MESSAGE,
    });
    expect(signOutFn).toHaveBeenCalledTimes(1);
    expect(businessProvider$.activeBusinessId.peek()).toBeNull();
    expect(businessProvider$.activeMember.peek()).toBeNull();
    expect(businessContextBridgeState$.get()).toEqual({
      status: "suspended",
      needsOnboarding: false,
      lastError: SUSPENDED_STAFF_MESSAGE,
    });
  });

  it("gates SMS permission prompts and ingestion for non-SMS-source cashiers", async () => {
    expect(
      isSmsIngestionAllowedForMember({ role: "cashier", is_sms_source: false }),
    ).toBe(false);
    expect(
      isSmsIngestionAllowedForMember({ role: "cashier", is_sms_source: true }),
    ).toBe(true);
    expect(
      isSmsIngestionAllowedForMember({ role: "owner", is_sms_source: false }),
    ).toBe(true);

    businessProvider$.activeBusinessId.set(BUSINESS_ID);
    businessProvider$.activeMember.set({
      id: "m-cashier-no-sms",
      business_id: BUSINESS_ID,
      role: "cashier",
      display_name: "Terminal Cashier",
      status: "active",
      transaction_visibility_window: "1_day",
      is_sms_source: false,
      must_change_password: false,
    });

    const checkPermission = jest.fn(async () => ({ granted: true }));
    const requestPermission = jest.fn(async () => ({ granted: true }));

    const startRes = await startSmsIngestion({
      ports: {
        smsListener: {
          checkPermission,
          requestPermission,
          addListener: jest.fn(() => ({ remove: jest.fn() })),
        },
      },
    });

    expect(startRes.granted).toBe(false);
    expect(checkPermission).not.toHaveBeenCalled();
    expect(requestPermission).not.toHaveBeenCalled();

    const bgRes = await onBackgroundMessage({
      originatingAddress: "CBE",
      body: "Dear Customer, your account has been credited with ETB 500.00",
      timestamp: Date.now(),
    });
    expect(bgRes).toBeNull();
  });

  it("calls register_cashier_device RPC via createSupabaseCashierRegistrar and on offline flush", async () => {
    const rpcSpy = jest.spyOn(supabase, "rpc").mockResolvedValue({
      data: { device_id: "rpc-device-1", device_type: "cashier_terminal" },
      error: null,
      count: null,
      status: 200,
      statusText: "OK",
    } as never);

    try {
      const registrar = createSupabaseCashierRegistrar();
      const sampleDevice = createDevice({
        business_id: BUSINESS_ID,
        branch_id: BRANCH_ID,
        device_key: "key-123",
        device_name: "Cashier Phone",
        device_type: DEVICE_TYPES.cashierTerminal,
      });

      const res = await registrar({
        businessId: BUSINESS_ID,
        branchId: BRANCH_ID,
        deviceKey: "key-123",
        payload: sampleDevice,
      });

      expect(res).toEqual({ deviceId: "rpc-device-1" });
      expect(rpcSpy).toHaveBeenCalledWith(
        "register_cashier_device",
        expect.objectContaining({
          p_business_id: BUSINESS_ID,
          p_branch_id: BRANCH_ID,
          p_device_key: "key-123",
        }),
      );

      // Simulate offline-queued cashier registration, then flush online without explicit cashierRegistrar
      businessProvider$.activeBusinessId.set(BUSINESS_ID);
      businessProvider$.activeBranchId.set(BRANCH_ID);
      businessProvider$.activeMember.set({
        id: "m-cashier-flush",
        business_id: BUSINESS_ID,
        role: "cashier",
        display_name: "Flush Cashier",
        status: "active",
        transaction_visibility_window: "1_day",
        is_sms_source: false,
        must_change_password: false,
      });

      const queued = await registerCurrentDevice({
        businessId: BUSINESS_ID,
        branchId: BRANCH_ID,
        deviceType: DEVICE_TYPES.cashierTerminal,
        isOnline: async () => false,
      });
      expect(queued.status).toBe("queued_offline");

      rpcSpy.mockClear();
      await flushPendingDeviceRegistrationAndHeartbeat({
        isOnline: async () => true,
      });

      expect(rpcSpy).toHaveBeenCalledWith(
        "register_cashier_device",
        expect.objectContaining({
          p_business_id: BUSINESS_ID,
          p_branch_id: BRANCH_ID,
        }),
      );
    } finally {
      rpcSpy.mockRestore();
    }
  });
});
