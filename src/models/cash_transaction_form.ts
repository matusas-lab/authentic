import { z } from "zod";
import { CASH_CONSTANTS } from "../constants/cash_constants";

export function parseDecimalInput(raw: string | null | undefined): number | null {
  const cleaned = (raw ?? "").trim().replace(/,/g, "");
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export const cashTransactionFormSchema = z
  .object({
    type: z.enum(["DEBIT", "CREDIT"]),
    bankId: z.number().int().positive().optional(),
    accountId: z.string().nullable().optional(),
    amount: z
      .string()
      .trim()
      .min(1, "Amount is required")
      .refine((val) => {
        const parsed = parseDecimalInput(val);
        return parsed !== null && parsed > 0;
      }, "Enter a positive amount"),
    note: z.string().trim().max(200, "Note is too long").optional(),
    categoryIds: z.array(z.string()).optional(),
    timestampIso: z.string().min(1).optional(),
    balanceAfter: z.string().trim().optional(),
  })
  .superRefine((values, ctx) => {
    const rawBalance = values.balanceAfter?.trim() ?? "";
    if (!rawBalance) return;
    const parsed = parseDecimalInput(rawBalance);
    if (parsed === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["balanceAfter"],
        message: "Enter a valid balance",
      });
      return;
    }
    const targetBankId = values.bankId ?? CASH_CONSTANTS.BANK_ID;
    if (targetBankId === CASH_CONSTANTS.BANK_ID && parsed < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["balanceAfter"],
        message: "Cash balance cannot be negative",
      });
    }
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
