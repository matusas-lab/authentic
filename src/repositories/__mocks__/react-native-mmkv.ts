import type { Configuration } from "react-native-mmkv";
import {
  createInMemoryMmkvStorage,
  type MmkvStorageLike,
} from "../mmkv_in_memory";

const instances = new Map<string, MmkvStorageLike>();

export function createMMKV(config?: Configuration): MmkvStorageLike {
  const id = config?.id ?? "mmkv.default";
  let instance = instances.get(id);
  if (!instance) {
    instance = createInMemoryMmkvStorage();
    instances.set(id, instance);
  }
  return instance;
}
