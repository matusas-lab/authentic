import {
  batch,
  type Change,
  observable,
  type Observable,
  type ObservablePersistRemoteFunctions,
  type ObservablePersistRemoteGetFnParams,
  type ObservablePersistRemoteSetParams,
  type ObservablePersistState,
  type TypeAtPath,
} from "@legendapp/state";
import { mapPersistences, persistObservable } from "@legendapp/state/persist";
import { isSupabaseConfigured, supabase } from "../lib/supabase/client";
import type { Database } from "../lib/supabase/database.types";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../models/business";
import { businessProvider$ } from "../providers/business_provider";
import { warnSyncDiagnostic } from "../services/network_service";
import { recordDiagnostic } from "../utils/device_diagnostics";
import { getMmkvStorage, ObservablePersistMMKVv4 } from "./mmkv_persistence";

export interface RemoteSyncStatus {
  status: "idle" | "syncing" | "error";
  lastSyncedAt: string | null;
  lastError: string | null;
  errorByTable: Record<string, string>;
}

export const remoteSyncStatus$ = observable<RemoteSyncStatus>({
  status: "idle",
  lastSyncedAt: null,
  lastError: null,
  errorByTable: {},
});

export type SyncableTableName = keyof Database["public"]["Tables"];

export interface SupabaseQueryErrorLike {
  message: string;
  code?: string;
}

export interface SupabaseQueryResultLike<TData = unknown> {
  data: TData | null;
  error: SupabaseQueryErrorLike | null;
}

export interface SupabaseSelectQueryLike extends PromiseLike<
  SupabaseQueryResultLike<unknown[]>
> {
  eq(column: string, value: unknown): SupabaseSelectQueryLike;
  gt?(column: string, value: unknown): SupabaseSelectQueryLike;
  order?(
    column: string,
    options?: { ascending?: boolean },
  ): SupabaseSelectQueryLike;
  abortSignal?(signal: AbortSignal): SupabaseSelectQueryLike;
}

export interface SupabaseDeleteQueryLike extends PromiseLike<
  SupabaseQueryResultLike<unknown[]>
> {
  eq(column: string, value: unknown): SupabaseDeleteQueryLike;
  in(column: string, values: unknown[]): SupabaseDeleteQueryLike;
}

export interface SupabaseTableClientLike {
  select(columns?: string): SupabaseSelectQueryLike;
  upsert(
    values: Record<string, unknown>[],
    options?: { onConflict?: string },
  ): PromiseLike<SupabaseQueryResultLike<unknown[]>>;
  delete(): SupabaseDeleteQueryLike;
}

export interface SupabaseRemoteClientLike {
  from(table: string): SupabaseTableClientLike;
}

export interface ActiveBusinessContextSnapshot {
  businessId: string | null;
  branchId: string | null;
}

export interface ByIdState<TRow extends { id: string }> {
  byId: Record<string, TRow>;
}

export interface CreateSupabaseRemotePluginOptions<
  TTableName extends SyncableTableName,
  TRow extends { id: string } =
    Database["public"]["Tables"][TTableName]["Row"] & {
      id: string;
    },
> {
  table: TTableName;
  onConflict?: string;
  secondaryConflictKeys?: string[];
  client?: SupabaseRemoteClientLike;
  isConfigured?: () => boolean;
  getContext?: () => ActiveBusinessContextSnapshot;
  toRemoteRow?: (row: TRow) => Record<string, unknown>;
  fromRemoteRow?: (
    row: Database["public"]["Tables"][TTableName]["Row"],
  ) => TRow;
}

let activeRemoteClientOverride: SupabaseRemoteClientLike | null = null;

/**
 * Overrides the default Supabase client used by `createSupabaseRemotePlugin`
 * instances that did not pass an explicit `client` (useful in integration tests).
 */
export function configureSupabaseRemoteClient(
  client: SupabaseRemoteClientLike,
): void {
  activeRemoteClientOverride = client;
}

/**
 * Restores the default `supabase` client for `createSupabaseRemotePlugin`.
 */
export function resetSupabaseRemoteClient(): void {
  activeRemoteClientOverride = null;
}

function defaultGetContext(): ActiveBusinessContextSnapshot {
  return {
    businessId: businessProvider$.activeBusinessId.peek(),
    branchId: businessProvider$.activeBranchId.peek(),
  };
}

export type AuthenticatedBusinessId = string & {
  readonly __brand: "AuthenticatedBusinessId";
};

/**
 * Returns true only when `businessId` is a real authenticated business UUID
 * (not `null`/`undefined` and not the local pre-auth dev seed business).
 */
