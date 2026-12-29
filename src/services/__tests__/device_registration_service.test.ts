import * as ExpoDevice from "expo-device";
import { Platform } from "react-native";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../../models/business";
import {
  createDevice,
  type Device,
  type DeviceAssignmentInsert,
  type DeviceInsert,
  DEVICE_TYPES,
  type DeviceType,
  type DeviceUpdate,
} from "../../models/device";
import { businessProvider$ } from "../../providers/business_provider";
import {
  getActiveDeviceId,
  getPendingDeviceHeartbeat,
  getPendingDeviceRegistration,
  resetDeviceRepositoryForTests,
  type SecureStorePort,
} from "../../repositories/device_repository";
import {
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
} from "../../repositories/mmkv_persistence";
import {
  listDiagnostics,
  resetDiagnosticsForTests,
} from "../../utils/device_diagnostics";
import {
  buildDeviceRegistrationPayload,
  type DeviceRegistrationPort,
  flushPendingDeviceRegistrationAndHeartbeat,
  registerCurrentDevice,
  resetDeviceRegistrationServiceForTests,
  sendDeviceHeartbeat,
} from "../device_registration_service";

jest.mock("expo-device", () => ({
  deviceName: "Owner Pixel 8",
  osName: "Android",
  osVersion: "15",
  platformApiLevel: 35,
  brand: "Google",
  manufacturer: "Google",
  modelName: "Pixel 8",
  totalMemory: 8 * 1024 * 1024 * 1024,
  isDevice: true,
}));

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    expoConfig: { version: "1.4.0" },
  },
}));

function createFakeSecureStore(initialKey?: string): SecureStorePort {
  const store = new Map<string, string>();
  if (initialKey) {
    store.set("authentic_device_key_v1", initialKey);
  }
  return {
    getItemAsync: async (key) => store.get(key) ?? null,
    setItemAsync: async (key, value) => {
      store.set(key, value);
    },
  };
}

function createFakePort(overrides?: Partial<DeviceRegistrationPort>): {
  port: DeviceRegistrationPort;
  devices: Device[];
  assignments: DeviceAssignmentInsert[];
} {
  const devices: Device[] = [];
  const assignments: DeviceAssignmentInsert[] = [];

  const port: DeviceRegistrationPort = {
    getCurrentUserId: jest.fn(async () => "user-owner-1"),
    getActiveMemberId: jest.fn(async () => "member-owner-1"),
    findDeviceByKey: jest.fn(async (businessId: string, deviceKey: string) => {
      const found = devices.find(
        (d) => d.business_id === businessId && d.device_key === deviceKey,
      );
      return found ? { id: found.id } : null;
    }),
    insertDevice: jest.fn(async (payload: DeviceInsert) => {
      const row = createDevice({
        ...payload,
        id: payload.id ?? "device-uuid-1",
        device_type:
          (payload.device_type as DeviceType | undefined) ??
          DEVICE_TYPES.smsSource,
      });
      devices.push(row);
      return row;
    }),
    updateDevice: jest.fn(async (deviceId: string, patch: DeviceUpdate) => {
      const idx = devices.findIndex((d) => d.id === deviceId);
      if (idx < 0) throw new Error("Device not found");
      devices[idx] = { ...devices[idx], ...patch };
      return devices[idx];
    }),
    findActiveAssignment: jest.fn(
      async (businessId: string, deviceId: string, memberId: string) => {
        const found = assignments.find(
          (a) =>
            a.business_id === businessId &&
            a.device_id === deviceId &&
            a.member_id === memberId &&
            a.is_active !== false,
        );
        return found ? { id: found.id ?? "assign-1" } : null;
      },
    ),
    insertAssignment: jest.fn(async (payload: DeviceAssignmentInsert) => {
      assignments.push({ ...payload, id: payload.id ?? "assign-1" });
    }),
    updateHeartbeat: jest.fn(async (deviceId: string, lastSeenAt: string) => {
      const idx = devices.findIndex((d) => d.id === deviceId);
      if (idx >= 0) {
        devices[idx] = { ...devices[idx], last_seen_at: lastSeenAt };
      }
    }),
    ...overrides,
  };

  return { port, devices, assignments };
}

