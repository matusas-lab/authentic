import { observable } from "@legendapp/state";
import { mapPersistences, persistObservable } from "@legendapp/state/persist";
import {
  clearQuarantinedTables,
  listDiagnostics,
  listQuarantinedTables,
  resetDiagnosticsForTests,
} from "../../utils/device_diagnostics";
import {
  ObservablePersistMMKVv4,
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  getQuarantinedTableRaw,
  resetMmkvFactory,
  verifyCoreStorageReady,
} from "../mmkv_persistence";

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe("ObservablePersistMMKVv4 & MMKV v4 adapters", () => {
  afterEach(() => {
    mapPersistences.delete(ObservablePersistMMKVv4);
    resetMmkvFactory();
    resetDiagnosticsForTests();
  });

  it("persists and rehydrates Legend-State observables synchronously using MMKV v4", async () => {
    const backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);

    const first$ = observable({ count: 0, label: "init" });
    persistObservable(first$, {
      local: "test_counter",
      pluginLocal: ObservablePersistMMKVv4,
    });

    first$.count.set(42);
    first$.label.set("updated");
    await flushMicrotasks();

    expect(backing.getString("test_counter")).toBeDefined();

    // Simulate fresh app boot by clearing Legend-State's plugin cache
    mapPersistences.delete(ObservablePersistMMKVv4);

    // Rehydrate a fresh observable from the same backing MMKV storage
    const second$ = observable({ count: 0, label: "init" });
    persistObservable(second$, {
      local: "test_counter",
      pluginLocal: ObservablePersistMMKVv4,
    });

    expect(second$.count.peek()).toBe(42);
    expect(second$.label.peek()).toBe("updated");
  });

  it("deletes persisted tables and metadata using MMKV v4 .remove()", () => {
    const backing = createInMemoryMmkvStorage();
    const removeSpy = jest.spyOn(backing, "remove");
    configureMmkvFactory(() => backing);

    const plugin = new ObservablePersistMMKVv4();
    plugin.set(
      "items",
      [{ path: ["a"], valueAtPath: 1, prevAtPath: undefined, pathTypes: ["object"] }],
      { name: "items" },
    );
    expect(backing.contains("items")).toBe(true);

    plugin.deleteTable("items", { name: "items" });
    expect(removeSpy).toHaveBeenCalledWith("items");
    expect(backing.contains("items")).toBe(false);
  });

  it("isolates getTable() snapshots from internal cache so queued writes cannot resurrect deleted keys", async () => {
    const backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);

    const obs$ = observable<{
      byId: Record<string, { id: string; name: string }>;
      activeId: string | null;
    }>({
      byId: {},
      activeId: null,
    });
    persistObservable(obs$, {
      local: "test_isolation",
      pluginLocal: ObservablePersistMMKVv4,
    });

    // Seed -> delete -> replace rapidly across a microtask boundary
    obs$.byId["dev"].set({ id: "dev", name: "Dev" });
    obs$.activeId.set("dev");
    await Promise.resolve();

    obs$.byId["dev"].delete();
    obs$.activeId.set(null);
    obs$.byId["real"].set({ id: "real", name: "Real" });
    obs$.activeId.set("real");
    await flushMicrotasks();

    expect(obs$.byId.peek()["dev"]).toBeUndefined();
    expect(obs$.byId.peek()["real"]).toEqual({ id: "real", name: "Real" });
    expect(obs$.activeId.peek()).toBe("real");

    const raw = backing.getString("test_isolation");
    expect(raw).toBeDefined();
    const persisted = JSON.parse(raw as string) as {
      byId: Record<string, unknown>;
      activeId: string | null;
    };
    expect("dev" in persisted.byId).toBe(false);
    expect(persisted.byId["real"]).toEqual({ id: "real", name: "Real" });
    expect(persisted.activeId).toBe("real");
  });

  it("returns independent clones from getTable() so external mutation cannot corrupt cached state", () => {
    const backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);

    const plugin = new ObservablePersistMMKVv4();
    const initial = { byId: { a: { id: "a" } } };
    const firstRead = plugin.getTable<typeof initial>(
      "cloned_table",
      { name: "cloned_table" },
      initial,
    );
    firstRead.byId["a"].id = "mutated";

    const secondRead = plugin.getTable<typeof initial>(
      "cloned_table",
      { name: "cloned_table" },
      initial,
    );
    expect(secondRead.byId["a"].id).toBe("a");
  });

  it("quarantines corrupt JSON tables instead of losing raw payloads and survives write errors", () => {
    const backing = createInMemoryMmkvStorage();
    const corruptPayload = '{"byId":{"tx-1":';
    backing.set("authentic_transactions", corruptPayload);
    configureMmkvFactory(() => backing);

    const plugin = new ObservablePersistMMKVv4();
    const hydrated = plugin.getTable<{ byId: Record<string, unknown> }>(
      "authentic_transactions",
      { name: "authentic_transactions" },
      { byId: {} },
    );

    expect(hydrated).toEqual({ byId: {} });
    expect(getQuarantinedTableRaw("authentic_transactions")).toBe(
      corruptPayload,
    );
    expect(listQuarantinedTables()).toHaveLength(1);
    expect(listQuarantinedTables()[0]?.table).toBe("authentic_transactions");
    expect(listDiagnostics()[0]?.code).toBe("MMKV_CORRUPT_TABLE");

    // Simulate full disk on write -> records MMKV_WRITE_FAILED without throwing
    jest.spyOn(backing, "set").mockImplementation(() => {
      throw new Error("ENOSPC: No space left on device");
    });
    expect(() =>
      plugin.set(
        "authentic_transactions",
        [
          {
            path: ["byId", "tx-2"],
            valueAtPath: { id: "tx-2" },
            prevAtPath: undefined,
            pathTypes: ["object", "object"],
          },
        ],
        { name: "authentic_transactions" },
      ),
    ).not.toThrow();
    expect(listDiagnostics()[0]?.code).toBe("MMKV_WRITE_FAILED");
  });

  it("records import-time MMKV open errors safely and surfaces them via verifyCoreStorageReady()", () => {
    configureMmkvFactory(() => {
      throw new Error("MMKV unavailable on read-only filesystem");
    });

    const plugin = new ObservablePersistMMKVv4();
    expect(() =>
      plugin.getTable("safe_fallback", { name: "safe_fallback" }, { byId: {} }),
    ).not.toThrow();
    expect(listDiagnostics()[0]?.code).toBe("MMKV_OPEN_FAILED");

    expect(() => verifyCoreStorageReady()).toThrow(
      "MMKV unavailable on read-only filesystem",
    );
  });

  it("recovers cleanly on verifyCoreStorageReady() retry after an initial import-time open failure", () => {
    let shouldFail = true;
    const backing = createInMemoryMmkvStorage();
    backing.set("persisted_after_retry", JSON.stringify({ restored: true }));

    configureMmkvFactory(() => {
      if (shouldFail) {
        throw new Error("MMKV temporarily locked during cold boot");
      }
      return backing;
    });

    const plugin = new ObservablePersistMMKVv4();
    const initial = plugin.getTable<{ restored: boolean }>(
      "persisted_after_retry",
      { name: "persisted_after_retry" },
      { restored: false },
    );
    expect(initial).toEqual({ restored: false });
    expect(listDiagnostics()[0]?.code).toBe("MMKV_OPEN_FAILED");

    expect(() => verifyCoreStorageReady()).toThrow(
      "MMKV temporarily locked during cold boot",
    );

    // Simulate retry after lock clears: storage rebinds, drops fallback cache, and hydrates real data
    shouldFail = false;
    expect(() => verifyCoreStorageReady()).not.toThrow();

    const recovered = plugin.getTable<{ restored: boolean }>(
      "persisted_after_retry",
      { name: "persisted_after_retry" },
      { restored: false },
    );
    expect(recovered).toEqual({ restored: true });
  });

  it("purges quarantined MMKV raw blobs when clearQuarantinedTables runs after storage binding", () => {
    const backing = createInMemoryMmkvStorage();
    backing.set("authentic_transactions", "{broken-json");
    configureMmkvFactory(() => backing);
    verifyCoreStorageReady();

    const plugin = new ObservablePersistMMKVv4();
    plugin.getTable("authentic_transactions", { name: "authentic_transactions" }, {});
    expect(getQuarantinedTableRaw("authentic_transactions")).toBe("{broken-json");

    clearQuarantinedTables();
    expect(listQuarantinedTables()).toHaveLength(0);
    expect(getQuarantinedTableRaw("authentic_transactions")).toBeUndefined();
  });
});
