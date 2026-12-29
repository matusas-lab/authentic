/**
 * sms_pattern.ts
 *
 * Value object representing a single SMS regex pattern entry.
 *
 * Used by:
 *   - sms-config.service.ts  — loads, caches, and persists patterns
 *   - pattern-parser.ts      — matches incoming SMS against regex
 *
 * Mirrors: app/lib/models/sms_pattern.dart
 */

import { z } from "zod";
import {
  compilePatternRegex,
  smsPatternSchema,
  smsPatternTypeSchema,
  validateBundledSmsPatterns,
} from "./catalog_schemas.mjs";

export {
  compilePatternRegex,
  smsPatternSchema,
  smsPatternTypeSchema,
  validateBundledSmsPatterns,
};

export type SmsPatternType = z.infer<typeof smsPatternTypeSchema>;

// ─── Type ─────────────────────────────────────────────────────────────────────

export type SmsPattern = {
  /** Optional remote UUID from Supabase `sms_patterns.id` */
  id?: string;
  /** Identifies the bank this pattern belongs to. e.g. 1, 2, 3 */
  bankId: number;
  /** SMS sender ID string. e.g. "CBE", "telebirr" */
  senderId: string;
  /** Regex string used to match the SMS body */
  regex: string;
  /** Transaction direction: "CREDIT" or "DEBIT" */
  type: SmsPatternType;
  /** Human-readable label for debugging. e.g. "CBE Debit with Service Charge" */
  description: string;
  /** Whether a transaction reference number is required to match */
  refRequired?: boolean | null;
  /** Whether the pattern expects an account number in the SMS */
  hasAccount?: boolean | null;
  /** Whether the pattern captures fee fields */
  hasFees?: boolean | null;
  /** Capture group mapping */
  mapping?: Record<string, number> | null;
  /** Whether the pattern is active for matching (soft-delete flag from Supabase) */
  isActive?: boolean;
  /** Remote row version */
  version?: number;
  /** Remote row updated_at ISO timestamp */
  updatedAt?: string;
};

export const remoteSmsPatternRowSchema = z
  .object({
    id: z.string().min(1),
    bank_id: z.number().int().positive(),
    sender_id: z.string().trim().min(1),
    regex: z.string().min(1),
    type: smsPatternTypeSchema,
    description: z.string().default(""),
    ref_required: z.boolean().nullable().optional(),
    has_account: z.boolean().nullable().optional(),
    has_fees: z.boolean().nullable().optional(),
    mapping: z
      .record(z.string(), z.number().int().nonnegative())
      .nullable()
      .optional(),
    is_active: z.boolean(),
    version: z.number().int().positive().optional(),
    created_at: z.string().min(1).optional(),
    updated_at: z.string().min(1),
  })
  .superRefine((val, ctx) => {
    try {
      compilePatternRegex(val.regex);
    } catch (err) {
      ctx.addIssue({
        code: "custom",
        path: ["regex"],
        message: `Invalid regex: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

// ─── Factory ──────────────────────────────────────────────────────────────────

/**
 * Constructs an SmsPattern from a raw JSON object.
 * Applies safe defaults for optional fields.
 *
 * Mirrors: `SmsPattern.fromJson()`
 *
 * Used by sms-config.service.ts when parsing patterns from:
 *   - the remote endpoint
 *   - the bundled sms_patterns.json asset
 *   - the MMKV cache (via setArrayAsync/getArrayAsync)
 */
export function parseSmsPattern(json: Record<string, unknown>): SmsPattern {
  const refRequiredRaw = json["refRequired"] ?? json["ref_required"];
  const hasAccountRaw = json["hasAccount"] ?? json["has_account"];
  const hasFeesRaw = json["hasFees"] ?? json["has_fees"];
  const isActiveRaw = json["isActive"] ?? json["is_active"];
  const updatedAtRaw = json["updatedAt"] ?? json["updated_at"];

  return {
    ...(typeof json["id"] === "string" ? { id: json["id"] } : {}),
    bankId: (json["bankId"] ?? json["bank_id"]) as number,
    senderId: (json["senderId"] ?? json["sender_id"]) as string,
    regex: json["regex"] as string,
    type: (json["type"] as SmsPatternType) ?? "DEBIT",
    description: (json["description"] as string) ?? "",
    refRequired: refRequiredRaw == null ? null : (refRequiredRaw as boolean),
    hasAccount: hasAccountRaw == null ? null : (hasAccountRaw as boolean),
    hasFees: hasFeesRaw == null ? null : (hasFeesRaw as boolean),
    mapping:
      json["mapping"] == null
        ? null
        : (json["mapping"] as Record<string, number>),
    ...(typeof isActiveRaw === "boolean" ? { isActive: isActiveRaw } : {}),
    ...(typeof json["version"] === "number"
      ? { version: json["version"] }
      : {}),
    ...(typeof updatedAtRaw === "string" ? { updatedAt: updatedAtRaw } : {}),
  };
}

// ─── Serializer ───────────────────────────────────────────────────────────────

/**
 * Serializes an SmsPattern back to a plain object.
 * Used when writing to MMKV or sending over the wire.
 *
 * Mirrors: `SmsPattern.toJson()`
 */
export function smsPatternToJson(pattern: SmsPattern): Record<string, unknown> {
  return {
    ...(pattern.id !== undefined ? { id: pattern.id } : {}),
    bankId: pattern.bankId,
    senderId: pattern.senderId,
    regex: pattern.regex,
    type: pattern.type,
    description: pattern.description,
    refRequired: pattern.refRequired,
    hasAccount: pattern.hasAccount,
    ...(pattern.hasFees !== undefined ? { hasFees: pattern.hasFees } : {}),
    ...(pattern.mapping !== undefined ? { mapping: pattern.mapping } : {}),
    ...(pattern.isActive !== undefined ? { isActive: pattern.isActive } : {}),
    ...(pattern.version !== undefined ? { version: pattern.version } : {}),
    ...(pattern.updatedAt !== undefined
      ? { updatedAt: pattern.updatedAt }
      : {}),
  };
}

export interface ValidateBundledSmsPatternsResult {
  patterns: SmsPattern[];
  errors: string[];
}
