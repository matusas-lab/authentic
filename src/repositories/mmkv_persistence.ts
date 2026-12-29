import {
  type Change,
  internal,
  type ObservablePersistLocal,
  type PersistMetadata,
  type PersistOptionsLocal,
  setAtPath,
} from "@legendapp/state";
import { type Configuration, createMMKV, type MMKV } from "react-native-mmkv";
import {
  configureDiagnosticStorage,
  recordDiagnostic,
  recordQuarantinedTable,
  registerQuarantinePurger,
} from "../utils/device_diagnostics";
import {
  createInMemoryMmkvStorage,
  type MmkvStorageLike,
} from "./mmkv_in_memory";

export { createInMemoryMmkvStorage, type MmkvStorageLike };

const { safeParse, safeStringify } = internal;

function cloneTableValue<T>(value: T): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  try {
    return safeParse(safeStringify(value)) as T;
  } catch {
    return value;
  }
}

function deleteAtPath(root: object, path: readonly string[]): void {
  if (path.length === 0) return;
  let current: unknown = root;
  for (let i = 0; i < path.length - 1; i += 1) {
    if (current === null || typeof current !== "object") return;
    current = (current as Record<string, unknown>)[path[i]];
  }
  if (current !== null && typeof current === "object") {
    delete (current as Record<string, unknown>)[path[path.length - 1]];
  }
}

const DEFAULT_STORAGE_ID = "obsPersist";
const DIAGNOSTICS_STORAGE_ID = "device-diagnostics";
const METADATA_SUFFIX = "__m";
const QUARANTINE_PREFIX = "__quarantine_";
const SYMBOL_DEFAULT = Symbol("defaultMmkvStorage");

export type MmkvFactory = (config?: Configuration) => MmkvStorageLike;

const defaultMmkvFactory: MmkvFactory = (
  config?: Configuration,
): MmkvStorageLike => createMMKV(config) as unknown as MMKV;

let activeMmkvFactory: MmkvFactory = defaultMmkvFactory;

const managedStorages = new Map<string, MmkvStorageLike>();
let pendingStorageOpenError: unknown = null;
let currentStorageEpoch = 0;

function invalidateCachedStorages(options?: { resetEpoch?: boolean }): void {
  managedStorages.clear();
  if (options?.resetEpoch) {
    currentStorageEpoch += 1;
  }
}

function openStorageWithTracking(config?: Configuration): MmkvStorageLike {
  const storageId = config?.id ?? DEFAULT_STORAGE_ID;
  try {
    return activeMmkvFactory(config);
  } catch (err) {
    if (pendingStorageOpenError === null) {
      pendingStorageOpenError = err;
    }
    recordDiagnostic({
      category: "storage_open",
      severity: "error",
      code: "MMKV_OPEN_FAILED",
      error: err,
      context: { storageId },
    });
    return createInMemoryMmkvStorage();
  }
}

/**
 * Returns a cached MMKV storage instance for `id`, backed by `activeMmkvFactory`
 * so Jest suites using `configureMmkvFactory` share one isolated in-memory store.
 */
export function getMmkvStorage(id: string = DEFAULT_STORAGE_ID): MmkvStorageLike {
  let storage = managedStorages.get(id);
  if (!storage) {
    storage = openStorageWithTracking({ id });
    managedStorages.set(id, storage);
  }
  return storage;
}

export function purgeQuarantinedTableBlobs(
  storageId: string = DEFAULT_STORAGE_ID,
): number {
  try {
    const storage = getMmkvStorage(storageId);
    const keys = storage.getAllKeys?.() ?? [];
    let removed = 0;
    for (const key of keys) {
      if (key.startsWith(QUARANTINE_PREFIX)) {
        storage.remove(key);
        removed += 1;
      }
    }
    return removed;
  } catch {
    return 0;
  }
}

/**
 * Verifies that MMKV storage can actually be opened without errors and binds
 * the Device Diagnostic Ring to persistent MMKV storage.
 * Re-probes the underlying factory on every call so "Retry Startup" recovers
 * after transient boot open errors (clearing fallback in-memory storages).
 */