export function isRealAuthenticatedBusinessId(
  businessId: string | null | undefined,
): businessId is AuthenticatedBusinessId {
  return Boolean(businessId && businessId !== DEFAULT_PREAUTH_BUSINESS_ID);
}

function isUnassignedTransactionRecord(
  table: SyncableTableName,
  record: Record<string, unknown>,
): boolean {
  return table === "transactions" && record.account_id == null;
}

/**
 * Deletes cached `byId` entries whose `business_id !== businessId` inside a single batch,
 * returning the retained same-business entries and deleted IDs.
 */
export function pruneForeignBusinessEntries<TRow extends { id: string }>(
  byIdObs: Record<string, { delete?: () => void }> | undefined,
  currentById: Record<string, TRow> | undefined,
  businessId: string,
  onBeforeDelete?: (id: string) => void,
): { sameBusinessById: Record<string, TRow>; foreignIds: string[] } {
  const sameBusinessById: Record<string, TRow> = {};
  const foreignIds: string[] = [];
  for (const [id, row] of Object.entries(currentById ?? {})) {
    if ((row as Record<string, unknown>).business_id === businessId) {
      sameBusinessById[id] = row;
    } else {
      foreignIds.push(id);
    }
  }
  if (byIdObs && foreignIds.length > 0) {
    batch(() => {
      for (const foreignId of foreignIds) {
        onBeforeDelete?.(foreignId);
        byIdObs[foreignId]?.delete?.();
      }
    });
  }
  return { sameBusinessById, foreignIds };
}

function resolveSyncRuntime(options: {
  explicitClient?: SupabaseRemoteClientLike;
  isConfigured?: () => boolean;
  getContext?: () => ActiveBusinessContextSnapshot;
}): {
  client: SupabaseRemoteClientLike;
  canRun: boolean;
  businessId: string | null;
  branchId: string | null;
} {
  const { client, configured } = resolveSupabaseRemoteClient(
    options.explicitClient,
  );
  const canRun = options.isConfigured ? options.isConfigured() : configured;
  const { businessId, branchId } = (options.getContext ?? defaultGetContext)();
  return { client, canRun, businessId, branchId };
}

function toScopedRemoteRow<TRow extends { id: string }>(
  row: TRow,
  context: { businessId: string; branchId: string | null },
  toRemoteRow?: (row: TRow) => Record<string, unknown>,
): Record<string, unknown> {
  const record: Record<string, unknown> = toRemoteRow
    ? toRemoteRow(row)
    : { ...row };
  if (record.business_id == null) {
    record.business_id = context.businessId;
  }
  if ("branch_id" in record && record.branch_id === undefined) {
    record.branch_id = context.branchId;
  }
  return record;
}

export function resolveSupabaseRemoteClient(
  explicitClient?: SupabaseRemoteClientLike,
): {
  client: SupabaseRemoteClientLike;
  configured: boolean;
  isOverride: boolean;
} {
  if (explicitClient) {
    return { client: explicitClient, configured: true, isOverride: true };
  }
  if (activeRemoteClientOverride) {
    return {
      client: activeRemoteClientOverride,
      configured: true,
      isOverride: true,
    };
  }
  return {
    client: supabase as unknown as SupabaseRemoteClientLike,
    configured: isSupabaseConfigured,
    isOverride: false,
  };
}

function extractByIdOperations<
  TRow extends { id: string },
  TState extends ByIdState<TRow>,
>(
  changes: ObservablePersistRemoteSetParams<TState>["changes"],
  value: TState,
): { upsertIds: Set<string>; deleteIds: Set<string> } {
  const upsertIds = new Set<string>();
  const deleteIds = new Set<string>();

  for (const change of changes) {
    const [rootKey, rowId] = change.path;
    if (rootKey !== "byId") {
      continue;
    }

    if (change.path.length === 1) {
      if (change.valueAtPath && typeof change.valueAtPath === "object") {
        for (const id of Object.keys(
          change.valueAtPath as Record<string, unknown>,
        )) {
          if (value.byId?.[id]) {
            upsertIds.add(id);
            deleteIds.delete(id);
          }
        }
      }
      continue;
    }

    if (!rowId) continue;

    if (change.path.length === 2 && change.valueAtPath === undefined) {
      deleteIds.add(rowId);
      upsertIds.delete(rowId);
    } else if (value.byId?.[rowId]) {
      upsertIds.add(rowId);
      deleteIds.delete(rowId);
    }
  }

  return { upsertIds, deleteIds };
}

