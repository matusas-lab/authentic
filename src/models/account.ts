import { z } from "zod";
import type {
  Tables,
  TablesInsert,
  TablesUpdate,
} from "../lib/supabase/database.types";
import { generateUuidV4, nowIsoString } from "./_id";

export type Account = Tables<"accounts">;
export type AccountInsert = TablesInsert<"accounts">;
export type AccountUpdate = TablesUpdate<"accounts">;

export const accountSchema = z.object({
  id: z.string().uuid(),
  business_id: z.string().uuid(),
  branch_id: z.string().uuid().nullable(),
  bank_id: z.number().int(),
  account_number_masked: z.string().min(1),
  account_match_key: z.string().min(1),
  account_holder_name: z.string().min(1),
  balance: z.number(),
  settled_balance: z.number().nullable(),
  pending_credit: z.number().nullable(),
  balance_updated_at: z.string().nullable(),
  currency_code: z.string().min(1),
  include_in_totals: z.boolean(),
  is_active: z.boolean(),
  is_default: z.boolean(),
  is_dormant: z.boolean(),
  sms_subscription_id: z.number().int().nullable(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
});

export interface CreateAccountParams {
  id?: string;
  business_id: string;
  branch_id?: string | null;
  bank_id: number;
  account_number_masked: string;
  account_match_key: string;
  account_holder_name: string;
  balance?: number;
  settled_balance?: number | null;
  pending_credit?: number | null;
  balance_updated_at?: string | null;
  currency_code?: string;
  include_in_totals?: boolean;
  is_active?: boolean;
  is_default?: boolean;
  is_dormant?: boolean;
  sms_subscription_id?: number | null;
  created_at?: string;
  updated_at?: string;
}

export function createAccount(params: CreateAccountParams): Account {
  const now = nowIsoString();
  return {
    id: params.id ?? generateUuidV4(),
    business_id: params.business_id,
    branch_id: params.branch_id ?? null,
    bank_id: params.bank_id,
    account_number_masked: params.account_number_masked,
    account_match_key: params.account_match_key,
    account_holder_name: params.account_holder_name,
    balance: params.balance ?? 0,
    settled_balance: params.settled_balance ?? null,
    pending_credit: params.pending_credit ?? null,
    balance_updated_at: params.balance_updated_at ?? null,
    currency_code: params.currency_code ?? "ETB",
    include_in_totals: params.include_in_totals ?? true,
    is_active: params.is_active ?? true,
    is_default: params.is_default ?? false,
    is_dormant: params.is_dormant ?? false,
    sms_subscription_id: params.sms_subscription_id ?? null,
    created_at: params.created_at ?? now,
    updated_at: params.updated_at ?? now,
  };
}

export function copyAccountWith(
  account: Account,
  patch: Partial<Account>,
): Account {
  return {
    ...account,
    ...patch,
    updated_at: patch.updated_at ?? nowIsoString(),
  };
}
