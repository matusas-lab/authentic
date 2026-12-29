import {
  clearDeviceSessionState,
  DEVICE_KEY_STORAGE_KEY,
  getActiveDeviceId,
  getCachedDeviceKey,
  getOrCreateDeviceKey,
  getPendingDeviceHeartbeat,
  getPendingDeviceRegistration,
  resetDeviceRepositoryForTests,
  type SecureStorePort,
  setActiveDeviceId,
  setPendingDeviceHeartbeat,
  setPendingDeviceRegistration,
} from "../device_repository";
import {
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
} from "../mmkv_persistence";
import { DEVICE_TYPES } from "../../models/device";

function createMemorySecureStore(
  initial: Record<string, string> = {},
): SecureStorePort & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItemAsync: jest.fn(async (key: string) => data.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      data.set(key, value);
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      data.delete(key);
    }),
  };
}

describe("device_repository (M4T8)", () => {
  beforeEach(() => {
    const storages = new Map<string, ReturnType<typeof createInMemoryMmkvStorage>>();
    configureMmkvFactory((config) => {
      const id = config?.id ?? "default";
      let store = storages.get(id);
      if (!store) {
        store = createInMemoryMmkvStorage();
        storages.set(id, store);
      }
      return store;
    });
    resetDeviceRepositoryForTests();
  });

  afterEach(() => {
    resetMmkvFactory();
  });

  it("generates a stable UUID device_key once and returns it idempotently from SecureStore", async () => {
    const secureStore = createMemorySecureStore();

    const first = await getOrCreateDeviceKey({ secureStore });
    const second = await getOrCreateDeviceKey({ secureStore });

    expect(first).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(second).toBe(first);
    expect(secureStore.data.get(DEVICE_KEY_STORAGE_KEY)).toBe(first);
    expect(getCachedDeviceKey()).toBe(first);
  });

  it("falls back to MMKV when SecureStore throws and backfills SecureStore when it recovers", async () => {
    const failingStore: SecureStorePort = {
      getItemAsync: jest.fn().mockRejectedValue(new Error("Keystore locked")),
      setItemAsync: jest.fn().mockRejectedValue(new Error("Keystore locked")),
    };

    const keyFromMmkv = await getOrCreateDeviceKey({ secureStore: failingStore });
    expect(getCachedDeviceKey()).toBe(keyFromMmkv);

    const recoveredStore = createMemorySecureStore();
    const keyAfterRecovery = await getOrCreateDeviceKey({
      secureStore: recoveredStore,
    });

    expect(keyAfterRecovery).toBe(keyFromMmkv);
    expect(recoveredStore.data.get(DEVICE_KEY_STORAGE_KEY)).toBe(keyFromMmkv);
  });

  it("persists business-scoped active_device_id and pending queues, clearing session state without losing device_key", async () => {
    const secureStore = createMemorySecureStore();
    const deviceKey = await getOrCreateDeviceKey({ secureStore });

    setActiveDeviceId("dev-1", "biz-1");
    setActiveDeviceId("dev-2", "biz-2");
    setPendingDeviceRegistration({
      business_id: "biz-1",
      branch_id: "branch-1",
      device_type: DEVICE_TYPES.smsSource,
      queued_at: "2026-12-29T00:00:00.000Z",
    });
    setPendingDeviceHeartbeat({
      business_id: "biz-1",
      device_id: "dev-1",
      last_seen_at: "2026-12-29T00:05:00.000Z",
    });

    expect(getActiveDeviceId("biz-1")).toBe("dev-1");
    expect(getActiveDeviceId("biz-2")).toBe("dev-2");
    expect(getPendingDeviceRegistration()?.business_id).toBe("biz-1");
    expect(getPendingDeviceHeartbeat()?.device_id).toBe("dev-1");

    clearDeviceSessionState();

    expect(getActiveDeviceId("biz-1")).toBeNull();
    expect(getActiveDeviceId("biz-2")).toBeNull();
    expect(getPendingDeviceRegistration()).toBeNull();
    expect(getPendingDeviceHeartbeat()).toBeNull();
    expect(getCachedDeviceKey()).toBe(deviceKey);
  });
});
