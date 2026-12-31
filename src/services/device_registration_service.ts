import * as ExpoDevice from "expo-device";
import * as Network from "expo-network";
import { supabase } from "../lib/supabase/client";
import { nowIsoString } from "../models/_id";
import { isRestrictedStaffRole } from "../models/business_member";
import {
  buildDeviceName,
  type Device,
  type DeviceAssignmentInsert,
  type DeviceInsert,
  DEVICE_TYPES,
  type DeviceType,
  type DeviceUpdate,
} from "../models/device";
import { businessProvider$ } from "../providers/business_provider";
import {
  getActiveDeviceId,
  getOrCreateDeviceKey,
  getPendingDeviceHeartbeat,
  getPendingDeviceRegistration,
  type SecureStorePort,
  setActiveDeviceId,
  setPendingDeviceHeartbeat,
  setPendingDeviceRegistration,
} from "../repositories/device_repository";
import { isRealAuthenticatedBusinessId } from "../repositories/supabase_remote_plugin";
import {
  getDeviceContextSummary,
  recordDiagnostic,
} from "../utils/device_diagnostics";
import { isNetworkOnline } from "./network_service";

export const DEFAULT_HEARTBEAT_MIN_INTERVAL_MS = 60_000;

export interface DeviceRegistrationPort {
  getCurrentUserId: () => Promise<string | null>;
  getActiveMemberId: (
    businessId: string,
    userId: string,
  ) => Promise<string | null>;
  findDeviceByKey: (
    businessId: string,
    deviceKey: string,
  ) => Promise<{ id: string } | null>;
  insertDevice: (payload: DeviceInsert) => Promise<Device>;
  updateDevice: (deviceId: string, patch: DeviceUpdate) => Promise<Device>;
  findActiveAssignment: (
    businessId: string,
    deviceId: string,
    memberId: string,
  ) => Promise<{ id: string } | null>;
  insertAssignment: (payload: DeviceAssignmentInsert) => Promise<void>;
  updateHeartbeat: (deviceId: string, lastSeenAt: string) => Promise<void>;
}

export interface RegisterDeviceOptions {
  businessId?: string | null;
  branchId?: string | null;
  deviceType?: DeviceType;
  /**
   * Post-MVP extension hook for `device_bank_accounts` linking.
   */
  accountIds?: readonly string[];
  /**
   * M5 extension hook for `cashier_terminal` registration via `SECURITY DEFINER` RPC.
   */
  cashierRegistrar?: (params: {
    businessId: string;
    branchId: string | null;
    deviceKey: string;
    payload: DeviceInsert;
    accountIds?: readonly string[];
  }) => Promise<{ deviceId: string }>;
  /**
   * M5 extension hook for `cashier` / `viewer` heartbeat via `SECURITY DEFINER` RPC.
   */
  cashierHeartbeat?: (params: {
    businessId: string;
    deviceId: string;
    lastSeenAt: string;
  }) => Promise<void>;
  /**
   * Post-MVP extension hook for persisting `device_bank_accounts` links.
   */
  onLinkAccounts?: (params: {
    businessId: string;
    deviceId: string;
    accountIds: readonly string[];
  }) => Promise<void>;
  client?: DeviceRegistrationPort;
  secureStore?: SecureStorePort;
  isOnline?: () => Promise<boolean>;
  now?: () => string;
}

export type RegisterDeviceResult =
  | {
      status: "registered";
      deviceId: string;
      deviceKey: string;
    }
  | {
      status: "queued_offline";
      deviceKey: string;
    }
  | {
      status: "skipped";
      reason: "preauth_or_no_business" | "unauthenticated" | "revoked";
    };

export type HeartbeatResult =
  | {
      status: "ok";
      deviceId: string;
      lastSeenAt: string;
    }
  | {
      status: "queued_offline";
      deviceId: string | null;
    }
  | {
      status: "skipped";
      reason: "preauth_or_no_business" | "throttled" | "no_active_device";
    };

let lastSuccessfulHeartbeatMs = 0;

/**
 * Creates the default `cashierRegistrar` backed by Supabase's
 * `register_cashier_device` `SECURITY DEFINER` RPC.
 */
export function createSupabaseCashierRegistrar(): NonNullable<
  RegisterDeviceOptions["cashierRegistrar"]
> {
  return async ({ businessId, branchId, deviceKey, payload }) => {
    const { data, error } = await supabase.rpc("register_cashier_device", {
      p_business_id: businessId,
      p_branch_id: branchId ?? undefined,
      p_device_key: deviceKey,
      p_device_name: payload.device_name,
      p_platform: payload.platform,
      p_os_version: payload.os_version ?? undefined,
      p_api_level: payload.api_level ?? undefined,
      p_app_version: payload.app_version ?? undefined,
      p_device_manufacturer: payload.device_manufacturer ?? undefined,
      p_device_model: payload.device_model ?? undefined,
    });
    if (error) {
      throw new Error(error.message);
    }
    const result = data as { device_id?: string } | null;
    if (!result?.device_id) {
      throw new Error("register_cashier_device did not return device_id");
    }
    return { deviceId: result.device_id };
  };
}

