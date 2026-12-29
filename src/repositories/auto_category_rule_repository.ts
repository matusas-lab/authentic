import { batch } from "@legendapp/state";
import { nowIsoString } from "../models/_id";
import {
  type AutoCategoryRule,
  cleanCounterpartyDisplay,
  createAutoCategoryRule,
  normalizeAutoCategoryFlow,
  normalizeCounterparty,
} from "../models/auto_category_rule";
import { autoCategoryRuleProvider$ } from "../providers/auto_category_rule_provider";

export interface AutoCategoryRuleScope {
  business_id: string;
  counterparty: string;
  flow: string;
}

export function listAutoCategoryRules(
  businessId?: string,
): AutoCategoryRule[] {
  const all = Object.values(autoCategoryRuleProvider$.byId.peek());
  if (!businessId) return all;
  return all.filter((rule) => rule.business_id === businessId);
}

export function findMatchingAutoCategoryRules(
  params: AutoCategoryRuleScope,
): AutoCategoryRule[] {
  const normalized = normalizeCounterparty(params.counterparty);
  if (!normalized) return [];

  const targetFlow = normalizeAutoCategoryFlow(params.flow);
  const rules = listAutoCategoryRules(params.business_id).filter(
    (rule) =>
      rule.normalized_counterparty === normalized &&
      normalizeAutoCategoryFlow(rule.flow) === targetFlow,
  );

  return rules.sort((a, b) => {
    if (a.is_primary !== b.is_primary) {
      return a.is_primary ? -1 : 1;
    }
    return a.category_id.localeCompare(b.category_id);
  });
}

export function findMatchingAutoCategoryRule(
  params: AutoCategoryRuleScope,
): AutoCategoryRule | null {
  return findMatchingAutoCategoryRules(params)[0] ?? null;
}

export function upsertAutoCategoryRule(rule: AutoCategoryRule): void {
  autoCategoryRuleProvider$.byId[rule.id].set(rule);
}

export function deleteAutoCategoryRule(id: string): void {
  autoCategoryRuleProvider$.byId[id].delete();
}

/**
 * Atomically replaces all Auto-Categorization Rules for a `(business_id, counterparty, flow)`
 * tuple, matching Totals' `AutoCategorizationService.replaceRules(...)`:
 * - Supports multiple categories per counterparty/flow with one `is_primary` rule.
 * - Reuses existing rule IDs for retained categories to keep remote sync idempotent.
 * - Passing an empty `categoryIds` array deletes all rules for that counterparty/flow.
 */
export function replaceAutoCategoryRules(
  params: AutoCategoryRuleScope & {
    categoryIds: readonly string[];
    primaryCategoryId?: string | null;
  },
): AutoCategoryRule[] {
  const normalized = normalizeCounterparty(params.counterparty);
  const displayCounterparty = cleanCounterpartyDisplay(params.counterparty);
  if (!normalized || !displayCounterparty) return [];

  const targetFlow = normalizeAutoCategoryFlow(params.flow);
  const dedupedCategoryIds: string[] = [];
  for (const rawId of params.categoryIds) {
    const trimmed = rawId.trim();
    if (trimmed && !dedupedCategoryIds.includes(trimmed)) {
      dedupedCategoryIds.push(trimmed);
    }
  }

  const resolvedPrimaryId =
    dedupedCategoryIds.length === 0
      ? null
      : params.primaryCategoryId &&
          dedupedCategoryIds.includes(params.primaryCategoryId)
        ? params.primaryCategoryId
        : dedupedCategoryIds[0]!;

  const existing = listAutoCategoryRules(params.business_id).filter(
    (rule) =>
      rule.normalized_counterparty === normalized &&
      normalizeAutoCategoryFlow(rule.flow) === targetFlow,
  );
  const existingByCategoryId = new Map<string, AutoCategoryRule>();
  for (const rule of existing) {
    if (!existingByCategoryId.has(rule.category_id)) {
      existingByCategoryId.set(rule.category_id, rule);
    }
  }

  const desiredSet = new Set(dedupedCategoryIds);
  const now = nowIsoString();
  const nextRules: AutoCategoryRule[] = [];

  batch(() => {
    for (const rule of existing) {
      if (
        !desiredSet.has(rule.category_id) ||
        existingByCategoryId.get(rule.category_id)?.id !== rule.id
      ) {
        autoCategoryRuleProvider$.byId[rule.id].delete();
      }
    }

    for (const categoryId of dedupedCategoryIds) {
      const isPrimary = categoryId === resolvedPrimaryId;
      const retained = existingByCategoryId.get(categoryId);
      const nextRule: AutoCategoryRule = retained
        ? {
            ...retained,
            counterparty: displayCounterparty,
            normalized_counterparty: normalized,
            flow: targetFlow,
            is_primary: isPrimary,
            updated_at: now,
          }
        : createAutoCategoryRule({
            business_id: params.business_id,
            category_id: categoryId,
            counterparty: displayCounterparty,
            normalized_counterparty: normalized,
            flow: targetFlow,
            is_primary: isPrimary,
            created_at: now,
            updated_at: now,
          });
      autoCategoryRuleProvider$.byId[nextRule.id].set(nextRule);
      nextRules.push(nextRule);
    }
  });

  return nextRules.sort((a, b) => {
    if (a.is_primary !== b.is_primary) {
      return a.is_primary ? -1 : 1;
    }
    return a.category_id.localeCompare(b.category_id);
  });
}
