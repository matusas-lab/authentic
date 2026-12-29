/**
 * Bank Configuration & Synchronization Service
 */

import bank_patterns from "@/assets/banks.json";
import { CASH_CONSTANTS as CashConstants } from "../constants/cash_constants";
import {
  type Bank,
  createBank,
  parseBankColors,
  parseBankFromJson,
  parseBankSenderIds,
  remoteBankRowSchema,
} from "../models/bank";
import { getMmkvStorage } from "../repositories/mmkv_persistence";
import { resolveSupabaseRemoteClient } from "../repositories/supabase_remote_plugin";
import { recordDiagnostic } from "../utils/device_diagnostics";
import { hasInternetConnection, raceWithAbortTimeout } from "./network_service";

export { hasInternetConnection };

export interface GetBanksOptions {
  allowRemoteFetch?: boolean;
  bundledJson?: unknown;
}

export interface SyncRemoteConfigOptions {
  showError?: boolean;
}

export interface InitializeBanksOptions {
  bundledJson?: unknown;
}

const MMKV_BANKS_KEY = "banks_config_cache";
const mpesaBankId = 8;
const apolloBankId = 36;
const cbeBirrBankId = 37;
const retiredBankIds = new Set<number>([35, 38]);
const canonicalLocalBankImages: Record<number, string> = {
  [apolloBankId]: "assets/images/apollo.png",
  [cbeBirrBankId]: "assets/images/cbebirr.png",
};
let assetBanksCache: Bank[] | null = null;
let banksCacheVersion = 0;

export function getBanksCacheVersion(): number {
  return banksCacheVersion;
}

export const BANK_CONFIG_STORAGE_ID = "bank-config-storage";

function getStorage() {
  return getMmkvStorage(BANK_CONFIG_STORAGE_ID);
}

export function filterCashBanks(banks: readonly Bank[]): Bank[] {
  return banks.filter(
    (bank) => bank.id !== CashConstants.BANK_ID && !retiredBankIds.has(bank.id),
  );
}

export function isMpesaBank(bank: Bank): boolean {
  const token =
    `${bank.name} ${bank.short_name} ${parseBankSenderIds(bank).join(" ")} ${bank.logo_url ?? ""}`
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  return token.includes("mpesa");
}

export function canonicalMpesaBank(): Bank {
  return createBank({
    id: mpesaBankId,
    code: "MPESA",
    name: "M Pesa",
    short_name: "MPESA",
    sender_ids: ["MPESA"],
    logo_url: "assets/images/mpesa.png",
    mask_pattern: 0,
    uniform_masking: false,
    sim_based: true,
    colors: ["#00a859", "#ffffff"],
  });
}

export function withCanonicalLocalBankImage(bank: Bank): Bank {
  const canonicalImage = canonicalLocalBankImages[bank.id];
  if (canonicalImage == null || bank.logo_url === canonicalImage) return bank;
  return createBank({
    id: bank.id,
    code: bank.code,
    name: bank.name,
    short_name: bank.short_name,
    sender_ids: bank.sender_ids,
    logo_url: canonicalImage,
    mask_pattern: bank.mask_pattern,
    uniform_masking: bank.uniform_masking,
    sim_based: bank.sim_based,
    colors: bank.colors,
    is_active: bank.is_active,
    created_at: bank.created_at,
    updated_at: bank.updated_at,
  });
}

export function applyCanonicalLocalBankImages(banks: readonly Bank[]): Bank[] {
  return banks.map(withCanonicalLocalBankImage);
}

