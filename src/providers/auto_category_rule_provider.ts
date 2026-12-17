import { computed, observable } from "@legendapp/state";
import { persistObservable } from "@legendapp/state/persist";
import type { AutoCategoryRule } from "../models/auto_category_rule";
import { ObservablePersistMMKVv4 } from "../repositories/mmkv_persistence";

export interface AutoCategoryRuleProviderState {
  byId: Record<string, AutoCategoryRule>;
  enabled?: boolean;
}

export const autoCategoryRuleProvider$ =
  observable<AutoCategoryRuleProviderState>({
    byId: {},
    enabled: true,
  });

persistObservable(autoCategoryRuleProvider$, {
  local: "authentic_auto_category_rules",
  pluginLocal: ObservablePersistMMKVv4,
});

export const autoCategoryRuleList$ = computed<AutoCategoryRule[]>(() =>
  Object.values(autoCategoryRuleProvider$.byId.get()),
);

export function setAutoCategorizationEnabled(enabled: boolean): void {
  autoCategoryRuleProvider$.enabled.set(enabled);
}
