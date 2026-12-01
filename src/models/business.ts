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

export const BUSINESS_STATUSES = ["active", "archived"] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];

export const DEFAULT_PREAUTH_BUSINESS_ID =
  "00000000-0000-4000-8000-000000000001";

export const businessStatusSchema = z.enum(BUSINESS_STATUSES);

export const businessSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  code: z.string().min(1),
  normalized_code: z.string().nullable(),
  business_type: z.string().nullable(),
  currency_code: z.string().min(1),
  timezone: z.string().min(1),
  status: z.string().min(1),
  tracking_started_at: z.string().min(1),
  created_by: z.string().nullable(),
  archived_at: z.string().nullable(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
});

export interface CreateBusinessParams {
  id?: string;
  name: string;
  code?: string;
  normalized_code?: string | null;
  business_type?: string | null;
  currency_code?: string;
  timezone?: string;
  status?: BusinessStatus | string;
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
    currency_code: params.currency_code ?? "ETB",
    timezone: params.timezone ?? "Africa/Addis_Ababa",
    status: params.status ?? "active",
    tracking_started_at: params.tracking_started_at ?? now,
    created_by: params.created_by ?? null,
    archived_at: params.archived_at ?? null,
    created_at: params.created_at ?? now,
    updated_at: params.updated_at ?? now,
  };
}

export function createDefaultPreauthBusiness(): Business {
  return createBusiness({
    id: DEFAULT_PREAUTH_BUSINESS_ID,
    name: "Personal",
    code: "PERSONAL",
    normalized_code: "personal",
    currency_code: "ETB",
    timezone: "Africa/Addis_Ababa",
    status: "active",
  });
}
