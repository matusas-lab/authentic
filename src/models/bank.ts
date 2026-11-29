import { z } from "zod";
import type {
  Tables,
  TablesInsert,
  TablesUpdate,
} from "../lib/supabase/database.types";
import { nowIsoString } from "./_id";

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

// ============================================================================
// Temporary #3 Compatibility Aliases (removed in Issue #3)
// ============================================================================

/** @deprecated Temporary camelCase alias for #3-scoped SMS files. */
export interface LegacyBank {
  id: number;
  name: string;
  shortName: string;
  codes: string[];
  image: string;
  maskPattern: number | null;
  uniformMasking: boolean | null;
  simBased: boolean | null;
  colors: string[] | null;
}

/** @deprecated Temporary camelCase factory for #3-scoped SMS files. */
export function createLegacyBank(params: {
  id: number;
  name: string;
  shortName: string;
  codes?: string[] | null;
  image: string;
  maskPattern?: number | null;
  uniformMasking?: boolean | null;
  simBased?: boolean | null;
  colors?: readonly string[] | null;
}): LegacyBank {
  return {
    id: params.id,
    name: params.name,
    shortName: params.shortName,
    codes: params.codes ? [...params.codes] : [],
    image: params.image,
    maskPattern: params.maskPattern ?? null,
    uniformMasking: params.uniformMasking ?? null,
    simBased: params.simBased ?? null,
    colors:
      params.colors && params.colors.length > 0 ? [...params.colors] : null,
  };
}

/** @deprecated Temporary camelCase parser for #3-scoped SMS files. */
export function parseLegacyBank(json: Record<string, unknown>): LegacyBank {
  const toInt = (val: unknown): number => {
    if (typeof val === "number") return Math.trunc(val);
    if (typeof val === "string") {
      const parsed = parseInt(val.trim(), 10);
      return Number.isNaN(parsed) ? 0 : parsed;
    }
    return 0;
  };
  const toIntOrNull = (val: unknown): number | null => {
    if (val == null) return null;
    if (typeof val === "number") return Math.trunc(val);
    if (typeof val === "string") {
      const parsed = parseInt(val.trim(), 10);
      return Number.isNaN(parsed) ? null : parsed;
    }
    return null;
  };
  const toBoolOrNull = (val: unknown): boolean | null => {
    if (typeof val === "boolean") return val;
    if (typeof val === "string") {
      const lower = val.trim().toLowerCase();
      if (lower === "true" || lower === "1") return true;
      if (lower === "false" || lower === "0") return false;
    }
    if (typeof val === "number") return val === 1;
    return null;
  };
  const toStringList = (val: unknown): string[] => {
    if (!Array.isArray(val)) return [];
    return val
      .map((item) => String(item).trim())
      .filter((item) => item.length > 0);
  };
  const rawColors = toStringList(json.colors);

  return createLegacyBank({
    id: toInt(json.id),
    name: json.name != null ? String(json.name) : "",
    shortName: json.shortName != null ? String(json.shortName) : "",
    codes: toStringList(json.codes),
    image: json.image != null ? String(json.image) : "",
    maskPattern: toIntOrNull(json.maskPattern),
    uniformMasking: toBoolOrNull(json.uniformMasking),
    simBased: toBoolOrNull(json.simBased),
    colors: rawColors.length > 0 ? rawColors : null,
  });
}