export async function sendCashierDeviceHeartbeat(params: {
  businessId: string;
  deviceId: string;
  lastSeenAt: string;
}): Promise<void> {
  const { error } = await supabase.rpc("update_cashier_device_heartbeat", {
    p_business_id: params.businessId,
    p_device_id: params.deviceId,
    p_last_seen_at: params.lastSeenAt,
  });
  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Creates the default `cashierHeartbeat` backed by Supabase's
 * `update_cashier_device_heartbeat` `SECURITY DEFINER` RPC.
 */
export function createSupabaseCashierHeartbeat(): NonNullable<
  RegisterDeviceOptions["cashierHeartbeat"]
> {
  return sendCashierDeviceHeartbeat;
}

function getDefaultDeviceRegistrationPort(): DeviceRegistrationPort {
  return {
    getCurrentUserId: async () => {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) return null;
      return data.user.id;
    },
    getActiveMemberId: async (businessId: string, userId: string) => {
      const { data, error } = await supabase
        .from("business_members")
        .select("id")
        .eq("business_id", businessId)
        .eq("user_id", userId)
        .eq("status", "active")
        .maybeSingle();
      if (error) {
        throw new Error(error.message);
      }
      return data?.id ?? null;
    },
    findDeviceByKey: async (businessId: string, deviceKey: string) => {
      const { data, error } = await supabase
        .from("devices")
        .select("id")
        .eq("business_id", businessId)
        .eq("device_key", deviceKey)
        .maybeSingle();
      if (error) {
        throw new Error(error.message);
      }
      return data ? { id: data.id } : null;
    },
    insertDevice: async (payload: DeviceInsert) => {
      const { data, error } = await supabase
        .from("devices")
        .insert(payload)
        .select("*")
        .single();
      if (error || !data) {
        throw new Error(error?.message ?? "Failed to insert device");
      }
      return data as Device;
    },
    updateDevice: async (deviceId: string, patch: DeviceUpdate) => {
      const { data, error } = await supabase
        .from("devices")
        .update(patch)
        .eq("id", deviceId)
        .select("*")
        .single();
      if (error || !data) {
        throw new Error(error?.message ?? "Failed to update device");
      }
      return data as Device;
    },
    findActiveAssignment: async (
      businessId: string,
      deviceId: string,
      memberId: string,
    ) => {
      const { data, error } = await supabase
        .from("device_assignments")
        .select("id")
        .eq("business_id", businessId)
        .eq("device_id", deviceId)
        .eq("member_id", memberId)
        .eq("is_active", true)
        .maybeSingle();
      if (error) {
        throw new Error(error.message);
      }
      return data ? { id: data.id } : null;
    },
    insertAssignment: async (payload: DeviceAssignmentInsert) => {
      const { error } = await supabase
        .from("device_assignments")
        .insert(payload);
      if (error) {
        throw new Error(error.message);
      }
    },
    updateHeartbeat: async (deviceId: string, lastSeenAt: string) => {
      const { error } = await supabase
        .from("devices")
        .update({ last_seen_at: lastSeenAt, is_active: true })
        .eq("id", deviceId);
      if (error) {
        throw new Error(error.message);
      }
    },
  };
}

async function defaultIsOnline(): Promise<boolean> {
  if (process.env.JEST_WORKER_ID !== undefined) {
    return true;
  }
  try {
    const state = await Network.getNetworkStateAsync();
    return isNetworkOnline(state);
  } catch {
    return false;
  }
}

/**
 * Builds a `devices` insert/update payload from `getDeviceContextSummary()`
 * and `ExpoDevice.deviceName`.
 */
export function buildDeviceRegistrationPayload(params: {
  businessId: string;
  branchId: string | null;
  deviceKey: string;
  deviceType?: DeviceType;
  registeredByMemberId?: string | null;
  now?: string;
}): DeviceInsert {
  const summary = getDeviceContextSummary();
  const timestamp = params.now ?? nowIsoString();
  let expoDeviceName: string | null = null;
  try {
    expoDeviceName = ExpoDevice.deviceName ?? null;
  } catch {
    expoDeviceName = null;
  }

  return {
    business_id: params.businessId,
    branch_id: params.branchId,
    device_key: params.deviceKey,
    device_name: buildDeviceName({
      deviceName: expoDeviceName,
      manufacturer: summary.manufacturer,
      brand: summary.brand,
      modelName: summary.modelName,
      platform: summary.platform,
    }),
    device_type: params.deviceType ?? DEVICE_TYPES.smsSource,
    platform: summary.platform,
    os_version: summary.osVersion,
    api_level: summary.apiLevel,
    app_version: summary.appVersion,
    device_manufacturer: summary.manufacturer,
    device_model: summary.modelName,
    is_active: true,
    last_seen_at: timestamp,
    registered_by_member_id: params.registeredByMemberId ?? null,
    revoked_at: null,
  };
}

