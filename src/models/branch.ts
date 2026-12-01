import { z } from "zod";
import type {
  Tables,
  TablesInsert,
  TablesUpdate,
} from "../lib/supabase/database.types";
import { generateUuidV4, nowIsoString } from "./_id";

export type Branch = Tables<"branches">;
export type BranchInsert = TablesInsert<"branches">;
export type BranchUpdate = TablesUpdate<"branches">;

export const DEFAULT_PREAUTH_MAIN_BRANCH_ID =
  "00000000-0000-4000-8000-000000000002";

export const branchSchema = z.object({
  id: z.string().uuid(),
  business_id: z.string().uuid(),
  name: z.string().min(1),
  code: z.string().nullable(),
  address: z.string().nullable(),
  is_main: z.boolean(),
  is_active: z.boolean(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
});

export interface CreateBranchParams {
  id?: string;
  business_id: string;
  name: string;
  code?: string | null;
  address?: string | null;
  is_main?: boolean;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

export function createBranch(params: CreateBranchParams): Branch {
  const now = nowIsoString();
  return {
    id: params.id ?? generateUuidV4(),
    business_id: params.business_id,
    name: params.name.trim(),
    code: params.code ?? null,
    address: params.address ?? null,
    is_main: params.is_main ?? false,
    is_active: params.is_active ?? true,
    created_at: params.created_at ?? now,
    updated_at: params.updated_at ?? now,
  };
}

export function createDefaultPreauthMainBranch(businessId: string): Branch {
  return createBranch({
    id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
    business_id: businessId,
    name: "Main Branch",
    code: "MAIN",
    is_main: true,
    is_active: true,
  });
}
