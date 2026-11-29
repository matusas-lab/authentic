import { computed, observable } from "@legendapp/state";
import { persistObservable } from "@legendapp/state/persist";
import type { Account } from "../models/account";
import { ObservablePersistMMKVv4 } from "../repositories/mmkv_persistence";

export interface AccountProviderState {
  byId: Record<string, Account>;
}

export const accountProvider$ = observable<AccountProviderState>({
  byId: {},
});

persistObservable(accountProvider$, {
  local: "authentic_accounts",
  pluginLocal: ObservablePersistMMKVv4,
});

export const accountList$ = computed<Account[]>(() =>
  Object.values(accountProvider$.byId.get()).sort((a, b) =>
    a.created_at.localeCompare(b.created_at),
  ),
);

