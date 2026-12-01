import { observable } from "@legendapp/state";
import { mapPersistences, persistObservable } from "@legendapp/state/persist";
import {
  ObservablePersistMMKVv4,
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
} from "../mmkv_persistence";

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe("ObservablePersistMMKVv4 & MMKV v4 adapters", () => {
  afterEach(() => {
    mapPersistences.delete(ObservablePersistMMKVv4);
    resetMmkvFactory();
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
});
