import { z } from "zod";
import type {
  Tables,
  TablesInsert,
  TablesUpdate,
} from "../lib/supabase/database.types";
import { generateUuidV4, nowIsoString } from "./_id";

export type Device = Tables<"devices">;
export type DeviceInsert = TablesInsert<"devices">;
export type DeviceUpdate = TablesUpdate<"devices">;

export type DeviceAssignment = Tables<"device_assignments">;
export type DeviceAssignmentInsert = TablesInsert<"device_assignments">;
export type DeviceAssignmentUpdate = TablesUpdate<"device_assignments">;

export const DEVICE_TYPES = {
  smsSource: "sms_source",
  cashierTerminal: "cashier_terminal",
  ownerTerminal: "owner_terminal",
} as const;

export type DeviceType = (typeof DEVICE_TYPES)[keyof typeof DEVICE_TYPES];

export const DEVICE_TYPE_VALUES = [
  DEVICE_TYPES.smsSource,
  DEVICE_TYPES.cashierTerminal,
  DEVICE_TYPES.ownerTerminal,
] as const;

export const deviceTypeSchema = z.enum(DEVICE_TYPE_VALUES);

export const deviceSchema = z.object({
  id: z.string().uuid(),
  business_id: z.string().uuid(),
  branch_id: z.string().uuid().nullable(),
  device_key: z.string().min(1).nullable(),
  device_name: z.string().min(1),
  device_type: deviceTypeSchema,
  platform: z.string().min(1),
  os_version: z.string().nullable(),
  api_level: z.number().int().nullable(),
  app_version: z.string().nullable(),
  device_manufacturer: z.string().nullable(),
  device_model: z.string().nullable(),
  is_active: z.boolean(),
  last_seen_at: z.string().nullable(),
  registered_by_member_id: z.string().uuid().nullable(),
  revoked_at: z.string().nullable(),
  created_at: z.string().min(1),
});

export const deviceAssignmentSchema = z.object({
  id: z.string().uuid(),
  business_id: z.string().uuid(),
  device_id: z.string().uuid(),
  member_id: z.string().uuid(),
  assigned_by_member_id: z.string().uuid().nullable(),
  assigned_at: z.string().min(1),
  is_active: z.boolean(),
  revoked_at: z.string().nullable(),
});

export interface CreateDeviceParams {
  id?: string;
  business_id: string;
  branch_id?: string | null;
  device_key?: string | null;
  device_name: string;
  device_type?: DeviceType;
  platform?: string;
  os_version?: string | null;
  api_level?: number | null;
  app_version?: string | null;
  device_manufacturer?: string | null;
  device_model?: string | null;
  is_active?: boolean;
  last_seen_at?: string | null;
  registered_by_member_id?: string | null;
  revoked_at?: string | null;
  created_at?: string;
}

export function createDevice(params: CreateDeviceParams): Device {
  const now = nowIsoString();
  return {
    id: params.id ?? generateUuidV4(),
    business_id: params.business_id,
    branch_id: params.branch_id ?? null,
    device_key: params.device_key ?? null,
    device_name: params.device_name.trim() || "Authentic Device",
    device_type: params.device_type ?? DEVICE_TYPES.smsSource,
    platform: params.platform ?? "android",
    os_version: params.os_version ?? null,
    api_level: params.api_level ?? null,
    app_version: params.app_version ?? null,
    device_manufacturer: params.device_manufacturer ?? null,
    device_model: params.device_model ?? null,
    is_active: params.is_active ?? true,
    last_seen_at: params.last_seen_at ?? now,
    registered_by_member_id: params.registered_by_member_id ?? null,
    revoked_at: params.revoked_at ?? null,
    created_at: params.created_at ?? now,
  };
}

export interface CreateDeviceAssignmentParams {
  id?: string;
  business_id: string;
  device_id: string;
  member_id: string;
  assigned_by_member_id?: string | null;
  assigned_at?: string;
  is_active?: boolean;
  revoked_at?: string | null;
}

export function createDeviceAssignment(
  params: CreateDeviceAssignmentParams,
): DeviceAssignment {
  return {
    id: params.id ?? generateUuidV4(),
    business_id: params.business_id,
    device_id: params.device_id,
    member_id: params.member_id,
    assigned_by_member_id: params.assigned_by_member_id ?? null,
    assigned_at: params.assigned_at ?? nowIsoString(),
    is_active: params.is_active ?? true,
    revoked_at: params.revoked_at ?? null,
  };
}

/**
 * Resolves a human-readable device name from `Device.deviceName` or hardware fields.
 */
export function buildDeviceName(params: {
  deviceName?: string | null;
  manufacturer?: string | null;
  brand?: string | null;
  modelName?: string | null;
  platform?: string | null;
}): string {
  const explicit = params.deviceName?.trim();
  if (explicit) return explicit;

  const parts = [params.manufacturer, params.brand, params.modelName]
    .map((v) => v?.trim())
    .filter((v, idx, arr): v is string => Boolean(v) && arr.indexOf(v) === idx);
  if (parts.length > 0) {
    return parts.join(" ");
  }

  const platform = params.platform?.trim();
  return platform ? `Authentic (${platform})` : "Authentic Device";
}