function markTableSyncOk(table: string): void {
  const currentErrors = { ...remoteSyncStatus$.errorByTable.peek() };
  delete currentErrors[table];
  const remaining = Object.values(currentErrors);
  remoteSyncStatus$.set({
    status: remaining.length > 0 ? "error" : "idle",
    lastSyncedAt: new Date().toISOString(),
    lastError: remaining[0] ?? null,
    errorByTable: currentErrors,
  });
}

function markTableSyncError(table: string, message: string): void {
  const currentErrors = {
    ...remoteSyncStatus$.errorByTable.peek(),
    [table]: message,
  };
  remoteSyncStatus$.set({
    status: "error",
    lastSyncedAt: remoteSyncStatus$.lastSyncedAt.peek(),
    lastError: message,
    errorByTable: currentErrors,
  });
}

function emitSyncLog(
  level: "log" | "warn",
  event: string,
  details: Record<string, unknown>,
): void {
  const parts = Object.entries(details).map(
    ([key, value]) => `${key}=${String(value)}`,
  );
  const formatted = `[sync] ${event} ${parts.join(" ")}`;

  if (level === "warn") {
    recordDiagnostic({
      category: "sync",
      severity: "warn",
      code: `SYNC_${event.toUpperCase()}`,
      message: formatted,
      context: details,
    });
    const table = typeof details.table === "string" ? details.table : null;
    const msg =
      typeof details.message === "string" ? details.message : formatted;
    if (table) {
      markTableSyncError(table, msg);
    }
  }

  if (!__DEV__ || process.env.JEST_WORKER_ID !== undefined) return;
  console[level](formatted);
}

function logSync(event: string, details: Record<string, unknown>): void {
  emitSyncLog("log", event, details);
}

function logSyncError(event: string, details: Record<string, unknown>): void {
  emitSyncLog("warn", event, details);
}

function parseConflictColumns(keySpec: string): string[] {
  return keySpec
    .split(",")
    .map((col) => col.trim())
    .filter(Boolean);
}

function buildCompositeKey(
  record: Record<string, unknown>,
  columns: readonly string[],
): string | null {
  if (columns.length === 0) return null;
  const parts: string[] = [];
  for (const col of columns) {
    const val = record[col];
    if (val == null) return null;
    parts.push(`${col}=${JSON.stringify(val)}`);
  }
  return parts.join("&");
}

function dedupeBatchRows(
  rows: Record<string, unknown>[],
  conflictSpecs: readonly string[],
): Record<string, unknown>[] {
  if (rows.length <= 1 || conflictSpecs.length === 0) {
    return rows;
  }

  const parsedSpecs = conflictSpecs
    .map(parseConflictColumns)
    .filter((cols) => cols.length > 0);
  if (parsedSpecs.length === 0) return rows;

  const seen = new Set<string>();
  const dedupedReversed: Record<string, unknown>[] = [];

  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i];
    const keys: string[] = [];
    let collision = false;

    for (const cols of parsedSpecs) {
      const key = buildCompositeKey(row, cols);
      if (!key) continue;
      if (seen.has(key)) {
        collision = true;
        break;
      }
      keys.push(key);
    }

    if (collision) continue;
    for (const key of keys) {
      seen.add(key);
    }
    dedupedReversed.push(row);
  }

  return dedupedReversed.reverse();
}

function isUniqueViolationError(error: SupabaseQueryErrorLike): boolean {
  return (
    error.code === "23505" ||
    /duplicate key|unique constraint/i.test(error.message)
  );
}

