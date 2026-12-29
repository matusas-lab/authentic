import { fetchWithTimeout } from "@/services/network_service";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { recordDiagnostic } from "../../utils/device_diagnostics";
import { Database } from "./database.types";

const SUPABASE_HTTP_TIMEOUT_MS = 15_000;

const rawUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? "";
const rawKey =
  process.env.EXPO_PUBLIC_SUPABASE_KEY?.trim() ??
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ??
  "";

export const isSupabaseConfigured = rawUrl.length > 0 && rawKey.length > 0;

if (!isSupabaseConfigured && process.env.JEST_WORKER_ID === undefined) {
  recordDiagnostic({
    category: "sync",
    severity: "warn",
    code: "SUPABASE_NOT_CONFIGURED",
    message:
      "EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_KEY is not set; remote sync is disabled.",
  });
  if (__DEV__) {
    console.warn(
      "[supabase] EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_KEY is not set in environment variables.",
    );
  }
}

const effectiveUrl = isSupabaseConfigured
  ? rawUrl
  : "https://placeholder.supabase.co";
const effectiveKey = isSupabaseConfigured ? rawKey : "placeholder-key";

// const ExpoSecureStoreAdapter = {
//   getItem: (key: string) => {
//     console.debug("getItem", { key, getItemAsync });
//     return getItemAsync(key);
//   },
//   setItem: (key: string, value: string) => {
//     if (value.length > 2048) {
//       console.warn(
//         "Value being stored in SecureStore is larger than 2048 bytes and it may not be stored successfully. In a future SDK version, this call may throw an error.",
//       );
//     }
//     return setItemAsync(key, value);
//   },
//   removeItem: (key: string) => {
//     return deleteItemAsync(key);
//   },
// };
// export const supabase = createClient(effectiveUrl, effectiveKey, {
//   global: {
//     fetch: (input, init) =>
//       fetchWithTimeout(input, init, SUPABASE_HTTP_TIMEOUT_MS),
//   },
//   auth: {
//     storage: ExpoSecureStoreAdapter as any,
//     autoRefreshToken: true,
//     persistSession: true,
//     detectSessionInUrl: false,
//   },
// });

export const supabase: SupabaseClient<Database> = createClient<Database>(
  effectiveUrl,
  effectiveKey,
  {
    global: {
      fetch: (input, init) =>
        fetchWithTimeout(input, init, SUPABASE_HTTP_TIMEOUT_MS),
    },
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  },
);
