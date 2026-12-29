import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { generateUuidV4 } from "../models/_id";
import type { DeviceType } from "../models/device";
import { getMmkvStorage, type MmkvStorageLike } from "./mmkv_persistence";

const DEVICE_STORAGE_ID = "device-registration";
export const DEVICE_KEY_STORAGE_KEY = "authentic_device_key_v1";
const ACTIVE_DEVICE_IDS_KEY = "authentic_active_device_ids_v1";
const ACTIVE_DEVICE_ID_KEY = "authentic_active_device_id_v1";
const PENDING_REGISTRATION_KEY = "authentic_pending_device_registration_v1";
const PENDING_HEARTBEAT_KEY = "authentic_pending_device_heartbeat_v1";

export interface SecureStorePort {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync?: (key: string) => Promise<void>;
}

export interface PendingDeviceRegistration {
  business_id: string;
  branch_id: string | null;
  device_type: DeviceType;
  account_ids?: readonly string[];
  queued_at: string;
}

export interface PendingDeviceHeartbeat {
  business_id: string;
  device_id: string | null;
  last_seen_at: string;
}

const defaultSecureStorePort: SecureStorePort = {
  getItemAsync: async (key: string) => {
    if (Platform.OS === "web") return null;
    return SecureStore.getItemAsync(key);
  },
  setItemAsync: async (key: string, value: string) => {
    if (Platform.OS === "web") return;
    await SecureStore.setItemAsync(key, value);
  },
  deleteItemAsync: async (key: string) => {
    if (Platform.OS === "web") return;
    await SecureStore.deleteItemAsync(key);
  },
};

function getDeviceStorage(): MmkvStorageLike {
  return getMmkvStorage(DEVICE_STORAGE_ID);
}

function readJson<T>(key: string): T | null {
  try {
    const raw = getDeviceStorage().getString(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown | null): void {
  const storage = getDeviceStorage();
  if (value === null) {
    storage.remove(key);
    return;
  }
  storage.set(key, JSON.stringify(value));
}

let inFlightDeviceKeyPromise: Promise<string> | null = null;

/**
 * Returns a stable installation-scoped `device_key`, reading from
 * `expo-secure-store` first and falling back to MMKV v4 if SecureStore
 * is unavailable (e.g. web, tests, or Android keystore failure).
 */
export async function getOrCreateDeviceKey(options?: {
  secureStore?: SecureStorePort;
}): Promise<string> {
  if (options?.secureStore) {
    return resolveOrCreateDeviceKey(options.secureStore);
  }
  if (!inFlightDeviceKeyPromise) {
    inFlightDeviceKeyPromise = resolveOrCreateDeviceKey(
      defaultSecureStorePort,
    ).finally(() => {
      inFlightDeviceKeyPromise = null;
    });
  }
  return inFlightDeviceKeyPromise;
}

async function resolveOrCreateDeviceKey(
  secureStore: SecureStorePort,
): Promise<string> {
  const storage = getDeviceStorage();
  const mmkvKey = storage.getString(DEVICE_KEY_STORAGE_KEY)?.trim() || null;

  try {
    const secureKey = (await secureStore.getItemAsync(DEVICE_KEY_STORAGE_KEY))?.trim() || null;
    if (secureKey) {
      if (mmkvKey !== secureKey) {
        storage.set(DEVICE_KEY_STORAGE_KEY, secureKey);
      }
      return secureKey;
    }
  } catch {
    // Fall back to MMKV when SecureStore is unavailable
  }

  if (mmkvKey) {
    try {
      await secureStore.setItemAsync(DEVICE_KEY_STORAGE_KEY, mmkvKey);
    } catch {
      // Non-fatal: MMKV remains the durable fallback
    }
    return mmkvKey;
  }

  const generated = generateUuidV4();
  storage.set(DEVICE_KEY_STORAGE_KEY, generated);
  try {
    await secureStore.setItemAsync(DEVICE_KEY_STORAGE_KEY, generated);
  } catch {
    // Non-fatal: MMKV holds the generated key
  }
  return generated;
}

export function getCachedDeviceKey(): string | null {
  return getDeviceStorage().getString(DEVICE_KEY_STORAGE_KEY)?.trim() || null;
}

export function getActiveDeviceId(businessId?: string | null): string | null {
  const storage = getDeviceStorage();
  if (businessId) {
    const byBusiness = readJson<Record<string, string>>(ACTIVE_DEVICE_IDS_KEY);
    const scoped = byBusiness?.[businessId]?.trim();
    if (scoped) return scoped;
  }
  return storage.getString(ACTIVE_DEVICE_ID_KEY)?.trim() || null;
}

export function setActiveDeviceId(
  deviceId: string | null,
  businessId?: string | null,
): void {
  const storage = getDeviceStorage();
  if (businessId) {
    const byBusiness =
      readJson<Record<string, string>>(ACTIVE_DEVICE_IDS_KEY) ?? {};
    if (deviceId) {
      byBusiness[businessId] = deviceId;
    } else {
      delete byBusiness[businessId];
    }
    writeJson(
      ACTIVE_DEVICE_IDS_KEY,
      Object.keys(byBusiness).length > 0 ? byBusiness : null,
    );
  }

  if (deviceId) {
    storage.set(ACTIVE_DEVICE_ID_KEY, deviceId);
  } else {
    storage.remove(ACTIVE_DEVICE_ID_KEY);
  }
}

export function getPendingDeviceRegistration(): PendingDeviceRegistration | null {
  return readJson<PendingDeviceRegistration>(PENDING_REGISTRATION_KEY);
}

export function setPendingDeviceRegistration(
  pending: PendingDeviceRegistration | null,
): void {
  writeJson(PENDING_REGISTRATION_KEY, pending);
}

export function getPendingDeviceHeartbeat(): PendingDeviceHeartbeat | null {
  return readJson<PendingDeviceHeartbeat>(PENDING_HEARTBEAT_KEY);
}

export function setPendingDeviceHeartbeat(
  pending: PendingDeviceHeartbeat | null,
): void {
  writeJson(PENDING_HEARTBEAT_KEY, pending);
}

/**
 * Clears session-scoped device state (active device id & pending queues) on sign-out
 * while preserving the physical `device_key`.
 */
export function clearDeviceSessionState(): void {
  const storage = getDeviceStorage();
  storage.remove(ACTIVE_DEVICE_ID_KEY);
  storage.remove(ACTIVE_DEVICE_IDS_KEY);
  storage.remove(PENDING_REGISTRATION_KEY);
  storage.remove(PENDING_HEARTBEAT_KEY);
}

export function resetDeviceRepositoryForTests(): void {
  inFlightDeviceKeyPromise = null;
  const storage = getDeviceStorage();
  storage.remove(DEVICE_KEY_STORAGE_KEY);
  clearDeviceSessionState();
}
