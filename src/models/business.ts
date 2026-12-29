import { z } from "zod";
import type {
  Tables,
  TablesInsert,
  TablesUpdate,
} from "../lib/supabase/database.types";
import { generateUuidV4, nowIsoString } from "./_id";

export type Business = Tables<"businesses">;
export type BusinessInsert = TablesInsert<"businesses">;
export type BusinessUpdate = TablesUpdate<"businesses">;

export const BUSINESS_STATUSES = ["active", "suspended"] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];

export const BUSINESS_SUSPENSION_REASONS = [
  "subscription_expired",
  "payment_failed",
  "admin_suspended",
] as const;
export type BusinessSuspensionReason =
  (typeof BUSINESS_SUSPENSION_REASONS)[number];

export const DEFAULT_PREAUTH_BUSINESS_ID =
  "00000000-0000-4000-8000-000000000001";

export const businessStatusSchema = z.enum(BUSINESS_STATUSES);
export const businessSuspensionReasonSchema = z.enum(
  BUSINESS_SUSPENSION_REASONS,
);

export const businessSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  code: z.string().min(1),
  normalized_code: z.string().nullable(),
  business_type: z.string().nullable(),
  business_types: z.array(z.string()).optional(),
  city: z.string().nullable().optional(),
  staff_size: z.string().nullable().optional(),
  currency_code: z.string().min(1),
  timezone: z.string().min(1),
  status: businessStatusSchema,
  suspension_reason: businessSuspensionReasonSchema.nullable(),
  suspended_at: z.iso.datetime({ offset: true }).nullable(),
  tracking_started_at: z.string().min(1),
  created_by: z.string().nullable(),
  archived_at: z.string().nullable(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
}).refine((b) => b.status === "suspended" || b.suspension_reason === null, {
  message: "Active businesses cannot have a suspension_reason",
  path: ["suspension_reason"],
});

export interface CreateBusinessParams {
  id?: string;
  name: string;
  code?: string;
  normalized_code?: string | null;
  business_type?: string | null;
  business_types?: string[];
  city?: string | null;
  staff_size?: string | null;
  currency_code?: string;
  timezone?: string;
  status?: BusinessStatus;
  suspension_reason?: BusinessSuspensionReason | null;
  suspended_at?: string | null;
  tracking_started_at?: string;
  created_by?: string | null;
  archived_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export function createBusiness(params: CreateBusinessParams): Business {
  const now = nowIsoString();
  const code = params.code?.trim() || "MAIN";
  return {
    id: params.id ?? generateUuidV4(),
    name: params.name.trim(),
    code,
    normalized_code: params.normalized_code ?? code.toLowerCase(),
    business_type: params.business_type ?? null,
    business_types: params.business_types ?? [],
    city: params.city ?? null,
    staff_size: params.staff_size ?? null,
    currency_code: params.currency_code ?? "ETB",
    timezone: params.timezone ?? "Africa/Addis_Ababa",
    status: params.status ?? "active",
    suspension_reason: params.suspension_reason ?? null,
    suspended_at: params.suspended_at ?? null,
    tracking_started_at: params.tracking_started_at ?? now,
    created_by: params.created_by ?? null,
    archived_at: params.archived_at ?? null,
    created_at: params.created_at ?? now,
    updated_at: params.updated_at ?? now,
  };
}

export function isBusinessSuspended(
  business: Pick<Business, "status"> | null | undefined,
): boolean {
  return business?.status === "suspended";
}

const SUSPENSION_REASON_LABELS: Record<BusinessSuspensionReason, string> = {
  subscription_expired: "Subscription expired",
  payment_failed: "Payment failed",
  admin_suspended: "Suspended by administrator",
};

export function getBusinessSuspensionReasonLabel(
  reason: string | null | undefined,
): string {
  if (
    reason &&
    Object.prototype.hasOwnProperty.call(SUSPENSION_REASON_LABELS, reason)
  ) {
    return SUSPENSION_REASON_LABELS[reason as BusinessSuspensionReason];
  }
  return "Account suspended";
}

export function createDefaultPreauthBusiness(): Business {
  return createBusiness({
    id: DEFAULT_PREAUTH_BUSINESS_ID,
    name: "My Shop",
    code: "MY_SHOP",
    normalized_code: "my_shop",
    currency_code: "ETB",
    timezone: "Africa/Addis_Ababa",
    status: "active",
  });
}