export function verifyCoreStorageReady(): void {
  const probe = activeMmkvFactory({ id: DEFAULT_STORAGE_ID });

  if (pendingStorageOpenError !== null) {
    pendingStorageOpenError = null;
    invalidateCachedStorages({ resetEpoch: true });
  }
  managedStorages.set(DEFAULT_STORAGE_ID, probe);

  try {
    const diagStorage = getMmkvStorage(DIAGNOSTICS_STORAGE_ID);
    registerQuarantinePurger(() => purgeQuarantinedTableBlobs(DEFAULT_STORAGE_ID));
    configureDiagnosticStorage(diagStorage);
  } catch (err) {
    recordDiagnostic({
      category: "storage_open",
      severity: "warn",
      code: "DIAGNOSTIC_STORAGE_OPEN_FAILED",
      error: err,
    });
  }
}

/**
 * Reads a quarantined raw payload preserved when an MMKV table failed JSON parsing.
 */
export function getQuarantinedTableRaw(
  table: string,
  storageId: string = DEFAULT_STORAGE_ID,
): string | undefined {
  try {
    return getMmkvStorage(storageId).getString(`${QUARANTINE_PREFIX}${table}`);
  } catch {
    return undefined;
  }
}

/**
 * Overrides the MMKV instance factory (e.g. with an in-memory stand-in in Jest).
 */
export function configureMmkvFactory(factory: MmkvFactory): void {
  activeMmkvFactory = factory;
  invalidateCachedStorages();
  pendingStorageOpenError = null;
}

/**
 * Restores the default `react-native-mmkv` v4 `createMMKV` factory.
 */
export function resetMmkvFactory(): void {
  activeMmkvFactory = defaultMmkvFactory;
  invalidateCachedStorages();
  pendingStorageOpenError = null;
}

/**
 * Custom Legend-State v2 local persistence plugin for `react-native-mmkv` v4.
 * Uses `createMMKV()` and `.remove()` instead of Legend-State's built-in v3 plugin,
 * quarantines corrupt JSON blobs instead of silently erasing them, and records
 * storage open/write errors into the Device Diagnostic Ring.
 */
export class ObservablePersistMMKVv4 implements ObservablePersistLocal {
  private data: Record<string, unknown> = {};
  private storages = new Map<symbol | string, MmkvStorageLike>();
  private epoch = currentStorageEpoch;

  private syncEpoch(): void {
    if (this.epoch !== currentStorageEpoch) {
      this.data = {};
      this.storages.clear();
      this.epoch = currentStorageEpoch;
    }
  }

  getTable<T = unknown>(
    table: string,
    config: PersistOptionsLocal,
    init: object,
  ): T {
    this.syncEpoch();
    const storage = this.getStorage(config);
    if (this.data[table] === undefined) {
      let raw: string | undefined;
      try {
        raw = storage.getString(table);
      } catch (err) {
        recordDiagnostic({
          category: "storage_open",
          severity: "error",
          code: "MMKV_READ_FAILED",
          error: err,
          context: { table },
        });
        this.data[table] = cloneTableValue(init);
        return cloneTableValue(this.data[table]) as T;
      }

      if (!raw) {
        this.data[table] = cloneTableValue(init);
      } else {
        try {
          const parsed = safeParse(raw);
          if (
            parsed == null ||
            (typeof init === "object" &&
              init !== null &&
              typeof parsed !== "object")
          ) {
            throw new Error(
              `Parsed value for "${table}" had unexpected shape (${typeof parsed})`,
            );
          }
          this.data[table] = parsed;
        } catch (err) {
          this.quarantineCorruptTable(storage, table, raw, err);
          this.data[table] = cloneTableValue(init);
        }
      }
    }
    return cloneTableValue(this.data[table]) as T;
  }

  getMetadata(table: string, config: PersistOptionsLocal): PersistMetadata {
    return this.getTable<PersistMetadata>(
      `${table}${METADATA_SUFFIX}`,
      config,
      {},
    );
  }

