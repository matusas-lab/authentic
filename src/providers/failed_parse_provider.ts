import { computed, observable } from "@legendapp/state";
import { persistObservable } from "@legendapp/state/persist";
import type { FailedParse } from "../models/failed_parse";
import { ObservablePersistMMKVv4 } from "../repositories/mmkv_persistence";

export interface FailedParseEntry extends FailedParse {
  client_id: string;
}

export interface FailedParseProviderState {
  byId: Record<string, FailedParseEntry>;
}

export const failedParseProvider$ = observable<FailedParseProviderState>({
  byId: {},
});

persistObservable(failedParseProvider$, {
  local: "authentic_failed_parses",
  pluginLocal: ObservablePersistMMKVv4,
});

export const failedParseList$ = computed<FailedParseEntry[]>(() =>
  Object.values(failedParseProvider$.byId.get()).sort((a, b) =>
    b.received_at.localeCompare(a.received_at),
  ),
);