export function sameStringList(
  a: readonly string[],
  b: readonly string[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function mergeStringLists(
  primary: readonly string[],
  fallback: readonly string[],
): string[] {
  const merged: string[] = [];

  function add(value: string): void {
    const trimmed = value.trim();
    if (trimmed.length === 0) return;
    if (merged.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      return;
    }
    merged.push(trimmed);
  }

  for (const value of primary) {
    add(value);
  }
  for (const value of fallback) {
    add(value);
  }
  return merged;
}

export function mergeBankDefinition(existing: Bank, asset: Bank): Bank {
  return createBank({
    id: existing.id,
    code: existing.code.trim().length > 0 ? existing.code : asset.code,
    name: existing.name.trim().length > 0 ? existing.name : asset.name,
    short_name:
      existing.short_name.trim().length > 0
        ? existing.short_name
        : asset.short_name,
    sender_ids: mergeStringLists(
      parseBankSenderIds(existing),
      parseBankSenderIds(asset),
    ),
    logo_url:
      (existing.logo_url ?? "").trim().length > 0
        ? existing.logo_url
        : asset.logo_url,
    mask_pattern: existing.mask_pattern ?? asset.mask_pattern,
    uniform_masking: existing.uniform_masking ?? asset.uniform_masking,
    sim_based: existing.sim_based ?? asset.sim_based,
    colors: existing.colors ?? asset.colors,
    is_active: existing.is_active,
    created_at: existing.created_at,
    updated_at: existing.updated_at,
  });
}

export function mergeAssetBankDefinitions(
  banks: readonly Bank[],
  assetBanks: readonly Bank[],
): Bank[] {
  const mergedById = new Map<number, Bank>();
  for (const bank of banks) {
    mergedById.set(bank.id, bank);
  }
  for (const assetBank of assetBanks) {
    const existing = mergedById.get(assetBank.id);
    mergedById.set(
      assetBank.id,
      existing == null ? assetBank : mergeBankDefinition(existing, assetBank),
    );
  }
  return Array.from(mergedById.values());
}

export function sameBanks(a: Bank, b: Bank): boolean {
  return (
    a.id === b.id &&
    a.code === b.code &&
    a.name === b.name &&
    a.short_name === b.short_name &&
    sameStringList(parseBankSenderIds(a), parseBankSenderIds(b)) &&
    a.logo_url === b.logo_url &&
    a.mask_pattern === b.mask_pattern &&
    a.uniform_masking === b.uniform_masking &&
    a.sim_based === b.sim_based &&
    sameStringList(parseBankColors(a), parseBankColors(b))
  );
}

export function sameBankLists(a: readonly Bank[], b: readonly Bank[]): boolean {
  if (a.length !== b.length) return false;
  const banksByIdA = new Map<number, Bank>();
  for (const bank of a) banksByIdA.set(bank.id, bank);
  const banksByIdB = new Map<number, Bank>();
  for (const bank of b) banksByIdB.set(bank.id, bank);

  if (banksByIdA.size !== banksByIdB.size) return false;
  for (const [id, bankA] of banksByIdA.entries()) {
    const other = banksByIdB.get(id);
    if (other == null || !sameBanks(bankA, other)) return false;
  }
  return true;
}

export function normalizeKnownBankAliases(banks: readonly Bank[]): Bank[] {
  if (banks.length === 0) return [];
  const normalized = [...banks];
  const mpesaByIdIndex = normalized.findIndex(
    (bank) => bank.id === mpesaBankId,
  );
  if (mpesaByIdIndex === -1) {
    return applyCanonicalLocalBankImages(normalized);
  }

  const bankAtMpesaId = normalized[mpesaByIdIndex]!;
  if (isMpesaBank(bankAtMpesaId)) {
    return applyCanonicalLocalBankImages(normalized);
  }

  const mpesaAliasIndex = normalized.findIndex(
    (bank) => bank.id !== mpesaBankId && isMpesaBank(bank),
  );
  const source =
    mpesaAliasIndex >= 0 ? normalized[mpesaAliasIndex]! : canonicalMpesaBank();

  normalized[mpesaByIdIndex] = createBank({
    id: mpesaBankId,
    code: source.code,
    name: source.name,
    short_name: source.short_name,
    sender_ids: source.sender_ids,
    logo_url: source.logo_url,
    mask_pattern: source.mask_pattern,
    uniform_masking: source.uniform_masking,
    sim_based: source.sim_based,
    colors: source.colors,
  });

  return applyCanonicalLocalBankImages(normalized);
}

export function filterActiveBanks(banks: readonly Bank[]): Bank[] {
  return banks.filter((bank) => bank.is_active !== false);
}

export function getCachedBanksRaw(): Bank[] {
  try {
    const cached = getStorage().getString(MMKV_BANKS_KEY);
    if (!cached) return [];
    return parseBanksFromJson(cached);
  } catch (err) {
    recordDiagnostic({
      category: "storage_open",
      severity: "warn",
      code: "BANKS_CACHE_READ_FAILED",
      error: err,
    });
    return [];
  }
}

export function getCachedOrBundledBanksSync(): Bank[] {
  try {
    const cached = getStorage().getString(MMKV_BANKS_KEY);
    if (cached) {
      const parsed = parseBanksFromJson(cached);
      if (parsed.length > 0) {
        return filterActiveBanks(
          normalizeKnownBankAliases(filterCashBanks(parsed)),
        );
      }
    }
  } catch (err) {
    recordDiagnostic({
      category: "storage_open",
      severity: "warn",
      code: "BANKS_CACHE_READ_FAILED",
      error: err,
    });
    // Fallback to bundled asset banks
  }

  if (assetBanksCache != null) {
    return filterActiveBanks(assetBanksCache);
  }

  try {
    const asset = bank_patterns["banks"];
    const body = typeof asset === "string" ? asset : JSON.stringify(asset);
    const banks = normalizeKnownBankAliases(
      filterCashBanks(parseBanksFromJson(body)),
    );
    assetBanksCache = banks;
    return filterActiveBanks(banks);
  } catch (err) {
    recordDiagnostic({
      category: "storage_open",
      severity: "error",
      code: "BANKS_ASSET_PARSE_FAILED",
      error: err,
    });
    return [];
  }
}

export async function loadAssetBanks(bundledJson?: unknown): Promise<Bank[]> {
  if (bundledJson == null && assetBanksCache != null) {
    return assetBanksCache;
  }

  try {
    let body = "";
    if (bundledJson != null) {
      body =
        typeof bundledJson === "string"
          ? bundledJson
          : JSON.stringify(bundledJson);
    } else {
      const asset = bank_patterns["banks"];
      body = typeof asset === "string" ? asset : JSON.stringify(asset);
    }

    const banks = normalizeKnownBankAliases(
      filterCashBanks(parseBanksFromJson(body)),
    );
    if (bundledJson == null) {
      assetBanksCache = banks;
    }
    return banks;
  } catch (err) {
    recordDiagnostic({
      category: "storage_open",
      severity: "error",
      code: "BANKS_ASSET_LOAD_FAILED",
      error: err,
    });
    return [];
  }
}

export async function getBanks(options?: GetBanksOptions): Promise<Bank[]> {
  const allowRemoteFetch = options?.allowRemoteFetch ?? true;

  // 1. Try cached MMKV banks merged with bundled assets
  try {
    const cachedRaw = getStorage().getString(MMKV_BANKS_KEY);
    if (cachedRaw) {
      const parsedBanks = parseBanksFromJson(cachedRaw);
      if (parsedBanks.length > 0) {
        const preservedCash = parsedBanks.filter(
          (b) => b.id === CashConstants.BANK_ID,
        );
        const filteredBanks = filterCashBanks(parsedBanks);
        const normalizedBanks = normalizeKnownBankAliases(filteredBanks);
        const assetBanks = await loadAssetBanks(options?.bundledJson);
        const banks = normalizeKnownBankAliases(
          mergeAssetBankDefinitions(normalizedBanks, assetBanks),
        );
        if (!sameBankLists(filteredBanks, banks)) {
          await saveBanks([...preservedCash, ...banks]);
        }
        return filterActiveBanks(banks);
      }
    }
  } catch (err) {
    recordDiagnostic({
      category: "storage_open",
      severity: "warn",
      code: "BANKS_CACHE_READ_FAILED",
      error: err,
    });
    // Fall through to remote/assets
  }

  // 2. Try remote fetch when allowed
  if (allowRemoteFetch) {
    const hasInternet = await hasInternetConnection();
    if (hasInternet) {
      try {
        const remoteBanks = await fetchRemoteBanksStrict();
        if (remoteBanks.length > 0) {
          return await mergeAndSaveRemoteBanks(
            remoteBanks,
            options?.bundledJson,
          );
        }
      } catch (err) {
        recordDiagnostic({
          category: "sync",
          severity: "warn",
          code: "REMOTE_BANKS_FETCH_FAILED",
          error: err,
        });
        // Fallback to assets
      }
    }
  }

  // 3. Fallback to bundled asset list
  const assetBanks = await loadAssetBanks(options?.bundledJson);
  if (assetBanks.length > 0) {
    await saveBanks(assetBanks);
  }
  return filterActiveBanks(assetBanks);
}

export function parseBanksFromJson(body: string): Bank[] {
  let normalizedBody = body.trim();
  if (
    normalizedBody.startsWith("export") ||
    normalizedBody.startsWith("const") ||
    normalizedBody.startsWith("var") ||
    normalizedBody.startsWith("let")
  ) {
    const jsonMatch = normalizedBody.match(/(\[[\s\S]*\])|(\{[\s\S]*\})/);
    if (jsonMatch != null && jsonMatch[0] != null) {
      normalizedBody = jsonMatch[0];
    }
  }

  try {
    const jsonData: unknown = JSON.parse(normalizedBody);
    if (Array.isArray(jsonData)) {
      return jsonData.map((item) =>
        parseBankFromJson(item as Record<string, unknown>),
      );
    }
    if (
      jsonData &&
      typeof jsonData === "object" &&
      "banks" in jsonData &&
      Array.isArray((jsonData as Record<string, unknown>)["banks"])
    ) {
      const banksList = (jsonData as { banks: Record<string, unknown>[] })
        .banks;
      return banksList.map((item) => parseBankFromJson(item));
    }
  } catch {
    // Ignore invalid JSON
  }

  return [];
}

async function fetchRemoteBanksStrict(): Promise<Bank[]> {
  const { client, configured } = resolveSupabaseRemoteClient();
  if (!configured) {
    throw new Error("Supabase is not configured for remote bank sync.");
  }
  const outcome = await raceWithAbortTimeout({
    timeoutMs: 10_000,
    timeoutMessage: "Remote banks fetch timed out (10000ms)",
    run: () => client.from("banks").select("*"),
  });
  if (outcome.error) {
    throw new Error(`Remote banks fetch failed: ${outcome.error.message}`);
  }
  const rows = Array.isArray(outcome.data)
    ? (outcome.data as Record<string, unknown>[])
    : [];
  const parsed: Bank[] = [];
  for (const row of rows) {
    const check = remoteBankRowSchema.safeParse(row);
    if (check.success) {
      parsed.push(parseBankFromJson(check.data));
    }
  }
  if (parsed.length === 0) {
    throw new Error("Remote banks payload contained no valid banks.");
  }
  return normalizeKnownBankAliases(parsed);
}

async function mergeAndSaveRemoteBanks(
  remoteBanks: readonly Bank[],
  bundledJson?: unknown,
): Promise<Bank[]> {
  const remoteCash = remoteBanks.filter(
    (bank) => bank.id === CashConstants.BANK_ID,
  );
  const preservedCash =
    remoteCash.length > 0
      ? remoteCash
      : getCachedBanksRaw().filter((bank) => bank.id === CashConstants.BANK_ID);

  const assetBanks = await loadAssetBanks(bundledJson);
  const merged = normalizeKnownBankAliases(
    mergeAssetBankDefinitions(filterCashBanks(remoteBanks), assetBanks),
  );
  await saveBanks([...preservedCash, ...merged]);
  return filterActiveBanks(merged);
}

export async function fetchRemoteBanks(): Promise<Bank[]> {
  try {
    return await fetchRemoteBanksStrict();
  } catch (err) {
    recordDiagnostic({
      category: "sync",
      severity: "warn",
      code: "REMOTE_BANKS_FETCH_FAILED",
      error: err,
    });
    return [];
  }
}

export async function saveBanks(banks: readonly Bank[]): Promise<void> {
  try {
    getStorage().set(MMKV_BANKS_KEY, JSON.stringify(banks));
    banksCacheVersion += 1;
  } catch (err) {
    recordDiagnostic({
      category: "storage_write",
      severity: "error",
      code: "BANKS_CACHE_WRITE_FAILED",
      error: err,
    });
  }
}

export async function syncRemoteConfig(
  options?: SyncRemoteConfigOptions,
): Promise<void> {
  const hasInternet = await hasInternetConnection();
  if (!hasInternet) {
    if (options?.showError) {
      throw new Error("No internet connection. Connect and try again.");
    }
    return;
  }

  try {
    const remoteBanks = await fetchRemoteBanksStrict();
    if (remoteBanks.length > 0) {
      await mergeAndSaveRemoteBanks(remoteBanks);
    }
  } catch (err) {
    recordDiagnostic({
      category: "sync",
      severity: "warn",
      code: "REMOTE_BANKS_SYNC_FAILED",
      error: err,
    });
    if (options?.showError) {
      throw err;
    }
  }
}

export async function initializeBanks(
  options?: InitializeBanksOptions,
): Promise<boolean> {
  try {
    const cachedRaw = getStorage().getString(MMKV_BANKS_KEY);
    if (cachedRaw) {
      const existing = parseBanksFromJson(cachedRaw);
      if (existing.length > 0) {
        return false;
      }
    }
  } catch (err) {
    recordDiagnostic({
      category: "storage_open",
      severity: "warn",
      code: "BANKS_CACHE_READ_FAILED",
      error: err,
    });
  }

  const hasInternet = await hasInternetConnection();
  if (!hasInternet) {
    const assetBanks = await loadAssetBanks(options?.bundledJson);
    if (assetBanks.length > 0) {
      await saveBanks(assetBanks);
    }
    return false;
  }

  try {
    const remoteBanks = await fetchRemoteBanksStrict();
    if (remoteBanks.length > 0) {
      await mergeAndSaveRemoteBanks(remoteBanks, options?.bundledJson);
      return false;
    }
  } catch (err) {
    recordDiagnostic({
      category: "sync",
      severity: "warn",
      code: "REMOTE_BANKS_INIT_FAILED",
      error: err,
    });
  }

  const assetBanks = await loadAssetBanks(options?.bundledJson);
  if (assetBanks.length > 0) {
    await saveBanks(assetBanks);
  }
  return false;
}