async function upsertWithSecondaryConflictFallback(params: {
  client: SupabaseRemoteClientLike;
  table: SyncableTableName;
  rows: Record<string, unknown>[];
  onConflict: string;
  secondaryConflictKeys: readonly string[];
  onIdReplaced?: (
    oldId: string,
    newId: string,
    migratedRow: Record<string, unknown>,
  ) => void;
}): Promise<void> {
  const {
    client,
    table,
    rows,
    onConflict,
    secondaryConflictKeys,
    onIdReplaced,
  } = params;
  const dedupedRows = dedupeBatchRows(rows, [
    onConflict,
    ...secondaryConflictKeys,
  ]);

  const { error } = await client
    .from(table)
    .upsert(dedupedRows, { onConflict });

  if (!error) {
    logSync("upsert_ok", { table, count: dedupedRows.length, onConflict });
    return;
  }

  if (!isUniqueViolationError(error) || secondaryConflictKeys.length === 0) {
    logSyncError("upsert_error", {
      table,
      count: dedupedRows.length,
      onConflict,
      code: error.code ?? "none",
      message: error.message,
    });
    throw new Error(error.message);
  }

  logSync("upsert_conflict_fallback", {
    table,
    count: dedupedRows.length,
    onConflict,
    message: error.message,
  });

  for (const row of dedupedRows) {
    let matchedId: string | null = null;

    for (const keySpec of secondaryConflictKeys) {
      const columns = parseConflictColumns(keySpec);
      if (columns.length === 0 || columns.some((col) => row[col] == null)) {
        continue;
      }
      let query = client.from(table).select("*");
      for (const col of columns) {
        query = query.eq(col, row[col]);
      }
      const { data, error: lookupError } = await query;
      if (lookupError) {
        throw new Error(lookupError.message);
      }
      const existing = data?.[0] as { id?: unknown } | undefined;
      if (existing && typeof existing.id === "string") {
        matchedId = existing.id;
        break;
      }
    }

    const targetRow = matchedId ? { ...row, id: matchedId } : row;
    const targetConflict = matchedId ? "id" : onConflict;
    const { error: rowError } = await client
      .from(table)
      .upsert([targetRow], { onConflict: targetConflict });
    if (rowError) {
      logSyncError("upsert_fallback_error", {
        table,
        onConflict: targetConflict,
        code: rowError.code ?? "none",
        message: rowError.message,
      });
      throw new Error(rowError.message);
    }
    logSync("upsert_fallback_ok", {
      table,
      onConflict: targetConflict,
      id: targetRow.id ?? "unknown",
    });
    if (matchedId && typeof row.id === "string" && matchedId !== row.id) {
      onIdReplaced?.(row.id, matchedId, targetRow);
    }
  }
}

/**
 * Creates a Legend-State v2 `pluginRemote` (`get`, `set`) backed by Supabase
 * and scoped to the Active Business Context (`business_id`).
 *
 * Designed to pair with `ObservablePersistMMKVv4` and `remote: { offlineBehavior: 'retry', allowSetIfError: true }`:
 * - `get` catches network/config errors and returns `undefined` so local MMKV state is never wiped.
 * - `set` throws on network/Supabase errors so Legend-State retains `pendingChanges` in MMKV for retry.
 */
export function createSupabaseRemotePlugin<
  TTableName extends SyncableTableName,
  TState extends ByIdState<TRow>,
  TRow extends { id: string } =
    Database["public"]["Tables"][TTableName]["Row"] & {
      id: string;
    },
