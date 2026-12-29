/**
 * sms_config_services.ts
 *
 * SMS Pattern Configuration Manager (Totals `SmsConfigService` parity).
 * Priority chain: MMKV cache -> Remote fetch -> Bundled asset.
 */

import sms_patterns from "@/assets/sms_patterns.json";
import {
  SmsPattern,
  parseSmsPattern,
  remoteSmsPatternRowSchema,
  smsPatternToJson,
} from "../models/sms_pattern";
import { getMmkvStorage } from "../repositories/mmkv_persistence";
import { resolveSupabaseRemoteClient } from "../repositories/supabase_remote_plugin";
import { recordDiagnostic } from "../utils/device_diagnostics";
import { hasInternetConnection, raceWithAbortTimeout } from "./network_service";

const REMOTE_FETCH_TIMEOUT_MS = 10_000;
const MMKV_PATTERNS_KEY = "sms_patterns_cache";

const BUNDLED_PATTERN_OVERRIDES = new Set<string>([
  // "1|cbe received credit (no owner account number)",
  "4|dashen telebirr credit",
  "4|dashen successful transfer to telebirr with fees and drrf (receipt url)",
]);

let _remoteConfigSyncInFlight: Promise<void> | null = null;
let _assetPatternsCache: SmsPattern[] | null = null;

export const SMS_CONFIG_STORAGE_ID = "sms-config-storage";

function getStorage() {
  return getMmkvStorage(SMS_CONFIG_STORAGE_ID);
}

function patternKey(pattern: SmsPattern): string {
  return `${pattern.bankId}|${pattern.description.trim().toLowerCase()}`;
}

function applyBundledPatternOverrides(
  storedPatterns: SmsPattern[],
  bundledPatterns: SmsPattern[],
): SmsPattern[] {
  const merged = [...storedPatterns];
  for (const bundled of bundledPatterns) {
    const key = patternKey(bundled);
    if (!BUNDLED_PATTERN_OVERRIDES.has(key)) continue;
    const storedIndex = merged.findIndex(
      (pattern) => patternKey(pattern) === key,
    );
    if (storedIndex < 0) {
      merged.push(bundled);
    } else if (!merged[storedIndex]?.id) {
      merged[storedIndex] = bundled;
    }
  }
  return merged;
}

async function _loadAssetPatterns(): Promise<SmsPattern[]> {
  if (_assetPatternsCache !== null) {
    return _assetPatternsCache;
  }

  try {
    const raw = Array.isArray(sms_patterns)
      ? sms_patterns
      : ((sms_patterns as { patterns: unknown[] }).patterns ?? []);

    const patterns = (raw as Record<string, unknown>[]).map(parseSmsPattern);
    _assetPatternsCache = patterns;
    return patterns;
  } catch (err) {
    recordDiagnostic({
      category: "storage_open",
      severity: "error",
      code: "PATTERNS_ASSET_PARSE_FAILED",
      error: err,
    });
    return [];
  }
}

async function _fetchRemotePatternsStrict(): Promise<SmsPattern[]> {
  const { client, configured } = resolveSupabaseRemoteClient();
  if (!configured) {
    throw new Error("Supabase is not configured for remote SMS pattern sync.");
  }
  const outcome = await raceWithAbortTimeout({
    timeoutMs: REMOTE_FETCH_TIMEOUT_MS,
    timeoutMessage: `Remote SMS patterns fetch timed out (${REMOTE_FETCH_TIMEOUT_MS}ms)`,
    run: () => client.from("sms_patterns").select("*"),
  });
  if (outcome.error) {
    throw new Error(
      `Remote SMS patterns fetch failed: ${outcome.error.message}`,
    );
  }
  const rows = Array.isArray(outcome.data)
    ? (outcome.data as Record<string, unknown>[])
    : [];
  const patterns: SmsPattern[] = [];
  for (const row of rows) {
    const check = remoteSmsPatternRowSchema.safeParse(row);
    if (check.success) {
      patterns.push(parseSmsPattern(check.data));
    }
  }
  if (patterns.length === 0) {
    throw new Error("Could not download SMS patterns right now.");
  }
  return patterns;
}

function patternSignatureKey(pattern: SmsPattern): string {
  return `key:${pattern.bankId}|${pattern.senderId}|${pattern.regex}`;
}

function patternIdentityKey(pattern: SmsPattern): string {
  return pattern.id ? `id:${pattern.id}` : patternSignatureKey(pattern);
}

/**
 * Merges incoming remote `sms_patterns` rows into the existing MMKV/bundled
 * list, superseding matching ID-less bundled entries by signature or
 * `(bankId, senderId, description)`.
 */
export function mergeRemoteSmsPatterns(
  existing: readonly SmsPattern[],
  validPatterns: readonly SmsPattern[],
): SmsPattern[] {
  const byKey = new Map<string, SmsPattern>();
  for (const pattern of existing) {
    byKey.set(patternIdentityKey(pattern), pattern);
  }
  for (const pattern of validPatterns) {
    byKey.delete(patternSignatureKey(pattern));
    const targetDesc = pattern.description.trim().toLowerCase();
    if (targetDesc.length > 0) {
      for (const [k, existingPattern] of byKey.entries()) {
        if (
          !existingPattern.id &&
          existingPattern.bankId === pattern.bankId &&
          existingPattern.senderId === pattern.senderId &&
          existingPattern.description.trim().toLowerCase() === targetDesc
        ) {
          byKey.delete(k);
        }
      }
    }
    byKey.set(patternIdentityKey(pattern), pattern);
  }
  return Array.from(byKey.values());
}

