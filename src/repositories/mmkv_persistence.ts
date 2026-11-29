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
  createInMemoryMmkvStorage,
  type MmkvStorageLike,
} from "./mmkv_in_memory";

export { createInMemoryMmkvStorage, type MmkvStorageLike };

const { safeParse, safeStringify } = internal;

const DEFAULT_STORAGE_ID = "obsPersist";
const METADATA_SUFFIX = "__m";
const SYMBOL_DEFAULT = Symbol("defaultMmkvStorage");

export type MmkvFactory = (config?: Configuration) => MmkvStorageLike;

let activeMmkvFactory: MmkvFactory = (config?: Configuration): MmkvStorageLike =>
  createMMKV(config) as unknown as MMKV;

const managedStorages = new Map<string, MmkvStorageLike>();

/**
 * Returns a cached MMKV storage instance for `id`, backed by `activeMmkvFactory`
 * so Jest suites using `configureMmkvFactory` share one isolated in-memory store.
 */
export function getMmkvStorage(id: string = DEFAULT_STORAGE_ID): MmkvStorageLike {
  let storage = managedStorages.get(id);
  if (!storage) {
    storage = activeMmkvFactory({ id });
    managedStorages.set(id, storage);
  }
  return storage;
}

/**
 * Overrides the MMKV instance factory (e.g. with an in-memory stand-in in Jest).
 */
export function configureMmkvFactory(factory: MmkvFactory): void {
  activeMmkvFactory = factory;
  managedStorages.clear();
}

/**
 * Restores the default `react-native-mmkv` v4 `createMMKV` factory.
 */
export function resetMmkvFactory(): void {
  activeMmkvFactory = (config?: Configuration): MmkvStorageLike =>
    createMMKV(config) as unknown as MMKV;
  managedStorages.clear();
}

/**
 * Custom Legend-State v2 local persistence plugin for `react-native-mmkv` v4.
 * Uses `createMMKV()` and `.remove()` instead of Legend-State's built-in v3 plugin.
 */
export class ObservablePersistMMKVv4 implements ObservablePersistLocal {
  private data: Record<string, unknown> = {};
  private storages = new Map<symbol | string, MmkvStorageLike>();

  getTable<T = unknown>(
    table: string,
    config: PersistOptionsLocal,
    init: object,
  ): T {
    const storage = this.getStorage(config);
    if (this.data[table] === undefined) {
      try {
        const raw = storage.getString(table);
        this.data[table] = raw ? safeParse(raw) : init;
      } catch (err) {
        console.error("[legend-state] MMKV v4 failed to parse", table, err);
        this.data[table] = init;
      }
    }
    return this.data[table] as T;
  }

  getMetadata(table: string, config: PersistOptionsLocal): PersistMetadata {
    return this.getTable<PersistMetadata>(
      `${table}${METADATA_SUFFIX}`,
      config,
      {},
    );
  }

  set(table: string, changes: Change[], config: PersistOptionsLocal): void {
    if (!this.data[table]) {
      this.data[table] = {};
    }
    for (let i = 0; i < changes.length; i += 1) {
      const { path, valueAtPath, pathTypes } = changes[i];
      this.data[table] = setAtPath(
        this.data[table] as object,
        path,
        pathTypes,
        valueAtPath,
      );
    }
    this.save(table, config);
  }

  setMetadata(
    table: string,
    metadata: PersistMetadata,
    config: PersistOptionsLocal,
  ): void {
    this.data[`${table}${METADATA_SUFFIX}`] = metadata;
    this.save(`${table}${METADATA_SUFFIX}`, config);
  }

  deleteTable(table: string, config: PersistOptionsLocal): void {
    const storage = this.getStorage(config);
    delete this.data[table];
    storage.remove(table);
  }

  deleteMetadata(table: string, config: PersistOptionsLocal): void {
    this.deleteTable(`${table}${METADATA_SUFFIX}`, config);
  }

  private getStorage(config?: PersistOptionsLocal): MmkvStorageLike {
    const mmkvConfig = (config as { mmkv?: Configuration } | undefined)?.mmkv;
    if (mmkvConfig) {
      const key = JSON.stringify(mmkvConfig);
      let storage = this.storages.get(key);
      if (!storage) {
        storage = activeMmkvFactory(mmkvConfig);
        this.storages.set(key, storage);
      }
      return storage;
    }

    let defaultStorage = this.storages.get(SYMBOL_DEFAULT);
    if (!defaultStorage) {
      defaultStorage = activeMmkvFactory({ id: DEFAULT_STORAGE_ID });
      this.storages.set(SYMBOL_DEFAULT, defaultStorage);
    }
    return defaultStorage;
  }

  private save(table: string, config: PersistOptionsLocal): void {
    const storage = this.getStorage(config);
    const value = this.data[table];
    if (value !== undefined) {
      storage.set(table, safeStringify(value));
    } else {
      storage.remove(table);
    }
  }
}