>(
  options: CreateSupabaseRemotePluginOptions<TTableName, TRow>,
): ObservablePersistRemoteFunctions<TState> {
  const {
    table,
    onConflict = "id",
    secondaryConflictKeys = [],
    client: explicitClient,
    isConfigured,
    getContext = defaultGetContext,
    toRemoteRow,
    fromRemoteRow,
  } = options;

  const suppressedLocalUpserts = new Set<string>();
  const suppressedLocalDeletes = new Set<string>();

  const plugin: ObservablePersistRemoteFunctions<TState> & {
    __suppressUpsert?: (id: string) => void;
  } = {
    async get(
      params: ObservablePersistRemoteGetFnParams<TState>,
    ): Promise<TState> {
      const current = params.obs.peek();
      const { client, canRun, businessId } = resolveSyncRuntime({
        explicitClient,
        isConfigured,
        getContext,
      });

      if (!canRun || !isRealAuthenticatedBusinessId(businessId)) {
        logSync("get_skipped", {
          table,
          configured: canRun,
          businessId: businessId ?? "null",
        });
        return undefined as unknown as TState;
      }

      try {
        const { data, error } = await client
          .from(table)
          .select("*")
          .eq("business_id", businessId);

        if (error) {
          logSyncError("get_error", { table, message: error.message });
          params.state.error.set(new Error(error.message));
          return undefined as unknown as TState;
        }

        logSync("get_ok", { table, rows: data?.length ?? 0 });

        params.state.error.set(undefined);
        const pending = params.state?.getPendingChanges?.() as
          | Record<string, { v?: unknown }>
          | undefined;
        const remoteById: Record<string, TRow> = {};
        for (const rawRow of data ?? []) {
          let mapped: TRow;
          try {
            mapped = fromRemoteRow
              ? fromRemoteRow(
                  rawRow as Database["public"]["Tables"][TTableName]["Row"],
                )
              : (rawRow as unknown as TRow);
          } catch (rowErr) {
            logSyncError("get_row_invalid", {
              table,
              message:
                rowErr instanceof Error ? rowErr.message : String(rowErr),
            });
            continue;
          }
          const deleteEntry = pending?.[`byId/${mapped.id}`];
          if (deleteEntry && deleteEntry.v === undefined) {
            continue;
          }
          const hasPendingEdit =
            pending &&
            Object.keys(pending).some(
              (key) =>
                key === `byId/${mapped.id}` ||
                key.startsWith(`byId/${mapped.id}/`),
            );
          if (hasPendingEdit && current?.byId?.[mapped.id]) {
            continue;
          }
          remoteById[mapped.id] = mapped;
        }

        const byIdObs = (
          params.obs as unknown as {
            byId?: Record<string, { delete?: () => void }>;
          }
        )?.byId;
        const { sameBusinessById: sameBusinessCurrentById } =
          pruneForeignBusinessEntries(
            byIdObs,
            current?.byId,
            businessId,
            (foreignId) => suppressedLocalDeletes.add(foreignId),
          );

        markTableSyncOk(table);
        return {
          ...current,
          byId: {
            ...sameBusinessCurrentById,
            ...remoteById,
          },
        };
      } catch (err) {
        const wrapped = err instanceof Error ? err : new Error(String(err));
        logSyncError("get_exception", { table, message: wrapped.message });
        params.state.error.set(wrapped);
        return undefined as unknown as TState;
      }
    },

    async set(params: ObservablePersistRemoteSetParams<TState>) {
      const { client, canRun, businessId, branchId } = resolveSyncRuntime({
        explicitClient,
        isConfigured,
        getContext,
      });

      const { upsertIds, deleteIds } = extractByIdOperations(
        params.changes,
        params.value,
      );
      for (const id of Array.from(upsertIds)) {
        if (suppressedLocalUpserts.delete(id)) {
          upsertIds.delete(id);
        }
      }
      for (const id of Array.from(deleteIds)) {
        if (suppressedLocalDeletes.delete(id)) {
          deleteIds.delete(id);
        }
      }

      if (upsertIds.size === 0 && deleteIds.size === 0) {
        return { dateModified: Date.now() };
      }

      if (!businessId) {
        logSync("set_paused", {
          table,
          businessId: "null",
        });
        throw new Error(
          `Remote sync paused for "${table}": activeBusinessId is null`,
        );
      }
      if (!isRealAuthenticatedBusinessId(businessId)) {
        logSync("set_paused", {
          table,
          businessId,
        });
        return { dateModified: Date.now() };
      }
      if (!canRun) {
        const msg = `Supabase remote sync for "${table}" is not configured`;
        logSyncError("set_not_configured", { table });
        throw new Error(msg);
      }

      if (upsertIds.size > 0) {
        const rows: Record<string, unknown>[] = [];
        const mismatchedIds: { id: string; recordBusinessId: unknown }[] = [];
        for (const id of upsertIds) {
          const row = params.value.byId[id];
          if (!row) continue;
          const record: Record<string, unknown> = toScopedRemoteRow<TRow>(
            row,
            { businessId, branchId },
            toRemoteRow,
          );
          if (isUnassignedTransactionRecord(table, record)) {
            logSync("set_skipped_unassigned", { table, id });
            continue;
          }
          if (record.business_id === businessId) {
            rows.push(record);
          } else {
            mismatchedIds.push({
              id,
              recordBusinessId: record.business_id,
            });
          }
        }

        if (mismatchedIds.length > 0) {
          const msg = `Queued ${mismatchedIds.length} row(s) for "${table}" belong to business_id=${String(mismatchedIds[0]?.recordBusinessId)} instead of active business_id=${businessId}`;
          logSyncError("set_business_mismatch", {
            table,
            count: mismatchedIds.length,
            activeBusinessId: businessId,
            message: msg,
          });
          if (rows.length === 0 && deleteIds.size === 0) {
            throw new Error(msg);
          }
        }

        if (rows.length > 0) {
          await upsertWithSecondaryConflictFallback({
            client,
            table,
            rows,
            onConflict,
            secondaryConflictKeys,
            onIdReplaced: (oldId, newId, migratedRow) => {
              suppressedLocalUpserts.add(newId);
              suppressedLocalDeletes.add(oldId);
              batch(() => {
                const byIdObs = (
                  params.obs as unknown as {
                    byId: Record<
                      string,
                      { set: (v: unknown) => void; delete: () => void }
                    >;
                  }
                ).byId;
                byIdObs[newId]?.set(migratedRow);
                byIdObs[oldId]?.delete();
              });
            },
          });
        }
      }

      if (deleteIds.size > 0) {
        const { error } = await client
          .from(table)
          .delete()
          .eq("business_id", businessId)
          .in("id", Array.from(deleteIds));
        if (error) {
          logSyncError("delete_error", {
            table,
            count: deleteIds.size,
            message: error.message,
          });
          throw new Error(error.message);
        }
        logSync("delete_ok", { table, count: deleteIds.size });
      }

      params.syncState.error.set(undefined);
      markTableSyncOk(table);
      return { dateModified: Date.now() };
    },
  };

  plugin.__suppressUpsert = (id: string) => {
    suppressedLocalUpserts.add(id);
  };

  return plugin;
}

