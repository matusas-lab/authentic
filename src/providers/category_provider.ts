import { computed, observable } from "@legendapp/state";
import type { Category } from "../models/category";
import { persistSyncedObservable } from "../repositories/supabase_remote_plugin";

export const CATEGORY_STORAGE_KEY = "authentic_categories";

export interface CategoryProviderState {
  byId: Record<string, Category>;
}

export const categoryProvider$ = observable<CategoryProviderState>({
  byId: {},
});

persistSyncedObservable<"categories", CategoryProviderState>(categoryProvider$, {
  local: CATEGORY_STORAGE_KEY,
  table: "categories",
  onConflict: "id",
  secondaryConflictKeys: ["business_id,name,flow"],
  syncPriority: 0,


  reconcileMissingRemote: true,
});

export const categoryList$ = computed<Category[]>(() =>
  Object.values(categoryProvider$.byId.get())
    .filter((cat) => cat.is_active)
    .sort((a, b) => a.name.localeCompare(b.name)),
);
