/**
 * sms_config_services.ts
 *
 * SMS Pattern Configuration Manager.
 * Priority chain: MMKV cache -> Remote fetch -> Bundled asset.
 */

import sms_patterns from "@/assets/sms_patterns.json";
import { SmsPattern, parseSmsPattern } from "../models/sms_pattern";
import { getMmkvStorage } from "../repositories/mmkv_persistence";

const REMOTE_PATTERNS_URL =
  "https://sms-parsing-visualizer.vercel.app/sms_patterns.json";

const REMOTE_FETCH_TIMEOUT_MS = 10_000;
const CONNECTIVITY_CHECK_TIMEOUT_MS = 3_000;
const MMKV_PATTERNS_KEY = "sms_patterns_cache";

const BUNDLED_PATTERN_OVERRIDES = new Set<string>([
  "4|dashen telebirr credit",
  "4|dashen successful transfer to telebirr with fees and drrf (receipt url)",
]);

let _remoteConfigSyncInFlight: Promise<void> | null = null;
let _assetPatternsCache: SmsPattern[] | null = null;

function getStorage() {
  return getMmkvStorage("sms-config-storage");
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
    const storedIndex = merged.findIndex((pattern) => patternKey(pattern) === key);
    if (storedIndex < 0) {
      merged.push(bundled);
    } else {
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
  } catch {
    return [];
  }
}

async function _hasInternetConnection(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      CONNECTIVITY_CHECK_TIMEOUT_MS,
    );

    const response = await fetch("https://www.google.com", {
      signal: controller.signal,
      method: "HEAD",
    });
    clearTimeout(timeout);
    return response.ok;
  } catch {
    return false;
  }
}

function _parsePatternsFromJson(body: string): SmsPattern[] {
  let normalizedBody = body.trim();

  if (
    normalizedBody.startsWith("export") ||
    normalizedBody.startsWith("const") ||
    normalizedBody.startsWith("var") ||
    normalizedBody.startsWith("let")
  ) {
    const jsonMatch = /(\[[\s\S]*\])|(\{[\s\S]*\})/.exec(normalizedBody);
    if (jsonMatch) {
      normalizedBody = jsonMatch[0];
    }
  }

  const jsonData: unknown = JSON.parse(normalizedBody);

  if (Array.isArray(jsonData)) {
    return (jsonData as Record<string, unknown>[]).map(parseSmsPattern);
  }

  if (
    jsonData !== null &&
    typeof jsonData === "object" &&
    "patterns" in jsonData &&
    Array.isArray((jsonData as Record<string, unknown>).patterns)
  ) {
    const list = (jsonData as { patterns: Record<string, unknown>[] }).patterns;
    return list.map(parseSmsPattern);
  }

  return [];
}

async function _fetchRemotePatterns(): Promise<SmsPattern[]> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      REMOTE_FETCH_TIMEOUT_MS,
    );

    const response = await fetch(REMOTE_PATTERNS_URL, {
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!response.ok) {
      return [];
    }

    const body = await response.text();
    return _parsePatternsFromJson(body);
  } catch {
    return [];
  }
}

async function _syncRemoteConfig(showError = false): Promise<void> {
  const hasInternet = await _hasInternetConnection();
  if (!hasInternet) {
    return;
  }

  try {
    const remotePatterns = await _fetchRemotePatterns();
    if (remotePatterns.length > 0) {
      const patterns = applyBundledPatternOverrides(
        remotePatterns,
        await _loadAssetPatterns(),
      );
      await savePatterns(patterns);
    }
  } catch (err) {
    if (showError) {
      throw err;
    }
  }
}

export function cleanSmsText(text: string): string {
  try {
    return text.trim();
  } catch {
    return text;
  }
}

export function debugSms(smsText: string): void {
  void smsText;
}

export async function savePatterns(patterns: SmsPattern[]): Promise<void> {
  getStorage().set(MMKV_PATTERNS_KEY, JSON.stringify(patterns));
}

export async function getPatterns(
  allowRemoteFetch = true,
): Promise<SmsPattern[]> {
  if (__DEV__) {
    const assetPatterns = await _loadAssetPatterns();
    if (assetPatterns.length > 0) {
      return assetPatterns;
    }
  }

  const cachedJson = getStorage().getString(MMKV_PATTERNS_KEY);
  if (cachedJson) {
    try {
      const parsed = JSON.parse(cachedJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return applyBundledPatternOverrides(
          parsed as SmsPattern[],
          await _loadAssetPatterns(),
        );
      }
    } catch {
      // Ignore malformed cache and re-resolve
    }
  }

  if (allowRemoteFetch) {
    const hasInternet = await _hasInternetConnection();
    if (hasInternet) {
      try {
        const remotePatterns = await _fetchRemotePatterns();
        if (remotePatterns.length > 0) {
          const patterns = applyBundledPatternOverrides(
            remotePatterns,
            await _loadAssetPatterns(),
          );
          await savePatterns(patterns);
          return patterns;
        }
      } catch {
        // Fallback to bundled asset
      }
    }
  }

  const assetPatterns = await _loadAssetPatterns();
  if (assetPatterns.length > 0) {
    await savePatterns(assetPatterns);
  }
  return assetPatterns;
}

export function syncRemoteConfig(showError = false): Promise<void> {
  if (_remoteConfigSyncInFlight !== null) {
    return _remoteConfigSyncInFlight;
  }

  const sync = _syncRemoteConfig(showError);
  _remoteConfigSyncInFlight = sync;

  sync.finally(() => {
    if (_remoteConfigSyncInFlight === sync) {
      _remoteConfigSyncInFlight = null;
    }
  });

  return sync;
}

export async function refreshPatternsFromInternet(): Promise<number> {
  const hasInternet = await _hasInternetConnection();
  if (!hasInternet) {
    throw new Error("No internet connection. Connect and try again.");
  }

  const remotePatterns = await _fetchRemotePatterns();
  if (remotePatterns.length === 0) {
    throw new Error("Could not download SMS patterns right now.");
  }

  const patterns = applyBundledPatternOverrides(
    remotePatterns,
    await _loadAssetPatterns(),
  );
  await savePatterns(patterns);
  return patterns.length;
}

export async function initializePatterns(): Promise<boolean> {
  const cachedJson = getStorage().getString(MMKV_PATTERNS_KEY);
  if (cachedJson) {
    try {
      const parsed = JSON.parse(cachedJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return false;
      }
    } catch {
      // Fall through to remote/asset init
    }
  }

  const hasInternet = await _hasInternetConnection();
  if (!hasInternet) {
    return true;
  }

  try {
    const remotePatterns = await _fetchRemotePatterns();
    if (remotePatterns.length > 0) {
      const patterns = applyBundledPatternOverrides(
        remotePatterns,
        await _loadAssetPatterns(),
      );
      await savePatterns(patterns);
      return false;
    }

    const assetPatterns = await _loadAssetPatterns();
    if (assetPatterns.length > 0) {
      await savePatterns(assetPatterns);
    }
    return false;
  } catch {
    const assetPatterns = await _loadAssetPatterns();
    if (assetPatterns.length > 0) {
      await savePatterns(assetPatterns);
    }
    return false;
  }
}