interface RemoteSyncBinding {
  plugin: ObservablePersistRemoteFunctions<any> & {
    __suppressUpsert?: (id: string) => void;
  };
  localTable?: string;
  reconcileMissing?: () => Promise<boolean>;
}

interface RegisteredSyncedObservable {
  obs$: Observable<ByIdState<{ id: string }>>;
  local: string;
  syncPriority: number;
}

const remoteSyncBindings = new WeakMap<object, RemoteSyncBinding>();
const registeredSyncedObservables = new Map<
  string,
  RegisteredSyncedObservable
>();

/**
 * Persists a Legend-State v2 observable to MMKV v4 and Supabase (`offlineBehavior: 'retry'`),
 * registers its remote binding for `retryPendingRemoteSync(obs$)`, and enrolls it in
 * `flushAllSyncedObservables()` (ordered by `syncPriority`, default `10`).
 */
export function persistSyncedObservable<
  TTableName extends SyncableTableName,
  TState extends ByIdState<TRow>,
  TRow extends { id: string } =
    Database["public"]["Tables"][TTableName]["Row"] & {
      id: string;
    },
>(
  obs$: Observable<TState>,
  options: CreateSupabaseRemotePluginOptions<TTableName, TRow> & {
    local: string;
    syncPriority?: number;
    reconcileMissingRemote?: boolean;
  },
): ObservablePersistRemoteFunctions<TState> {
  const {
    local,
    syncPriority = 10,
    reconcileMissingRemote = false,
    ...pluginOptions
  } = options;
  const plugin = createSupabaseRemotePlugin<TTableName, TState, TRow>(
    pluginOptions,
  );

  const reconcileMissing = reconcileMissingRemote
    ? async (): Promise<boolean> => {
        const { client, canRun, businessId, branchId } = resolveSyncRuntime({
          explicitClient: pluginOptions.client,
          isConfigured: pluginOptions.isConfigured,
          getContext: pluginOptions.getContext,
        });
        if (!canRun || !isRealAuthenticatedBusinessId(businessId)) return false;

        const localById = (obs$.peek()?.byId ?? {}) as Record<string, TRow>;
        const localRows = Object.values(localById).filter(
          (row) => (row as Record<string, unknown>).business_id === businessId,
        );
        if (localRows.length === 0) return false;

        const { data: remoteData, error } = await client
          .from(pluginOptions.table)
          .select("id")
          .eq("business_id", businessId);
        if (error) {
          throw new Error(error.message);
        }

        const remoteIds = new Set(
          (remoteData ?? [])
            .map((r) => (r as { id?: unknown }).id)
            .filter((id): id is string => typeof id === "string"),
        );

        const missingRows: Record<string, unknown>[] = [];
        for (const row of localRows) {
          if (remoteIds.has(row.id)) continue;
          const record = toScopedRemoteRow(
            row,
            { businessId, branchId },
            pluginOptions.toRemoteRow,
          );
          if (isUnassignedTransactionRecord(pluginOptions.table, record)) {
            continue;
          }
          missingRows.push(record);
        }

        if (missingRows.length === 0) return false;

        await upsertWithSecondaryConflictFallback({
          client,
          table: pluginOptions.table,
          rows: missingRows,
          onConflict: pluginOptions.onConflict ?? "id",
          secondaryConflictKeys: pluginOptions.secondaryConflictKeys ?? [],
        });
        return true;
      }
    : undefined;

  remoteSyncBindings.set(obs$ as unknown as object, {
    plugin,
    localTable: local,
    reconcileMissing,
  });
  registeredSyncedObservables.set(local, {
    obs$: obs$ as unknown as Observable<ByIdState<{ id: string }>>,
    local,
    syncPriority,
  });

  persistObservable(obs$, {
    local,
    pluginLocal: ObservablePersistMMKVv4,
    pluginRemote: plugin,
    remote: {
      offlineBehavior: "retry",
      allowSetIfError: true,
    },
  });

  return plugin;
}

/**
 * Reads the Legend-State v2 persistence state attached by `persistObservable`.
 */
export function getObservablePersistState(
  obs$: unknown,
): Observable<ObservablePersistState> | undefined {
  return (obs$ as { _state?: Observable<ObservablePersistState> } | null)
    ?._state;
}

/**
 * Re-triggers pending remote mutations for an in-memory persisted observable
 * when connectivity returns without an app restart.
 */
export async function retryPendingRemoteSync<
  TRow extends { id: string },
  TState extends ByIdState<TRow>,
