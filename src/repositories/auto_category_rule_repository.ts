import {
  type AutoCategoryRule,
  normalizeAutoCategoryFlow,
  normalizeCounterparty,
} from "../models/auto_category_rule";
import { autoCategoryRuleProvider$ } from "../providers/auto_category_rule_provider";

export function listAutoCategoryRules(
  businessId?: string,
): AutoCategoryRule[] {
  const all = Object.values(autoCategoryRuleProvider$.byId.peek());
  if (!businessId) return all;
  return all.filter((rule) => rule.business_id === businessId);
}

export function findMatchingAutoCategoryRules(params: {
  business_id: string;
  counterparty: string;
  flow: string;
}): AutoCategoryRule[] {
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

export function findMatchingAutoCategoryRule(params: {
  business_id: string;
  counterparty: string;
  flow: string;
}): AutoCategoryRule | null {
  return findMatchingAutoCategoryRules(params)[0] ?? null;
}

export function upsertAutoCategoryRule(rule: AutoCategoryRule): void {
  autoCategoryRuleProvider$.byId[rule.id].set(rule);
}

export function deleteAutoCategoryRule(id: string): void {
  autoCategoryRuleProvider$.byId[id].delete();
}
