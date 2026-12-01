import { computed, observable } from "@legendapp/state";
import { persistObservable } from "@legendapp/state/persist";
import type { AutoCategoryRule } from "../models/auto_category_rule";
import { ObservablePersistMMKVv4 } from "../repositories/mmkv_persistence";

export interface AutoCategoryRuleProviderState {
  byId: Record<string, AutoCategoryRule>;
}

export const autoCategoryRuleProvider$ =
  observable<AutoCategoryRuleProviderState>({
    byId: {},
  });

persistObservable(autoCategoryRuleProvider$, {
  local: "authentic_auto_category_rules",
  pluginLocal: ObservablePersistMMKVv4,
});

export const autoCategoryRuleList$ = computed<AutoCategoryRule[]>(() =>
  Object.values(autoCategoryRuleProvider$.byId.get()),
);
