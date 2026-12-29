import { z } from "zod";

export const bundledBankEntrySchema = z.object({
  id: z.number().int().positive(),
  name: z.string().trim().min(1),
  shortName: z.string().trim().min(1),
  codes: z.array(z.string().trim().min(1)).min(1),
  image: z.string().trim().min(1),
  maskPattern: z.number().int().min(0),
  uniformMasking: z.boolean(),
  simBased: z.boolean(),
  colors: z.array(z.string().trim().min(1)).min(1),
});

export const smsPatternTypeSchema = z.enum(["CREDIT", "DEBIT"]);

export function compilePatternRegex(regex) {
  const sanitized = regex.replace(/\(\?P<([a-zA-Z0-9]+)>/g, "(?<$1>");
  return new RegExp(sanitized, "mis");
}

export const smsPatternSchema = z
  .object({
    bankId: z.number().int().positive(),
    senderId: z.string().trim().min(1),
    regex: z.string().min(1),
    type: smsPatternTypeSchema,
    description: z.string().default(""),
    refRequired: z.boolean().nullable().optional(),
    hasAccount: z.boolean().nullable().optional(),
    hasFees: z.boolean().nullable().optional(),
    mapping: z
      .record(z.string(), z.number().int().nonnegative())
      .nullable()
      .optional(),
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

function unwrapCatalogArray(raw, key) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object" && Array.isArray(raw[key])) {
    return raw[key];
  }
  return null;
}

export function formatZodIssues(issues) {
  return issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
}

export function validateBundledBanks(raw) {
  const entries = unwrapCatalogArray(raw, "banks");
  if (!entries) {
    return {
      entries: [],
      errors: [
        "Bank catalog must be an array or an object with a `banks` array.",
      ],
    };
  }

  const validEntries = [];
  const errors = [];
  const seenIds = new Set();

  entries.forEach((entry, idx) => {
    const parsed = bundledBankEntrySchema.safeParse(entry);
    if (!parsed.success) {
      errors.push(`Bank #${idx}: ${formatZodIssues(parsed.error.issues)}`);
      return;
    }
    if (seenIds.has(parsed.data.id)) {
      errors.push(`Duplicate bank id ${parsed.data.id} at index ${idx}.`);
      return;
    }
    seenIds.add(parsed.data.id);
    validEntries.push(parsed.data);
  });

  return { entries: validEntries, errors };
}

export function validateBundledSmsPatterns(raw) {
  const entries = unwrapCatalogArray(raw, "patterns");
  if (!entries) {
    return {
      patterns: [],
      errors: [
        "SMS patterns catalog must be an array or an object with a `patterns` array.",
      ],
    };
  }

  const patterns = [];
  const errors = [];
  const seenKeys = new Set();

  entries.forEach((entry, idx) => {
    const parsed = smsPatternSchema.safeParse(entry);
    if (!parsed.success) {
      errors.push(`Pattern #${idx}: ${formatZodIssues(parsed.error.issues)}`);
      return;
    }
    const dedupeKey = `${parsed.data.bankId}|${parsed.data.senderId}|${parsed.data.regex}`;
    if (seenKeys.has(dedupeKey)) {
      errors.push(
        `Duplicate SMS pattern at index ${idx} (bankId=${parsed.data.bankId}, senderId=${parsed.data.senderId}).`,
      );
      return;
    }
    seenKeys.add(dedupeKey);
    patterns.push({
      bankId: parsed.data.bankId,
      senderId: parsed.data.senderId,
      regex: parsed.data.regex,
      type: parsed.data.type,
      description: parsed.data.description,
      refRequired: parsed.data.refRequired ?? null,
      hasAccount: parsed.data.hasAccount ?? null,
      hasFees: parsed.data.hasFees ?? null,
      mapping: parsed.data.mapping ?? null,
    });
  });

  return { patterns, errors };
}