describe("device_registration_service (M4T8)", () => {
  const realBusinessId = "11111111-1111-4111-8111-111111111111";
  const realBranchId = "22222222-2222-4222-8222-222222222222";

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
    resetDeviceRegistrationServiceForTests();
    resetDiagnosticsForTests();
    businessProvider$.activeBusinessId.set(realBusinessId);
    businessProvider$.activeBranchId.set(realBranchId);
  });

  afterEach(() => {
    resetMmkvFactory();
  });

  it("maps getDeviceContextSummary() and Device.deviceName into the devices payload", () => {
    const payload = buildDeviceRegistrationPayload({
      businessId: realBusinessId,
      branchId: realBranchId,
      deviceKey: "dev-key-123",
      now: "2026-12-29T01:00:00.000Z",
    });

    expect(payload).toEqual({
      business_id: realBusinessId,
      branch_id: realBranchId,
      device_key: "dev-key-123",
      device_name: ExpoDevice.deviceName,
      device_type: DEVICE_TYPES.smsSource,
      platform: Platform.OS,
      os_version: "15",
      api_level: 35,
      app_version: "1.4.0",
      device_manufacturer: "Google",
      device_model: "Pixel 8",
      is_active: true,
      last_seen_at: "2026-12-29T01:00:00.000Z",
      registered_by_member_id: null,
      revoked_at: null,
    });
  });

  it("skips pre-auth business contexts", async () => {
    businessProvider$.activeBusinessId.set(DEFAULT_PREAUTH_BUSINESS_ID);
    const { port } = createFakePort();

    const result = await registerCurrentDevice({
      client: port,
      secureStore: createFakeSecureStore(),
    });

    expect(result).toEqual({
      status: "skipped",
      reason: "preauth_or_no_business",
    });
    expect(port.insertDevice).not.toHaveBeenCalled();
  });

  it("registers a new sms_source device and creates an active device_assignment idempotently", async () => {
    const { port, devices, assignments } = createFakePort();
    const secureStore = createFakeSecureStore("stable-key-1");

    const first = await registerCurrentDevice({
      client: port,
      secureStore,
      now: () => "2026-12-29T01:00:00.000Z",
    });

    expect(first).toEqual({
      status: "registered",
      deviceId: "device-uuid-1",
      deviceKey: "stable-key-1",
    });
    expect(devices).toHaveLength(1);
    expect(assignments).toHaveLength(1);
    expect(getActiveDeviceId(realBusinessId)).toBe("device-uuid-1");

    // Second registration updates the existing device without duplicating assignment
    const second = await registerCurrentDevice({
      client: port,
      secureStore,
      now: () => "2026-12-29T01:05:00.000Z",
    });

    expect(second.status).toBe("registered");
    expect(devices).toHaveLength(1);
    expect(devices[0].last_seen_at).toBe("2026-12-29T01:05:00.000Z");
    expect(assignments).toHaveLength(1);
    expect(port.updateDevice).toHaveBeenCalledTimes(1);
  });

  it("queues registration non-fatally when offline or failing and retries on flush", async () => {
    const { port, devices } = createFakePort({
      insertDevice: jest.fn().mockRejectedValueOnce(new Error("Network timeout")),
    });
    const secureStore = createFakeSecureStore("stable-key-offline");

    // 1. Offline before even hitting Supabase
    const offlineResult = await registerCurrentDevice({
      client: port,
      secureStore,
      isOnline: async () => false,
    });
    expect(offlineResult).toEqual({
      status: "queued_offline",
      deviceKey: "stable-key-offline",
    });
    expect(getPendingDeviceRegistration()?.business_id).toBe(realBusinessId);

    // 2. Online, but Supabase insert fails -> still non-fatal and stays queued
    await expect(
      flushPendingDeviceRegistrationAndHeartbeat({
        client: port,
        secureStore,
        isOnline: async () => true,
      }),
    ).resolves.toBeUndefined();
    expect(getPendingDeviceRegistration()).not.toBeNull();
    expect(
      listDiagnostics().some((d) => d.code === "DEVICE_REGISTRATION_FAILED"),
    ).toBe(true);

    // 3. Next flush succeeds with working insertDevice
    const workingPort = createFakePort();
    await flushPendingDeviceRegistrationAndHeartbeat({
      client: workingPort.port,
      secureStore,
      isOnline: async () => true,
    });

    expect(getPendingDeviceRegistration()).toBeNull();
    expect(getActiveDeviceId(realBusinessId)).toBe("device-uuid-1");
    expect(workingPort.devices).toHaveLength(1);
    expect(devices).toHaveLength(0);
  });

  it("sends throttled heartbeats, queues offline heartbeats, and flushes on reconnect", async () => {
    const { port, devices } = createFakePort();
    const secureStore = createFakeSecureStore("stable-key-hb");

    await registerCurrentDevice({
      client: port,
      secureStore,
      now: () => "2026-12-29T01:00:00.000Z",
    });

    // Throttled right after registration
    const throttled = await sendDeviceHeartbeat({
      client: port,
      secureStore,
      minIntervalMs: 60_000,
    });
    expect(throttled).toEqual({ status: "skipped", reason: "throttled" });

    // Offline forced heartbeat queues in MMKV
    const offlineHb = await sendDeviceHeartbeat({
      client: port,
      secureStore,
      force: true,
      isOnline: async () => false,
      now: () => "2026-12-29T01:10:00.000Z",
    });
    expect(offlineHb).toEqual({
      status: "queued_offline",
      deviceId: "device-uuid-1",
    });
    expect(getPendingDeviceHeartbeat()?.device_id).toBe("device-uuid-1");

    // Reconnect flush clears pending heartbeat and updates last_seen_at
    await flushPendingDeviceRegistrationAndHeartbeat({
      client: port,
      secureStore,
      isOnline: async () => true,
      now: () => "2026-12-29T01:11:00.000Z",
    });
    expect(getPendingDeviceHeartbeat()).toBeNull();
    expect(devices[0].last_seen_at).toBe("2026-12-29T01:11:00.000Z");
  });

  it("supports Milestone 5 cashier_terminal registrar and Post-MVP accountIds linking hooks", async () => {
    const { port } = createFakePort();
    const secureStore = createFakeSecureStore("cashier-key-1");
    const cashierRegistrar = jest.fn(async () => ({
      deviceId: "cashier-device-99",
    }));
    const onLinkAccounts = jest.fn(async () => {});

    const cashierResult = await registerCurrentDevice({
      deviceType: DEVICE_TYPES.cashierTerminal,
      accountIds: ["acc-1", "acc-2"],
      cashierRegistrar,
      secureStore,
    });

    expect(cashierResult).toEqual({
      status: "registered",
      deviceId: "cashier-device-99",
      deviceKey: "cashier-key-1",
    });
    expect(cashierRegistrar).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: realBusinessId,
        deviceKey: "cashier-key-1",
        accountIds: ["acc-1", "acc-2"],
        payload: expect.objectContaining({
          device_type: DEVICE_TYPES.cashierTerminal,
        }),
      }),
    );

    await registerCurrentDevice({
      client: port,
      secureStore: createFakeSecureStore("owner-key-2"),
      accountIds: ["acc-3"],
      onLinkAccounts,
    });
    expect(onLinkAccounts).toHaveBeenCalledWith({
      businessId: realBusinessId,
      deviceId: "device-uuid-1",
      accountIds: ["acc-3"],
    });
  });
});
