import type { z } from "zod";
import type { SmsPattern } from "./sms_pattern";

export const bundledBankEntrySchema: z.ZodObject<{
  id: z.ZodNumber;
  name: z.ZodString;
  shortName: z.ZodString;
  codes: z.ZodArray<z.ZodString>;
  image: z.ZodString;
  maskPattern: z.ZodNumber;
  uniformMasking: z.ZodBoolean;
  simBased: z.ZodBoolean;
  colors: z.ZodArray<z.ZodString>;
}>;

export type BundledBankEntry = z.infer<typeof bundledBankEntrySchema>;

export const smsPatternTypeSchema: z.ZodEnum<{
  CREDIT: "CREDIT";
  DEBIT: "DEBIT";
}>;

export function compilePatternRegex(regex: string): RegExp;

export const smsPatternSchema: z.ZodType<SmsPattern>;

export function formatZodIssues(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): string;

export function validateBundledBanks(raw: unknown): {
  entries: BundledBankEntry[];
  errors: string[];
};

export function validateBundledSmsPatterns(raw: unknown): {
  patterns: SmsPattern[];
  errors: string[];
};