>(
  obs$: Observable<TState>,
  plugin?: ObservablePersistRemoteFunctions<TState>,
  localTable?: string,
): Promise<boolean> {
  const binding = remoteSyncBindings.get(obs$ as unknown as object);
  const resolvedPlugin =
    plugin ??
    (binding?.plugin as ObservablePersistRemoteFunctions<TState> | undefined);
  const resolvedLocalTable = localTable ?? binding?.localTable;

  const syncState = getObservablePersistState(obs$);
  const pending = syncState?.getPendingChanges?.() as
    | Record<string, { p: unknown; v?: unknown; t?: TypeAtPath[] }>
    | undefined;
  if (!pending || !syncState || !resolvedPlugin?.set) return false;

  const keys = Object.keys(pending);
  if (keys.length === 0) return false;

  const changes: Change[] = keys.map((key) => {
    const path = key.split("/").filter(Boolean);
    const entry = pending[key];
    return {
      path,
      valueAtPath: entry.v,
      prevAtPath: entry.p,
      pathTypes: entry.t ?? path.map(() => "object" as const),
    };
  });

  try {
    await resolvedPlugin.set({
      obs: obs$ as Observable<TState>,
      syncState,
      options: {},
      changes,
      value: obs$.peek(),
    });
  } catch (err) {
    syncState.error.set(err instanceof Error ? err : new Error(String(err)));
    throw err;
  }

  for (const key of keys) {
    delete pending[key];
  }

  if (resolvedLocalTable) {
    const mmkvEntry = mapPersistences.get(ObservablePersistMMKVv4);
    const mmkvPlugin = mmkvEntry?.persist as
      | ObservablePersistMMKVv4
      | undefined;
    if (mmkvPlugin) {
      const currentMeta = mmkvPlugin.getMetadata(resolvedLocalTable, {
        name: resolvedLocalTable,
      });
      mmkvPlugin.setMetadata(
        resolvedLocalTable,
        {
          ...currentMeta,
          pending,
          modified: Date.now(),
        },
        { name: resolvedLocalTable },
      );
    }
  }

  return true;
}

/**
 * Flushes pending remote mutations across all observables registered via
 * `persistSyncedObservable()`, ordered by `syncPriority` ascending so parent
 * foreign-key tables (`accounts`, `categories`) sync before dependents.
 */
