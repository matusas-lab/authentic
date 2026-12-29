import { observable } from "@legendapp/state";

export interface CatalogSyncStatus {
  status: "idle" | "syncing" | "error";
  lastSyncedAt: string | null;
  lastError: string | null;
  banksError: string | null;
  patternsError: string | null;
}

export const catalogSyncStatus$ = observable<CatalogSyncStatus>({
  status: "idle",
  lastSyncedAt: null,
  lastError: null,
  banksError: null,
  patternsError: null,
});
