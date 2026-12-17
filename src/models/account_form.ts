import { z } from "zod";
import type { Bank } from "./bank";

export const addAccountFormSchema = z.object({
  bankId: z
    .number({ message: "Select a bank" })
    .int()
    .positive("Select a bank"),
  accountNumber: z
    .string()
    .trim()
    .min(1, "Required"),
  accountHolderName: z
    .string()
    .trim()
    .min(1, "Required"),
  syncPreviousSms: z.boolean(),
});

export type AddAccountFormValues = z.infer<typeof addAccountFormSchema>;

/**
 * Formats a masked account number for display while preserving full match keys
 * in `account_match_key`.
 */
export function formatMaskedAccountNumber(
  rawAccountNumber: string,
  bank?: Pick<Bank, "mask_pattern" | "uniform_masking" | "sim_based"> | null,
): string {
  const trimmed = rawAccountNumber.trim();
  if (!trimmed) return "";

  // Preserve already-masked user inputs such as `1***4623` or `2940****211`.
  if (/[*•#]/.test(trimmed)) {
    return trimmed;
  }

  if (bank?.sim_based === true) {
    return trimmed;
  }

  const tailLength =
    bank?.uniform_masking === true &&
    bank.mask_pattern != null &&
    bank.mask_pattern > 0
      ? bank.mask_pattern
      : 4;

  if (trimmed.length <= tailLength + 1) {
    return trimmed;
  }

  const prefix = trimmed.slice(0, 1);
  const suffix = trimmed.slice(-tailLength);
  return `${prefix}***${suffix}`;
}