export async function flushAllSyncedObservables(): Promise<boolean> {
  if (
    !isRealAuthenticatedBusinessId(businessProvider$.activeBusinessId.peek())
  ) {
    return false;
  }

  const ordered = Array.from(registeredSyncedObservables.values()).sort(
    (a, b) => a.syncPriority - b.syncPriority,
  );

  let firstError: unknown;
  const tableErrors: string[] = [];
  let flushedAny = false;

  for (const entry of ordered) {
    try {
      const binding = remoteSyncBindings.get(entry.obs$ as unknown as object);
      if (binding?.reconcileMissing && (await binding.reconcileMissing())) {
        flushedAny = true;
      }
      if (await retryPendingRemoteSync(entry.obs$)) {
        flushedAny = true;
      }
    } catch (err) {
      if (firstError === undefined) {
        firstError = err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      tableErrors.push(`${entry.local}: ${msg}`);
    }
  }

  if (tableErrors.length > 1) {
    const aggregateMessage = `Multiple remote sync tables failed: ${tableErrors.join(" | ")}`;
    recordDiagnostic({
      category: "sync",
      severity: "error",
      code: "SYNC_MULTI_TABLE_FAILURE",
      message: aggregateMessage,
    });
    throw new Error(aggregateMessage);
  }

  if (firstError !== undefined) {
    throw firstError;
  }
  return flushedAny;
}

/**
 * Pulls remote rows from Supabase into all observables registered via
 * `persistSyncedObservable()`, ordered by `syncPriority` ascending.
 * Used after sign-in / business context restoration because Legend-State v2's
 * built-in `sync()` runs only once per observable lifecycle.
 */
export async function pullAllSyncedObservables(): Promise<boolean> {
  if (
    !isRealAuthenticatedBusinessId(businessProvider$.activeBusinessId.peek())
  ) {
    return false;
  }

  const ordered = Array.from(registeredSyncedObservables.values()).sort(
    (a, b) => a.syncPriority - b.syncPriority,
  );

  let pulledAny = false;

  for (const entry of ordered) {
    const binding = remoteSyncBindings.get(entry.obs$ as unknown as object);
    const syncState = getObservablePersistState(entry.obs$);
    if (!binding?.plugin?.get || !syncState) continue;

    try {
      const remoteState = await binding.plugin.get({
        obs: entry.obs$,
        state: syncState,
        options: {},
        onChange: async () => {},
      });
      syncState.isLoaded.set(true);
      if (!remoteState?.byId) continue;

      const currentById = entry.obs$.peek()?.byId ?? {};
      const byIdObs = (
        entry.obs$ as unknown as {
          byId: Record<string, { set: (v: unknown) => void }>;
        }
      ).byId;

      batch(() => {
        for (const [id, row] of Object.entries(remoteState.byId)) {
          if (currentById[id] !== row) {
            binding.plugin.__suppressUpsert?.(id);
            byIdObs[id].set(row);
            pulledAny = true;
          }
        }
      });
    } catch {
      // Non-fatal: offline or unconfigured remote keeps local MMKV state intact
    }
  }

  return pulledAny;
}

/**
 * Counts unique queued offline records for `businessId` (defaulting to the
 * active authenticated business) across registered synced observables,
 * deduplicating field-level pending keys and ignoring foreign/pre-auth rows.
 */
export function countPendingRemoteChanges(options?: {
  businessId?: string | null;
  excludeTables?: readonly string[];
}): number {
  const businessId =
    options?.businessId !== undefined
      ? options.businessId
      : businessProvider$.activeBusinessId.peek();
  if (!isRealAuthenticatedBusinessId(businessId)) {
    return 0;
  }

  const excluded = new Set(options?.excludeTables ?? []);
  const mmkvEntry = mapPersistences.get(ObservablePersistMMKVv4);
  const mmkvPlugin = mmkvEntry?.persist as ObservablePersistMMKVv4 | undefined;
  let count = 0;

  for (const entry of registeredSyncedObservables.values()) {
    if (excluded.has(entry.local)) continue;

    const currentById = (entry.obs$.peek()?.byId ?? {}) as Record<
      string,
      Record<string, unknown>
    >;
    const pendingSources: Record<string, { p?: unknown; v?: unknown }>[] = [];

    const inMemory = getObservablePersistState(
      entry.obs$,
    )?.getPendingChanges?.() as
      | Record<string, { p?: unknown; v?: unknown }>
      | undefined;
    if (inMemory) pendingSources.push(inMemory);

    if (mmkvPlugin) {
      const metaPending = mmkvPlugin.getMetadata(entry.local, {
        name: entry.local,
      })?.pending as Record<string, { p?: unknown; v?: unknown }> | undefined;
      if (metaPending) pendingSources.push(metaPending);
    }

    try {
      const rawMeta = getMmkvStorage().getString(`${entry.local}__m`);
      if (rawMeta) {
        const parsed = JSON.parse(rawMeta) as {
          pending?: Record<string, { p?: unknown; v?: unknown }>;
        };
        if (parsed.pending) pendingSources.push(parsed.pending);
      }
    } catch {
      // Ignore malformed metadata JSON
    }

    const recordIds = new Set<string>();
    for (const source of pendingSources) {
      for (const [key, meta] of Object.entries(source)) {
        const parts = key.split("/").filter(Boolean);
        if (parts[0] !== "byId") continue;
        if (parts.length === 1) {
          if (meta?.v && typeof meta.v === "object") {
            for (const [rowId, rowVal] of Object.entries(
              meta.v as Record<string, Record<string, unknown> | undefined>,
            )) {
              const rowBizId =
                rowVal?.business_id ?? currentById[rowId]?.business_id;
              if (rowBizId === businessId) {
                recordIds.add(rowId);
              }
            }
          }
          continue;
        }
        const rowId = parts[1]!;
        const row = currentById[rowId];
        const prev = meta?.p as Record<string, unknown> | undefined;
        const rowBizId = row?.business_id ?? prev?.business_id;
        if (rowBizId === businessId) {
          recordIds.add(rowId);
        }
      }
    }
    count += recordIds.size;
  }
  return count;
}

/**
 * Flushes any queued offline remote mutations once (e.g. from Headless JS
 * background SMS execution or post-auth restore) without registering persistent
 * listeners.
 */
export async function flushPendingRemoteSync(
  flush: () => Promise<unknown> = flushAllSyncedObservables,
): Promise<void> {
  if (!isRealAuthenticatedBusinessId(businessProvider$.activeBusinessId.peek())) {
    return;
  }
  try {
    await flush();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    warnSyncDiagnostic({
      code: "SYNC_FLUSH_FAILED",
      error: err,
      ...(__DEV__ && process.env.JEST_WORKER_ID === undefined
        ? { consolePrefix: `[sync] flush_failed message=${msg}` }
        : {}),
    });
    // Headless background sync must never crash the task
  }
}
