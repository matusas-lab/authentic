import { z } from "zod";

export const categorizeTransactionFormSchema = z.object({
  category_id: z.string().nullable(),
  category_ids: z.array(z.string()),
});

export type CategorizeTransactionFormValues = z.infer<
  typeof categorizeTransactionFormSchema
>;
