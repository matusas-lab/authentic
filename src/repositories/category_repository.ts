import { batch } from "@legendapp/state";
import { nowIsoString } from "../models/_id";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../models/business";
import {
  BUILTIN_CATEGORY_SEEDS,
  type Category,
  createCategory,
} from "../models/category";
import type { CategoryFormValues } from "../models/category_form";
import { categoryProvider$ } from "../providers/category_provider";

export function ensureDefaultCategories(
  businessId: string = DEFAULT_PREAUTH_BUSINESS_ID,
): Category[] {
  const existing = Object.values(categoryProvider$.byId.peek()).filter(
    (cat) => cat.business_id === businessId,
  );
  const existingById = new Set(existing.map((cat) => cat.id));
  const existingBuiltinKeys = new Set(
    existing.map((cat) => cat.builtin_key).filter(Boolean),
  );

  const missing = BUILTIN_CATEGORY_SEEDS.filter(
    (seed) =>
      !existingById.has(seed.id) && !existingBuiltinKeys.has(seed.builtin_key),
  ).map((seed) =>
    createCategory({
      id: seed.id,
      business_id: businessId,
      name: seed.name,
      flow: seed.flow,
      essential: seed.essential,
      is_builtin: true,
      builtin_key: seed.builtin_key,
      is_cogs: seed.is_cogs ?? false,
      recurring: seed.recurring ?? false,
    }),
  );

  if (missing.length > 0) {
    batch(() => {
      for (const cat of missing) {
        categoryProvider$.byId[cat.id].set(cat);
      }
    });
  }

  return [...existing, ...missing].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
}

export function getAllCategories(
  businessId: string = DEFAULT_PREAUTH_BUSINESS_ID,
): Category[] {
  return ensureDefaultCategories(businessId).filter((cat) => cat.is_active);
}

export function getCategoryById(id: string | null | undefined): Category | null {
  if (!id) return null;
  const existing = categoryProvider$.byId.peek()[id];
  if (existing) return existing;
  ensureDefaultCategories();
  return categoryProvider$.byId.peek()[id] ?? null;
}

export function upsertCategory(category: Category): void {
  categoryProvider$.byId[category.id].set(category);
}

export function saveCategoryFromForm({
  existing,
  values,
  businessId = DEFAULT_PREAUTH_BUSINESS_ID,
}: {
  existing?: Category | null;
  values: CategoryFormValues;
  businessId?: string;
}): Category {
  const isEssential = values.type === "essential";
  const isUncategorized = values.type === "uncategorized";
  const description = values.description?.trim() || null;

  if (existing) {
    const updated: Category = {
      ...existing,
      name: values.name.trim(),
      flow: values.flow,
      essential: isEssential,
      uncategorized: isUncategorized,
      recurring: values.recurring,
      is_cogs: values.flow === "expense" ? values.is_cogs : false,
      is_tax_deductible: values.is_tax_deductible,
      description,
      icon_key: values.icon_key,
      color_key: values.color_key,
      updated_at: nowIsoString(),
    };
    upsertCategory(updated);
    return updated;
  }

  const created = createCategory({
    business_id: businessId,
    name: values.name.trim(),
    flow: values.flow,
    essential: isEssential,
    uncategorized: isUncategorized,
    recurring: values.recurring,
    is_cogs: values.flow === "expense" ? values.is_cogs : false,
    is_tax_deductible: values.is_tax_deductible,
    description,
    icon_key: values.icon_key,
    color_key: values.color_key,
  });
  upsertCategory(created);
  return created;
}

export function deactivateCategory(id: string): boolean {
  const existing = categoryProvider$.byId.peek()[id];
  if (!existing || existing.is_builtin) {
    return false;
  }
  categoryProvider$.byId[id].set({
    ...existing,
    is_active: false,
    updated_at: nowIsoString(),
  });
  return true;
}

export function clearCategories(): void {
  categoryProvider$.byId.set({});
}
