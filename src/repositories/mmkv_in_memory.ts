export interface MmkvStorageLike {
  getString: (key: string) => string | undefined;
  set: (key: string, value: boolean | string | number | ArrayBuffer) => void;
  remove: (key: string) => boolean;
  contains: (key: string) => boolean;
  getAllKeys: () => string[];
  clearAll: () => void;
}

/**
 * Creates a synchronous in-memory MMKV v4 stand-in for Jest and local tests.
 */
export function createInMemoryMmkvStorage(): MmkvStorageLike {
  const store = new Map<string, string>();

  return {
    getString(key: string): string | undefined {
      return store.get(key);
    },
    set(key: string, value: boolean | string | number | ArrayBuffer): void {
      if (value instanceof ArrayBuffer) {
        store.set(key, String(value.byteLength));
        return;
      }
      store.set(key, String(value));
    },
    remove(key: string): boolean {
      return store.delete(key);
    },
    contains(key: string): boolean {
      return store.has(key);
    },
    getAllKeys(): string[] {
      return Array.from(store.keys());
    },
    clearAll(): void {
      store.clear();
    },
  };
}
