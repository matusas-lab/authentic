import { computed, observable } from "@legendapp/state";
import type { FailedParse } from "../models/failed_parse";
import { persistSyncedObservable } from "../repositories/supabase_remote_plugin";

export const FAILED_PARSE_STORAGE_KEY = "authentic_failed_parses";

export interface FailedParseEntry extends FailedParse {
  client_id: string;
}

export interface FailedParseProviderState {
  byId: Record<string, FailedParseEntry>;
}

export const failedParseProvider$ = observable<FailedParseProviderState>({
  byId: {},
});

persistSyncedObservable<
  "failed_parses",
  FailedParseProviderState,
  FailedParseEntry
>(failedParseProvider$, {
  local: FAILED_PARSE_STORAGE_KEY,
  table: "failed_parses",
  onConflict: "id",
  toRemoteRow: ({ client_id: _clientId, ...row }) => row,
  fromRemoteRow: (row) => ({ ...row, client_id: row.id }),
});

export const failedParseList$ = computed<FailedParseEntry[]>(() =>
  Object.values(failedParseProvider$.byId.get()).sort((a, b) =>
    b.received_at.localeCompare(a.received_at),
  ),
);
