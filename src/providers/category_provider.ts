import { computed, observable } from "@legendapp/state";
import { persistObservable } from "@legendapp/state/persist";
import type { Category } from "../models/category";
import { ObservablePersistMMKVv4 } from "../repositories/mmkv_persistence";

export interface CategoryProviderState {
  byId: Record<string, Category>;
}

export const categoryProvider$ = observable<CategoryProviderState>({
  byId: {},
});

persistObservable(categoryProvider$, {
  local: "authentic_categories",
  pluginLocal: ObservablePersistMMKVv4,
});

export const categoryList$ = computed<Category[]>(() =>
  Object.values(categoryProvider$.byId.get())
    .filter((cat) => cat.is_active)
    .sort((a, b) => a.name.localeCompare(b.name)),
);