/**
 * Non-fatally registers (or updates) the current physical device in Supabase
 * (`public.devices` + `public.device_assignments`), queuing to MMKV when offline.
 */
export async function registerCurrentDevice(
  options: RegisterDeviceOptions = {},
): Promise<RegisterDeviceResult> {
  const businessId =
    options.businessId ?? businessProvider$.activeBusinessId.peek();
  if (!isRealAuthenticatedBusinessId(businessId)) {
    return { status: "skipped", reason: "preauth_or_no_business" };
  }

  const branchId =
    options.branchId !== undefined
      ? options.branchId
      : businessProvider$.activeBranchId.peek();
  const deviceType = options.deviceType ?? DEVICE_TYPES.smsSource;
  const now = options.now ?? nowIsoString;
  const timestamp = now();
  const deviceKey = await getOrCreateDeviceKey({
    secureStore: options.secureStore,
  });

  const queueOffline = (): RegisterDeviceResult => {
    setPendingDeviceRegistration({
      business_id: businessId,
      branch_id: branchId ?? null,
      device_type: deviceType,
      ...(options.accountIds ? { account_ids: [...options.accountIds] } : {}),
      queued_at: timestamp,
    });
    return { status: "queued_offline", deviceKey };
  };

  const checkOnline = options.isOnline ?? defaultIsOnline;
  if (!(await checkOnline())) {
    return queueOffline();
  }

  const client = options.client ?? getDefaultDeviceRegistrationPort();

  try {
    const payload = buildDeviceRegistrationPayload({
      businessId,
      branchId: branchId ?? null,
      deviceKey,
      deviceType,
      now: timestamp,
    });

    const cashierRegistrar =
      options.cashierRegistrar ??
      (isRestrictedStaffRole(businessProvider$.activeMember.peek()?.role) &&
      !options.client
        ? createSupabaseCashierRegistrar()
        : undefined);

    if (cashierRegistrar) {
      const { deviceId } = await cashierRegistrar({
        businessId,
        branchId: branchId ?? null,
        deviceKey,
        payload,
        accountIds: options.accountIds,
      });
      setActiveDeviceId(deviceId, businessId);
      setPendingDeviceRegistration(null);
      setPendingDeviceHeartbeat(null);
      lastSuccessfulHeartbeatMs = Date.now();
      return { status: "registered", deviceId, deviceKey };
    }

    const userId = await client.getCurrentUserId();
    if (!userId) {
      return { status: "skipped", reason: "unauthenticated" };
    }

    const memberId = await client.getActiveMemberId(businessId, userId);
    const existing = await client.findDeviceByKey(businessId, deviceKey);

    let device: Device;
    if (existing) {
      const patch: DeviceUpdate = {
        branch_id: payload.branch_id,
        device_name: payload.device_name,
        device_type: payload.device_type,
        platform: payload.platform,
        os_version: payload.os_version,
        api_level: payload.api_level,
        app_version: payload.app_version,
        device_manufacturer: payload.device_manufacturer,
        device_model: payload.device_model,
        is_active: true,
        last_seen_at: timestamp,
        revoked_at: null,
      };
      device = await client.updateDevice(existing.id, patch);
    } else {
      device = await client.insertDevice({
        ...payload,
        registered_by_member_id: memberId,
      });
    }

    if (memberId) {
      const existingAssignment = await client.findActiveAssignment(
        businessId,
        device.id,
        memberId,
      );
      if (!existingAssignment) {
        await client.insertAssignment({
          business_id: businessId,
          device_id: device.id,
          member_id: memberId,
          assigned_by_member_id: memberId,
          assigned_at: timestamp,
          is_active: true,
        });
      }
    }

    if (options.accountIds?.length && options.onLinkAccounts) {
      await options.onLinkAccounts({
        businessId,
        deviceId: device.id,
        accountIds: options.accountIds,
      });
    }

    setActiveDeviceId(device.id, businessId);
    setPendingDeviceRegistration(null);
    setPendingDeviceHeartbeat(null);
    lastSuccessfulHeartbeatMs = Date.now();

    return {
      status: "registered",
      deviceId: device.id,
      deviceKey,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    recordDiagnostic({
      category: "sync",
      severity: "warn",
      code: "DEVICE_REGISTRATION_FAILED",
      error: err,
      context: { businessId, deviceType },
    });
    if (/revoked/i.test(message)) {
      setPendingDeviceRegistration(null);
      return { status: "skipped", reason: "revoked" };
    }
    return queueOffline();
  }
}

/**
 * Updates `last_seen_at` for the active device, or registers the device if not
 * yet registered. Queues offline heartbeats in MMKV for automatic retry.
 */
export async function sendDeviceHeartbeat(
  options: RegisterDeviceOptions & {
    force?: boolean;
    minIntervalMs?: number;
  } = {},
): Promise<HeartbeatResult> {
  const businessId =
    options.businessId ?? businessProvider$.activeBusinessId.peek();
  if (!isRealAuthenticatedBusinessId(businessId)) {
    return { status: "skipped", reason: "preauth_or_no_business" };
  }

  const nowMs = Date.now();
  const minIntervalMs =
    options.minIntervalMs ?? DEFAULT_HEARTBEAT_MIN_INTERVAL_MS;
  if (
    !options.force &&
    lastSuccessfulHeartbeatMs > 0 &&
    nowMs - lastSuccessfulHeartbeatMs < minIntervalMs
  ) {
    return { status: "skipped", reason: "throttled" };
  }

  const deviceId = getActiveDeviceId(businessId);
  if (!deviceId) {
    const regResult = await registerCurrentDevice(options);
    if (regResult.status === "registered") {
      return {
        status: "ok",
        deviceId: regResult.deviceId,
        lastSeenAt: (options.now ?? nowIsoString)(),
      };
    }
    if (regResult.status === "queued_offline") {
      return { status: "queued_offline", deviceId: null };
    }
    return { status: "skipped", reason: "no_active_device" };
  }

  const timestamp = (options.now ?? nowIsoString)();
  const checkOnline = options.isOnline ?? defaultIsOnline;
  if (!(await checkOnline())) {
    setPendingDeviceHeartbeat({
      business_id: businessId,
      device_id: deviceId,
      last_seen_at: timestamp,
    });
    return { status: "queued_offline", deviceId };
  }

  const client = options.client ?? getDefaultDeviceRegistrationPort();
  const activeMember = businessProvider$.activeMember.peek();
  const isCashierOrViewer = isRestrictedStaffRole(activeMember?.role);
  try {
    if (options.cashierHeartbeat) {
      await options.cashierHeartbeat({
        businessId,
        deviceId,
        lastSeenAt: timestamp,
      });
    } else if (isCashierOrViewer && !options.client) {
      await sendCashierDeviceHeartbeat({
        businessId,
        deviceId,
        lastSeenAt: timestamp,
      });
    } else {
      await client.updateHeartbeat(deviceId, timestamp);
    }
    setPendingDeviceHeartbeat(null);
    lastSuccessfulHeartbeatMs = Date.now();
    return {
      status: "ok",
      deviceId,
      lastSeenAt: timestamp,
    };
  } catch (err) {
    recordDiagnostic({
      category: "sync",
      severity: "warn",
      code: "DEVICE_HEARTBEAT_FAILED",
      error: err,
      context: { businessId, deviceId },
    });
    setPendingDeviceHeartbeat({
      business_id: businessId,
      device_id: deviceId,
      last_seen_at: timestamp,
    });
    return { status: "queued_offline", deviceId };
  }
}

/**
 * Flushes any queued offline device registration or heartbeat, or sends a
 * throttled heartbeat on foreground resume / network reconnect.
 */
export async function flushPendingDeviceRegistrationAndHeartbeat(
  options: RegisterDeviceOptions & { forceHeartbeat?: boolean } = {},
): Promise<void> {
  const businessId =
    options.businessId ?? businessProvider$.activeBusinessId.peek();
  if (!isRealAuthenticatedBusinessId(businessId)) {
    return;
  }

  const pendingReg = getPendingDeviceRegistration();
  if (pendingReg && pendingReg.business_id === businessId) {
    await registerCurrentDevice({
      ...options,
      businessId: pendingReg.business_id,
      branchId: pendingReg.branch_id,
      deviceType: pendingReg.device_type,
      accountIds: pendingReg.account_ids,
    });
    return;
  }

  const pendingHeartbeat = getPendingDeviceHeartbeat();
  if (pendingHeartbeat && pendingHeartbeat.business_id === businessId) {
    await sendDeviceHeartbeat({
      ...options,
      businessId: pendingHeartbeat.business_id,
      force: true,
    });
    return;
  }

  await sendDeviceHeartbeat({
    ...options,
    businessId,
    force: options.forceHeartbeat ?? false,
  });
}

export function resetDeviceRegistrationServiceForTests(): void {
  lastSuccessfulHeartbeatMs = 0;
}
