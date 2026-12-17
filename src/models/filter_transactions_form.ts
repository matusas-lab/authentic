import { z } from "zod";
import {
  formatIsoDateString,
  parseIsoDateString,
} from "@/utils/date_formatter";

function parseOptionalAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export const filterTransactionsFormSchema = z
  .object({
    typeFilter: z.enum(["ALL", "CREDIT", "DEBIT"]),
    bankId: z.number().int().nullable(),
    accountId: z.string().nullable(),
    categoryIds: z.array(z.string()),
    minAmountInput: z.string(),
    maxAmountInput: z.string(),
    startDateInput: z.string(),
    endDateInput: z.string(),
  })
  .superRefine((values, ctx) => {
    const min = parseOptionalAmount(values.minAmountInput);
    const max = parseOptionalAmount(values.maxAmountInput);

    if (values.minAmountInput.trim() && (min === null || Number.isNaN(min) || min < 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["minAmountInput"],
        message: "Enter a valid non-negative min amount",
      });
    }
    if (values.maxAmountInput.trim() && (max === null || Number.isNaN(max) || max < 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["maxAmountInput"],
        message: "Enter a valid non-negative max amount",
      });
    }
    if (
      min !== null &&
      max !== null &&
      !Number.isNaN(min) &&
      !Number.isNaN(max) &&
      min > max
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["maxAmountInput"],
        message: "Max amount must be at least min amount",
      });
    }

    const startTrimmed = values.startDateInput.trim();
    const endTrimmed = values.endDateInput.trim();
    const startDate = parseIsoDateString(startTrimmed);
    const endDate = parseIsoDateString(endTrimmed);

    if (startTrimmed && !startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["startDateInput"],
        message: "Use YYYY-MM-DD format",
      });
    }
    if (endTrimmed && !endDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endDateInput"],
        message: "Use YYYY-MM-DD format",
      });
    }
    if (startDate && endDate && startDate.getTime() > endDate.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endDateInput"],
        message: "End date must be on or after start date",
      });
    }
  });

export type FilterTransactionsFormValues = z.infer<
  typeof filterTransactionsFormSchema
>;

export { formatIsoDateString, parseIsoDateString };

export function parseNullableNonNegativeNumber(raw: string): number | null {
  const parsed = parseOptionalAmount(raw);
  if (parsed === null || Number.isNaN(parsed) || parsed < 0) return null;
  return parsed;
}
