import { z } from "zod";
import type {
  Tables,
  TablesInsert,
  TablesUpdate,
} from "../lib/supabase/database.types";
import { nowIsoString } from "./_id";
import {
  bundledBankEntrySchema,
  formatZodIssues,
  validateBundledBanks as validateRawBundledBanks,
} from "./catalog_schemas.mjs";

export { bundledBankEntrySchema };
export type BundledBankEntry = z.infer<typeof bundledBankEntrySchema>;

export type Bank = Tables<"banks">;
export type BankInsert = TablesInsert<"banks">;
export type BankUpdate = TablesUpdate<"banks">;

export const bankSchema = z.object({
  id: z.number().int(),
  code: z.string().min(1),
  name: z.string().min(1),
  short_name: z.string().min(1),
  sender_ids: z.string(),
  logo_url: z.string().nullable(),
  mask_pattern: z.number().int().nullable(),
  uniform_masking: z.boolean().nullable(),
  sim_based: z.boolean().nullable(),
  colors: z.string().nullable(),
  is_active: z.boolean(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
});

export const remoteBankRowSchema = z.object({
  id: z.number().int().positive(),
  code: z.string().trim().min(1),
  name: z.string().trim().min(1),
  short_name: z.string().trim().min(1),
  sender_ids: z.string(),
  logo_url: z.string().nullable().optional(),
  mask_pattern: z.number().int().nullable().optional(),
  uniform_masking: z.boolean().nullable().optional(),
  sim_based: z.boolean().nullable().optional(),
  colors: z.string().nullable().optional(),
  is_active: z.boolean(),
  created_at: z.string().min(1).optional(),
  updated_at: z.string().min(1),
});

export interface CreateBankParams {
  id: number;
  code: string;
  name: string;
  short_name: string;
  sender_ids?: string | readonly string[];
  logo_url?: string | null;
  mask_pattern?: number | null;
  uniform_masking?: boolean | null;
  sim_based?: boolean | null;
  colors?: string | readonly string[] | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

function serializeStringList(
  value: string | readonly string[] | null | undefined,
): string | null {
  if (value == null) return null;
  if (typeof value === "string") return value;
  return JSON.stringify(
    value.map((item) => item.trim()).filter((item) => item.length > 0),
  );
}

export function createBank(params: CreateBankParams): Bank {
  const now = nowIsoString();
  return {
    id: params.id,
    code: params.code,
    name: params.name,
    short_name: params.short_name,
    sender_ids: serializeStringList(params.sender_ids) ?? "[]",
    logo_url: params.logo_url ?? null,
    mask_pattern: params.mask_pattern ?? null,
    uniform_masking: params.uniform_masking ?? null,
    sim_based: params.sim_based ?? null,
    colors: serializeStringList(params.colors),
    is_active: params.is_active ?? true,
    created_at: params.created_at ?? now,
    updated_at: params.updated_at ?? now,
  };
}

function parseJsonOrCsvList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => String(item).trim())
          .filter((item) => item.length > 0);
      }
    } catch {
      // Fallback to comma-separated parsing
    }
  }
  return trimmed
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function parseBankSenderIds(bank: Pick<Bank, "sender_ids">): string[] {
  return parseJsonOrCsvList(bank.sender_ids);
}

export function parseBankColors(bank: Pick<Bank, "colors">): string[] {
  return parseJsonOrCsvList(bank.colors);
}

/**
 * Parses a canonical `Bank` from either `snake_case` Supabase rows or
 * `camelCase` bundled `assets/banks.json` / remote bank config objects.
 */
export function parseBankFromJson(json: Record<string, unknown>): Bank {
  const toInt = (val: unknown, fallback = 0): number => {
    if (typeof val === "number" && Number.isFinite(val)) return Math.trunc(val);
    if (typeof val === "string") {
      const parsed = Number.parseInt(val.trim(), 10);
      return Number.isNaN(parsed) ? fallback : parsed;
    }
    return fallback;
  };
  const toIntOrNull = (val: unknown): number | null => {
    if (val == null) return null;
    if (typeof val === "number" && Number.isFinite(val)) return Math.trunc(val);
    if (typeof val === "string") {
      const parsed = Number.parseInt(val.trim(), 10);
      return Number.isNaN(parsed) ? null : parsed;
    }
    return null;
  };
  const toBoolOrNull = (val: unknown): boolean | null => {
    if (typeof val === "boolean") return val;
    if (typeof val === "number") return val === 1;
    if (typeof val === "string") {
      const lower = val.trim().toLowerCase();
      if (lower === "true" || lower === "1") return true;
      if (lower === "false" || lower === "0") return false;
    }
    return null;
  };
  const toStringList = (val: unknown): string[] | string | undefined => {
    if (typeof val === "string") return val;
    if (Array.isArray(val)) {
      return val.map((item) => String(item).trim()).filter(Boolean);
    }
    return undefined;
  };

  const id = toInt(json["id"]);
  const name = json["name"] != null ? String(json["name"]).trim() : "";
  const shortNameRaw = json["short_name"] ?? json["shortName"] ?? name;
  const shortName = shortNameRaw != null ? String(shortNameRaw).trim() : "";
  const codeRaw = json["code"] ?? shortName;
  const code =
    codeRaw != null && String(codeRaw).trim().length > 0
      ? String(codeRaw).trim().toUpperCase().replace(/\s+/g, "_")
      : `BANK_${id}`;

  const senderIds = toStringList(json["sender_ids"] ?? json["codes"]) ?? [];
  const colors = toStringList(json["colors"]) ?? null;

  return createBank({
    id,
    code,
    name,
    short_name: shortName,
    sender_ids: senderIds,
    logo_url:
      (json["logo_url"] ?? json["image"]) != null
        ? String(json["logo_url"] ?? json["image"])
        : null,
    mask_pattern: toIntOrNull(json["mask_pattern"] ?? json["maskPattern"]),
    uniform_masking: toBoolOrNull(
      json["uniform_masking"] ?? json["uniformMasking"],
    ),
    sim_based: toBoolOrNull(json["sim_based"] ?? json["simBased"]),
    colors,
    is_active: toBoolOrNull(json["is_active"]) ?? true,
    ...(typeof json["created_at"] === "string"
      ? { created_at: json["created_at"] }
      : {}),
    ...(typeof json["updated_at"] === "string"
      ? { updated_at: json["updated_at"] }
      : {}),
  });
}

export interface ValidateBundledBanksResult {
  banks: Bank[];
  errors: string[];
}

/**
 * Validates raw `assets/banks.json` payload against `bundledBankEntrySchema`,
 * canonical `bankSchema` (via `parseBankFromJson`), and unique bank IDs.
 */
export function validateBundledBanks(
  raw: unknown,
): ValidateBundledBanksResult {
  const { entries, errors: rawErrors } = validateRawBundledBanks(raw);
  const banks: Bank[] = [];
  const errors: string[] = [...rawErrors];

  entries.forEach((entry, idx) => {
    const parsed = parseBankFromJson(entry as Record<string, unknown>);
    const canonicalCheck = bankSchema.safeParse(parsed);
    if (!canonicalCheck.success) {
      errors.push(
        `Bank #${idx} (id=${entry.id}): ${formatZodIssues(canonicalCheck.error.issues)}`,
      );
      return;
    }
    banks.push(canonicalCheck.data);
  });

  return { banks, errors };
}
