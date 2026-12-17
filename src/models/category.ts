import { z } from "zod";
import type {
  Tables,
  TablesInsert,
  TablesUpdate,
} from "../lib/supabase/database.types";
import { generateUuidV4, nowIsoString } from "./_id";

export type Category = Tables<"categories">;
export type CategoryInsert = TablesInsert<"categories">;
export type CategoryUpdate = TablesUpdate<"categories">;

export const CATEGORY_FLOWS = ["income", "expense"] as const;
export type CategoryFlow = (typeof CATEGORY_FLOWS)[number];

export const categoryFlowSchema = z.enum(CATEGORY_FLOWS);

export const categorySchema = z.object({
  id: z.string().uuid(),
  business_id: z.string().uuid(),
  name: z.string().min(1),
  flow: categoryFlowSchema,
  essential: z.boolean(),
  uncategorized: z.boolean(),
  recurring: z.boolean(),
  is_builtin: z.boolean(),
  is_active: z.boolean(),
  is_cogs: z.boolean(),
  is_tax_deductible: z.boolean(),
  builtin_key: z.string().nullable(),
  code: z.string().nullable(),
  color_key: z.string().nullable(),
  icon_key: z.string().nullable(),
  description: z.string().nullable(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
});

export interface CreateCategoryParams {
  id?: string;
  business_id: string;
  name: string;
  flow: CategoryFlow;
  essential?: boolean;
  uncategorized?: boolean;
  recurring?: boolean;
  is_builtin?: boolean;
  is_active?: boolean;
  is_cogs?: boolean;
  is_tax_deductible?: boolean;
  builtin_key?: string | null;
  code?: string | null;
  color_key?: string | null;
  icon_key?: string | null;
  description?: string | null;
  created_at?: string;
  updated_at?: string;
}

export function createCategory(params: CreateCategoryParams): Category {
  const now = nowIsoString();
  return {
    id: params.id ?? generateUuidV4(),
    business_id: params.business_id,
    name: params.name.trim(),
    flow: params.flow,
    essential: params.essential ?? false,
    uncategorized: params.uncategorized ?? false,
    recurring: params.recurring ?? false,
    is_builtin: params.is_builtin ?? false,
    is_active: params.is_active ?? true,
    is_cogs: params.is_cogs ?? false,
    is_tax_deductible: params.is_tax_deductible ?? false,
    builtin_key: params.builtin_key ?? null,
    code: params.code ?? null,
    color_key: params.color_key ?? null,
    icon_key: params.icon_key ?? null,
    description: params.description ?? null,
    created_at: params.created_at ?? now,
    updated_at: params.updated_at ?? now,
  };
}

export interface BuiltinCategorySeed {
  readonly id: string;
  readonly builtin_key: string;
  readonly name: string;
  readonly flow: CategoryFlow;
  readonly essential: boolean;
  readonly is_cogs?: boolean;
  readonly recurring?: boolean;
}

export const BUILTIN_CATEGORY_SEEDS: readonly BuiltinCategorySeed[] = [
  {
    id: "c0000000-0000-4000-8000-000000000001",
    builtin_key: "sales_revenue",
    name: "Sales / Revenue",
    flow: "income",
    essential: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000002",
    builtin_key: "client_payment",
    name: "Client Payment",
    flow: "income",
    essential: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000003",
    builtin_key: "other_income",
    name: "Other Income",
    flow: "income",
    essential: false,
  },
  {
    id: "c0000000-0000-4000-8000-000000000004",
    builtin_key: "inventory_supplies",
    name: "Inventory & Supplies",
    flow: "expense",
    essential: true,
    is_cogs: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000005",
    builtin_key: "rent_utilities",
    name: "Rent & Utilities",
    flow: "expense",
    essential: true,
    recurring: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000006",
    builtin_key: "salary_wages",
    name: "Salary & Wages",
    flow: "expense",
    essential: true,
    recurring: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000007",
    builtin_key: "transport_fuel",
    name: "Transport & Fuel",
    flow: "expense",
    essential: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000008",
    builtin_key: "food_beverage",
    name: "Food & Beverage",
    flow: "expense",
    essential: false,
  },
  {
    id: "c0000000-0000-4000-8000-000000000009",
    builtin_key: "bank_fees",
    name: "Bank Fees",
    flow: "expense",
    essential: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000010",
    builtin_key: "other_expense",
    name: "Other Expense",
    flow: "expense",
    essential: false,
  },
];
