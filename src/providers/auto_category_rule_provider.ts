import { computed, observable } from "@legendapp/state";
import type { AutoCategoryRule } from "../models/auto_category_rule";
import { persistSyncedObservable } from "../repositories/supabase_remote_plugin";

export const AUTO_CATEGORY_RULE_STORAGE_KEY = "authentic_auto_category_rules";

export interface AutoCategoryRuleProviderState {
  byId: Record<string, AutoCategoryRule>;
  enabled?: boolean;
}

export const autoCategoryRuleProvider$ =
  observable<AutoCategoryRuleProviderState>({
    byId: {},
    enabled: true,
  });

persistSyncedObservable<"auto_category_rules", AutoCategoryRuleProviderState>(
  autoCategoryRuleProvider$,
  {
    local: AUTO_CATEGORY_RULE_STORAGE_KEY,
    table: "auto_category_rules",
    onConflict: "id",
  },
);

export const autoCategoryRuleList$ = computed<AutoCategoryRule[]>(() =>
  Object.values(autoCategoryRuleProvider$.byId.get()),
);

export function setAutoCategorizationEnabled(enabled: boolean): void {
  autoCategoryRuleProvider$.enabled.set(enabled);
}