  set(table: string, changes: Change[], config: PersistOptionsLocal): void {
    this.syncEpoch();
    if (!this.data[table]) {
      this.data[table] = {};
    }
    for (let i = 0; i < changes.length; i += 1) {
      const { path, valueAtPath, pathTypes } = changes[i];
      if (valueAtPath === undefined && path.length > 0) {
        deleteAtPath(this.data[table] as object, path);
      } else {
        this.data[table] = setAtPath(
          this.data[table] as object,
          path,
          pathTypes,
          cloneTableValue(valueAtPath),
        );
      }
    }
    this.save(table, config);
  }

  setMetadata(
    table: string,
    metadata: PersistMetadata,
    config: PersistOptionsLocal,
  ): void {
    this.syncEpoch();
    this.data[`${table}${METADATA_SUFFIX}`] = metadata;
    this.save(`${table}${METADATA_SUFFIX}`, config);
  }

  deleteTable(table: string, config: PersistOptionsLocal): void {
    this.syncEpoch();
    const storage = this.getStorage(config);
    delete this.data[table];
    try {
      storage.remove(table);
    } catch (err) {
      recordDiagnostic({
        category: "storage_write",
        severity: "error",
        code: "MMKV_DELETE_FAILED",
        error: err,
        context: { table },
      });
    }
  }

  deleteMetadata(table: string, config: PersistOptionsLocal): void {
    this.deleteTable(`${table}${METADATA_SUFFIX}`, config);
  }

  private quarantineCorruptTable(
    storage: MmkvStorageLike,
    table: string,
    raw: string,
    error: unknown,
  ): void {
    const reason = error instanceof Error ? error.message : String(error);
    if (__DEV__ && process.env.JEST_WORKER_ID === undefined) {
      console.error("[legend-state] MMKV v4 failed to parse", table, error);
    }
    try {
      const baseKey = `${QUARANTINE_PREFIX}${table}`;
      const existing = storage.getString(baseKey);
      if (existing === undefined || existing === raw) {
        storage.set(baseKey, raw);
      } else {
        // Keep the latest distinct second corrupt payload in a secondary slot without unbounded growth
        storage.set(`${baseKey}__prev`, existing);
        storage.set(baseKey, raw);
      }
    } catch {
      // Storage may be full; still preserve diagnostic metadata in ring
    }
    recordQuarantinedTable({
      table,
      quarantinedAt: new Date().toISOString(),
      byteLength: raw.length,
      preview: raw.slice(0, 160),
      reason,
    });
    recordDiagnostic({
      category: "storage_corruption",
      severity: "error",
      code: "MMKV_CORRUPT_TABLE",
      error,
      context: { table, byteLength: raw.length },
    });
  }

  private getStorage(config?: PersistOptionsLocal): MmkvStorageLike {
    const mmkvConfig = (config as { mmkv?: Configuration } | undefined)?.mmkv;
    if (mmkvConfig) {
      const key = JSON.stringify(mmkvConfig);
      let storage = this.storages.get(key);
      if (!storage) {
        storage = openStorageWithTracking(mmkvConfig);
        this.storages.set(key, storage);
      }
      return storage;
    }

    let defaultStorage = this.storages.get(SYMBOL_DEFAULT);
    if (!defaultStorage) {
      defaultStorage = openStorageWithTracking({ id: DEFAULT_STORAGE_ID });
      this.storages.set(SYMBOL_DEFAULT, defaultStorage);
    }
    return defaultStorage;
  }

  private save(table: string, config: PersistOptionsLocal): void {
    const storage = this.getStorage(config);
    const value = this.data[table];
    try {
      if (value !== undefined) {
        storage.set(table, safeStringify(value));
      } else {
        storage.remove(table);
      }
    } catch (err) {
      recordDiagnostic({
        category: "storage_write",
        severity: "error",
        code: "MMKV_WRITE_FAILED",
        error: err,
        context: { table },
      });
    }
  }
}
