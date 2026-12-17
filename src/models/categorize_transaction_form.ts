import { z } from "zod";

export const categorizeTransactionFormSchema = z.object({
  category_id: z.string().nullable(),
});

export type CategorizeTransactionFormValues = z.infer<
  typeof categorizeTransactionFormSchema
>;
