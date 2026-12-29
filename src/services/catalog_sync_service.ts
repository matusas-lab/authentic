/**
 * Client-Read-Only Incremental Catalog Synchronization Service
 *
 * Syncs `banks` and `sms_patterns` from Supabase into MMKV v4 using
 * `updated_at > last_synced_at` cursors, in-flight deduplication, bounded
 * request timeouts, and per-row Zod + `new RegExp` validation so malformed
 * remote rows never crash or wipe valid cached catalogs.
 */

import * as Network from "expo-network";
import {
  type Bank,
  bankSchema,
  parseBankFromJson,
  remoteBankRowSchema,
} from "../models/bank";
import { formatZodIssues } from "../models/catalog_schemas.mjs";
import {
  type SmsPattern,
  parseSmsPattern,
  remoteSmsPatternRowSchema,
} from "../models/sms_pattern";
import { catalogSyncStatus$ } from "../providers/catalog_sync_provider";
import {
  type MmkvStorageLike,
  getMmkvStorage,
} from "../repositories/mmkv_persistence";
import {
  type SupabaseRemoteClientLike,
  resolveSupabaseRemoteClient,
} from "../repositories/supabase_remote_plugin";
import { recordDiagnostic } from "../utils/device_diagnostics";
import {
  BANK_CONFIG_STORAGE_ID,
  getCachedBanksRaw,
  loadAssetBanks,
  normalizeKnownBankAliases,
  saveBanks,
} from "./bank_config_service";
import {
  isNetworkOnline,
  raceWithAbortTimeout,
  warnSyncDiagnostic,
} from "./network_service";
import {
  SMS_CONFIG_STORAGE_ID,
  getCachedPatternsRawSync,
  getPatterns,
  mergeRemoteSmsPatterns,
  savePatterns,
} from "./sms_config_services";

const BANKS_CURSOR_KEY = "banks_last_synced_at";
const PATTERNS_CURSOR_KEY = "sms_patterns_last_synced_at";
const DEFAULT_CATALOG_SYNC_TIMEOUT_MS = 15_000;

export interface CatalogSyncOptions {
  client?: SupabaseRemoteClientLike;
  forceFull?: boolean;
  timeoutMs?: number;
  checkConnectivity?: () => Promise<boolean>;
}

export interface CatalogSyncResult {
  banksUpdated: number;
  patternsUpdated: number;
  banksSkipped: number;
  patternsSkipped: number;
  skippedOfflineOrUnconfigured: boolean;
  banksError: string | null;
  patternsError: string | null;
  hasError: boolean;
}

export interface CatalogSyncCursors {
  banksLastSyncedAt: string | null;
  patternsLastSyncedAt: string | null;
}

let _catalogSyncInFlight: Promise<CatalogSyncResult> | null = null;

function getBanksStorage() {
  return getMmkvStorage(BANK_CONFIG_STORAGE_ID);
}

function getPatternsStorage() {
  return getMmkvStorage(SMS_CONFIG_STORAGE_ID);
}

function safeReadCursor(storage: MmkvStorageLike, key: string): string | null {
  try {
    return storage.getString(key) ?? null;
  } catch (err) {
    recordDiagnostic({
      category: "storage_open",
      severity: "warn",
      code: "CATALOG_CURSOR_READ_FAILED",
      error: err,
      context: { key },
    });
    return null;
  }
}

function safeWriteCursor(
  storage: MmkvStorageLike,
  key: string,
  value: string,
): void {
  try {
    storage.set(key, value);
  } catch (err) {
    recordDiagnostic({
      category: "storage_write",
      severity: "warn",
      code: "CATALOG_CURSOR_WRITE_FAILED",
      error: err,
      context: { key },
    });
  }
}

export function getCatalogSyncCursors(): CatalogSyncCursors {
  return {
    banksLastSyncedAt: safeReadCursor(getBanksStorage(), BANKS_CURSOR_KEY),
    patternsLastSyncedAt: safeReadCursor(
      getPatternsStorage(),
      PATTERNS_CURSOR_KEY,
    ),
  };
}

export function resetCatalogSyncStateForTests(): void {
  _catalogSyncInFlight = null;
  try {
    getBanksStorage().remove(BANKS_CURSOR_KEY);
    getPatternsStorage().remove(PATTERNS_CURSOR_KEY);
  } catch {
    // Ignore cleanup errors in tests
  }
  catalogSyncStatus$.set({
    status: "idle",
    lastSyncedAt: null,
    lastError: null,
    banksError: null,
    patternsError: null,
  });
}

function logCatalogWarning(code: string, message: string): void {
  warnSyncDiagnostic({
    code,
    message,
    consolePrefix: "[catalog-sync]",
  });
}

