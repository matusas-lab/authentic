import { parseIsoDateString } from "@/utils/date_formatter";
import { z } from "zod";

export const REPARSE_START_DATE_PRESETS = [
  "all",
  "7d",
  "30d",
  "90d",
  "custom",
] as const;

export type ReparseStartDatePreset =
  (typeof REPARSE_START_DATE_PRESETS)[number];

export const OTHER_TRANSACTIONS_KEY = "__other_transactions__";

export const accountReparseFormSchema = z
  .object({
    selectedAccountKeys: z
      .array(z.string().min(1))
      .min(1, "Select at least one account"),
    refreshExistingTransactions: z.boolean(),
    importMissedTransactions: z.boolean(),
    applyAutoCategorization: z.boolean(),
    startDatePreset: z.enum(REPARSE_START_DATE_PRESETS),
    customStartDate: z.string(),
  })
  .refine(
    (values) => {
      if (values.startDatePreset !== "custom") return true;
      return parseIsoDateString(values.customStartDate) !== null;
    },
    {
      message: "Enter a valid start date (YYYY-MM-DD)",
      path: ["customStartDate"],
    },
  );

export type AccountReparseFormValues = z.infer<typeof accountReparseFormSchema>;

export function resolveReparseStartDate(
  preset: ReparseStartDatePreset,
  customStartDate: string,
  now: Date = new Date(),
): Date | null {
  if (preset === "all") return null;
  if (preset === "custom") {
    return parseIsoDateString(customStartDate);
  }
  const days = preset === "7d" ? 7 : preset === "30d" ? 30 : 90;
  const outcome = new Date(now);
  outcome.setDate(outcome.getDate() - days);
  outcome.setHours(0, 0, 0, 0);
  return outcome;
}