async function persistRemotePatterns(
  remotePatterns: readonly SmsPattern[],
): Promise<SmsPattern[]> {
  const patterns = applyBundledPatternOverrides(
    [...remotePatterns],
    await _loadAssetPatterns(),
  );
  await savePatterns(patterns);
  return patterns;
}

async function _syncRemoteConfig(showError = false): Promise<void> {
  const hasInternet = await hasInternetConnection();
  if (!hasInternet) {
    if (showError) {
      throw new Error("No internet connection. Connect and try again.");
    }
    return;
  }

  try {
    const remotePatterns = await _fetchRemotePatternsStrict();
    await persistRemotePatterns(remotePatterns);
  } catch (err) {
    recordDiagnostic({
      category: "sync",
      severity: "warn",
      code: "REMOTE_PATTERNS_SYNC_FAILED",
      error: err,
    });
    if (showError) {
      throw err;
    }
  }
}

export function cleanSmsText(text: string): string {
  return text.trim();
}

export function debugSms(smsText: string): void {
  void smsText;
}

export async function savePatterns(
  patterns: readonly SmsPattern[],
): Promise<void> {
  try {
    getStorage().set(
      MMKV_PATTERNS_KEY,
      JSON.stringify(patterns.map(smsPatternToJson)),
    );
  } catch (err) {
    recordDiagnostic({
      category: "storage_write",
      severity: "error",
      code: "PATTERNS_CACHE_WRITE_FAILED",
      error: err,
    });
  }
}

export function getCachedPatternsRawSync(): SmsPattern[] {
  try {
    const cachedJson = getStorage().getString(MMKV_PATTERNS_KEY);
    if (!cachedJson) return [];
    const parsed: unknown = JSON.parse(cachedJson);
    if (!Array.isArray(parsed)) return [];
    return (parsed as Record<string, unknown>[]).map(parseSmsPattern);
  } catch (err) {
    recordDiagnostic({
      category: "storage_open",
      severity: "warn",
      code: "PATTERNS_CACHE_READ_FAILED",
      error: err,
    });
    return [];
  }
}

export function filterActivePatterns(
  patterns: readonly SmsPattern[],
): SmsPattern[] {
  return patterns.filter((pattern) => pattern.isActive !== false);
}

export async function getPatterns(
  allowRemoteFetch = true,
): Promise<SmsPattern[]> {
  try {
    const cachedJson = getStorage().getString(MMKV_PATTERNS_KEY);
    if (cachedJson) {
      const parsed = JSON.parse(cachedJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const parsedPatterns = (parsed as Record<string, unknown>[]).map(
          parseSmsPattern,
        );
        return filterActivePatterns(
          applyBundledPatternOverrides(
            parsedPatterns,
            await _loadAssetPatterns(),
          ),
        );
      }
    }
  } catch (err) {
    recordDiagnostic({
      category: "storage_open",
      severity: "warn",
      code: "PATTERNS_CACHE_READ_FAILED",
      error: err,
    });
    // Ignore malformed cache and re-resolve
  }

  if (allowRemoteFetch) {
    const hasInternet = await hasInternetConnection();
    if (hasInternet) {
      try {
        const remotePatterns = await _fetchRemotePatternsStrict();
        const patterns = await persistRemotePatterns(remotePatterns);
        return filterActivePatterns(patterns);
      } catch (err) {
        recordDiagnostic({
          category: "sync",
          severity: "warn",
          code: "REMOTE_PATTERNS_FETCH_FAILED",
          error: err,
        });
        // Fallback to bundled asset
      }
    }
  }

  const assetPatterns = await _loadAssetPatterns();
  if (assetPatterns.length > 0) {
    await savePatterns(assetPatterns);
  }
  return filterActivePatterns(assetPatterns);
}

export function syncRemoteConfig(showError = false): Promise<void> {
  if (_remoteConfigSyncInFlight !== null) {
    return _remoteConfigSyncInFlight;
  }

  const sync = _syncRemoteConfig(showError).finally(() => {
    if (_remoteConfigSyncInFlight === sync) {
      _remoteConfigSyncInFlight = null;
    }
  });
  _remoteConfigSyncInFlight = sync;

  return sync;
}

export async function refreshPatternsFromInternet(): Promise<number> {
  const hasInternet = await hasInternetConnection();
  if (!hasInternet) {
    throw new Error("No internet connection. Connect and try again.");
  }

  const remotePatterns = await _fetchRemotePatternsStrict();
  const patterns = await persistRemotePatterns(remotePatterns);
  return patterns.length;
}

export async function initializePatterns(): Promise<boolean> {
  try {
    const cachedJson = getStorage().getString(MMKV_PATTERNS_KEY);
    if (cachedJson) {
      const parsed = JSON.parse(cachedJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return false;
      }
    }
  } catch (err) {
    recordDiagnostic({
      category: "storage_open",
      severity: "warn",
      code: "PATTERNS_CACHE_READ_FAILED",
      error: err,
    });
  }

  const hasInternet = await hasInternetConnection();
  if (!hasInternet) {
    return true;
  }

  try {
    const remotePatterns = await _fetchRemotePatternsStrict();
    await persistRemotePatterns(remotePatterns);
    return false;
  } catch (err) {
    recordDiagnostic({
      category: "sync",
      severity: "warn",
      code: "REMOTE_PATTERNS_INIT_FAILED",
      error: err,
    });
    const assetPatterns = await _loadAssetPatterns();
    if (assetPatterns.length > 0) {
      await savePatterns(assetPatterns);
    }
    return false;
  }
}