function maxIsoTimestamp(
  current: string | null,
  candidate: string | undefined,
): string | null {
  if (!candidate) return current;
  if (!current) return candidate;
  const candidateMs = Date.parse(candidate);
  const currentMs = Date.parse(current);
  if (!Number.isNaN(candidateMs) && !Number.isNaN(currentMs)) {
    if (candidateMs !== currentMs) {
      return candidateMs > currentMs ? candidate : current;
    }
  }
  return candidate > current ? candidate : current;
}

async function fetchIncrementalTable(
  client: SupabaseRemoteClientLike,
  table: "banks" | "sms_patterns",
  lastSyncedAt: string | null,
  timeoutMs: number,
): Promise<{ rows: Record<string, unknown>[] | null; errorMessage?: string }> {
  try {
    const outcome = await raceWithAbortTimeout({
      timeoutMs,
      timeoutMessage: `Catalog sync for "${table}" timed out (${timeoutMs}ms)`,
      run: (signal) => {
        let query = client.from(table).select("*");
        if (lastSyncedAt && typeof query.gt === "function") {
          query = query.gt("updated_at", lastSyncedAt);
        }
        if (typeof query.order === "function") {
          query = query.order("updated_at", { ascending: true });
        }
        if (typeof query.abortSignal === "function") {
          query = query.abortSignal(signal);
        }
        return query;
      },
    });
    if (outcome.error) {
      return { rows: null, errorMessage: outcome.error.message };
    }
    return {
      rows: Array.isArray(outcome.data)
        ? (outcome.data as Record<string, unknown>[])
        : [],
    };
  } catch (err) {
    return {
      rows: null,
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

async function syncTableIncremental<T>(params: {
  client: SupabaseRemoteClientLike;
  storage: MmkvStorageLike;
  cursorKey: string;
  table: "banks" | "sms_patterns";
  forceFull: boolean;
  timeoutMs: number;
  validateAndParse: (
    rawRow: Record<string, unknown>,
  ) => { ok: true; item: T; updatedAt: string } | { ok: false; reason: string };
  mergeAndSave: (validItems: T[]) => Promise<void>;
}): Promise<{ updated: number; skipped: number; errorMessage: string | null }> {
  const cursor = params.forceFull
    ? null
    : safeReadCursor(params.storage, params.cursorKey);
  const { rows, errorMessage } = await fetchIncrementalTable(
    params.client,
    params.table,
    cursor,
    params.timeoutMs,
  );

  if (rows === null) {
    const resolvedErr = errorMessage ?? `${params.table} fetch returned null`;
    logCatalogWarning(
      "CATALOG_FETCH_FAILED",
      `${params.table} fetch failed: ${resolvedErr}`,
    );
    return { updated: 0, skipped: 0, errorMessage: resolvedErr };
  }

  const validItems: T[] = [];
  let skipped = 0;
  let nextCursor = cursor;

  rows.forEach((rawRow, idx) => {
    const parsed = params.validateAndParse(rawRow);
    if (!parsed.ok) {
      skipped += 1;
      logCatalogWarning(
        "CATALOG_ROW_MALFORMED",
        `Skipping malformed ${params.table} row #${idx}: ${parsed.reason}`,
      );
      return;
    }
    validItems.push(parsed.item);
    nextCursor = maxIsoTimestamp(nextCursor, parsed.updatedAt);
  });

  if (validItems.length > 0) {
    try {
      await params.mergeAndSave(validItems);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logCatalogWarning(
        "CATALOG_SAVE_FAILED",
        `Failed saving ${params.table}: ${msg}`,
      );
      return { updated: 0, skipped, errorMessage: msg };
    }
  }

  if (nextCursor && nextCursor !== cursor) {
    safeWriteCursor(params.storage, params.cursorKey, nextCursor);
  }

  return { updated: validItems.length, skipped, errorMessage: null };
}

function validateRemoteBankRow(
  rawRow: Record<string, unknown>,
): { ok: true; item: Bank; updatedAt: string } | { ok: false; reason: string } {
  const rawCheck = remoteBankRowSchema.safeParse(rawRow);
  if (!rawCheck.success) {
    return {
      ok: false,
      reason: formatZodIssues(rawCheck.error.issues),
    };
  }
  const parsed = parseBankFromJson(rawCheck.data);
  const canonicalCheck = bankSchema.safeParse(parsed);
  if (!canonicalCheck.success) {
    return {
      ok: false,
      reason: formatZodIssues(canonicalCheck.error.issues),
    };
  }
  return {
    ok: true,
    item: canonicalCheck.data,
    updatedAt: canonicalCheck.data.updated_at,
  };
}

function validateRemotePatternRow(
  rawRow: Record<string, unknown>,
):
  | { ok: true; item: SmsPattern; updatedAt: string }
  | { ok: false; reason: string } {
  const check = remoteSmsPatternRowSchema.safeParse(rawRow);
  if (!check.success) {
    return {
      ok: false,
      reason: formatZodIssues(check.error.issues),
    };
  }
  return {
    ok: true,
    item: parseSmsPattern(check.data),
    updatedAt: check.data.updated_at,
  };
}

async function runCatalogSync(
  options?: CatalogSyncOptions,
): Promise<CatalogSyncResult> {
  const { client, configured, isOverride } = resolveSupabaseRemoteClient(
    options?.client,
  );
  if (!configured) {
    return {
      banksUpdated: 0,
      patternsUpdated: 0,
      banksSkipped: 0,
      patternsSkipped: 0,
      skippedOfflineOrUnconfigured: true,
      banksError: null,
      patternsError: null,
      hasError: false,
    };
  }

  const checkConnectivity =
    options?.checkConnectivity ??
    (isOverride
      ? undefined
      : async () => isNetworkOnline(await Network.getNetworkStateAsync()));
  if (checkConnectivity) {
    const online = await checkConnectivity();
    if (!online) {
      return {
        banksUpdated: 0,
        patternsUpdated: 0,
        banksSkipped: 0,
        patternsSkipped: 0,
        skippedOfflineOrUnconfigured: true,
        banksError: null,
        patternsError: null,
        hasError: false,
      };
    }
  }

  catalogSyncStatus$.status.set("syncing");
  const forceFull = options?.forceFull ?? false;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_CATALOG_SYNC_TIMEOUT_MS;

  const [banksResult, patternsResult] = await Promise.all([
    syncTableIncremental<Bank>({
      client,
      storage: getBanksStorage(),
      cursorKey: BANKS_CURSOR_KEY,
      table: "banks",
      forceFull,
      timeoutMs,
      validateAndParse: validateRemoteBankRow,
      mergeAndSave: async (validBanks) => {
        const existing = getCachedBanksRaw();
        const base = existing.length > 0 ? existing : await loadAssetBanks();
        const byId = new Map<number, Bank>();
        for (const bank of base) {
          byId.set(bank.id, bank);
        }
        for (const bank of validBanks) {
          byId.set(bank.id, bank);
        }
        await saveBanks(normalizeKnownBankAliases(Array.from(byId.values())));
      },
    }),
    syncTableIncremental<SmsPattern>({
      client,
      storage: getPatternsStorage(),
      cursorKey: PATTERNS_CURSOR_KEY,
      table: "sms_patterns",
      forceFull,
      timeoutMs,
      validateAndParse: validateRemotePatternRow,
      mergeAndSave: async (validPatterns) => {
        const existing = getCachedPatternsRawSync();
        const base = existing.length > 0 ? existing : await getPatterns(false);
        await savePatterns(mergeRemoteSmsPatterns(base, validPatterns));
      },
    }),
  ]);

  const hasError =
    banksResult.errorMessage !== null || patternsResult.errorMessage !== null;
  const combinedError =
    [
      banksResult.errorMessage ? `banks: ${banksResult.errorMessage}` : null,
      patternsResult.errorMessage
        ? `sms_patterns: ${patternsResult.errorMessage}`
        : null,
    ]
      .filter(Boolean)
      .join("; ") || null;

  catalogSyncStatus$.set({
    status: hasError ? "error" : "idle",
    lastSyncedAt: hasError
      ? catalogSyncStatus$.lastSyncedAt.peek()
      : new Date().toISOString(),
    lastError: combinedError,
    banksError: banksResult.errorMessage,
    patternsError: patternsResult.errorMessage,
  });

  return {
    banksUpdated: banksResult.updated,
    patternsUpdated: patternsResult.updated,
    banksSkipped: banksResult.skipped,
    patternsSkipped: patternsResult.skipped,
    skippedOfflineOrUnconfigured: false,
    banksError: banksResult.errorMessage,
    patternsError: patternsResult.errorMessage,
    hasError,
  };
}

/**
 * Synchronizes `banks` and `sms_patterns` incrementally from Supabase into
 * MMKV v4, deduplicating concurrent in-flight requests.
 */
export function syncCatalogs(
  options?: CatalogSyncOptions,
): Promise<CatalogSyncResult> {
  if (_catalogSyncInFlight !== null) {
    return _catalogSyncInFlight;
  }

  const promise = runCatalogSync(options).finally(() => {
    if (_catalogSyncInFlight === promise) {
      _catalogSyncInFlight = null;
    }
  });

  _catalogSyncInFlight = promise;
  return promise;
}
