import { z } from "zod";
import type {
  Tables,
  TablesInsert,
  TablesUpdate,
} from "../lib/supabase/database.types";
import { generateUuidV4, nowIsoString } from "./_id";

export type AutoCategoryRule = Tables<"auto_category_rules">;
export type AutoCategoryRuleInsert = TablesInsert<"auto_category_rules">;
export type AutoCategoryRuleUpdate = TablesUpdate<"auto_category_rules">;

export const AUTO_CATEGORY_FLOWS = ["income", "expense"] as const;
export type AutoCategoryFlow = (typeof AUTO_CATEGORY_FLOWS)[number];

export const autoCategoryFlowSchema = z.enum(AUTO_CATEGORY_FLOWS);

export const autoCategoryRuleSchema = z.object({
  id: z.string().uuid(),
  business_id: z.string().uuid(),
  category_id: z.string().uuid(),
  counterparty: z.string().min(1),
  normalized_counterparty: z.string().min(1),
  flow: autoCategoryFlowSchema,
  is_primary: z.boolean(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
});

export function normalizeCounterparty(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function normalizeAutoCategoryFlow(
  flow: string | null | undefined,
): AutoCategoryFlow {
  const normalized = (flow ?? "").trim().toLowerCase();
  return normalized === "income" || normalized === "credit"
    ? "income"
    : "expense";
}

export function flowForTransactionType(
  type: string | null | undefined,
): AutoCategoryFlow {
  return (type ?? "").trim().toUpperCase() === "CREDIT" ? "income" : "expense";
}

export function cleanCounterpartyDisplay(
  value: string | null | undefined,
): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return trimmed.replace(/\s+/g, " ");
}

/**
 * Resolves the canonical counterparty display name and cashflow direction for a
 * transaction (`CREDIT` prefers `creditor`, `DEBIT` prefers `receiver`).
 */
export function resolveTransactionCounterparty(params: {
  type: string | null | undefined;
  receiver: string | null | undefined;
  creditor: string | null | undefined;
}): { counterparty: string | null; flow: AutoCategoryFlow } {
  const flow = flowForTransactionType(params.type);
  const receiver = cleanCounterpartyDisplay(params.receiver);
  const creditor = cleanCounterpartyDisplay(params.creditor);
  const counterparty =
    flow === "income" ? (creditor ?? receiver) : (receiver ?? creditor);
  return { counterparty, flow };
}

export interface CreateAutoCategoryRuleParams {
  id?: string;
  business_id: string;
  category_id: string;
  counterparty: string;
  normalized_counterparty?: string;
  flow: AutoCategoryFlow | string;
  is_primary?: boolean;
  created_at?: string;
  updated_at?: string;
}

export function createAutoCategoryRule(
  params: CreateAutoCategoryRuleParams,
): AutoCategoryRule {
  const now = nowIsoString();
  const counterparty = params.counterparty.trim();
  return {
    id: params.id ?? generateUuidV4(),
    business_id: params.business_id,
    category_id: params.category_id,
    counterparty,
    normalized_counterparty:
      params.normalized_counterparty ?? normalizeCounterparty(counterparty),
    flow: normalizeAutoCategoryFlow(params.flow),
    is_primary: params.is_primary ?? true,
    created_at: params.created_at ?? now,
    updated_at: params.updated_at ?? now,
  };
}
