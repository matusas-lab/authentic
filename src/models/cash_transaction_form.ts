import { z } from "zod";

export const cashTransactionFormSchema = z.object({
  type: z.enum(["DEBIT", "CREDIT"]),
  amount: z
    .string()
    .trim()
    .min(1, "Amount is required")
    .refine((val) => {
      const parsed = Number(val.replace(/,/g, ""));
      return Number.isFinite(parsed) && parsed > 0;
    }, "Enter a positive amount"),
  note: z.string().trim().max(200, "Note is too long").optional(),
});

export type CashTransactionFormValues = z.infer<
  typeof cashTransactionFormSchema
>;

export const setCashAmountSchema = z.object({
  amount: z
    .string()
    .trim()
    .min(1, "Amount is required")
    .refine((val) => {
      const parsed = Number(val.replace(/,/g, ""));
      return Number.isFinite(parsed) && parsed >= 0;
    }, "Enter zero or a positive amount"),
});

export type SetCashAmountFormValues = z.infer<typeof setCashAmountSchema>;
