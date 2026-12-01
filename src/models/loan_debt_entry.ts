import { z } from "zod";
import type {
  Tables,
  TablesInsert,
  TablesUpdate,
} from "../lib/supabase/database.types";
import { generateUuidV4, nowIsoString } from "./_id";

export type LoanDebtEntry = Tables<"loan_debt_entries">;
export type LoanDebtEntryInsert = TablesInsert<"loan_debt_entries">;
export type LoanDebtEntryUpdate = TablesUpdate<"loan_debt_entries">;

export type LoanDebtRepayment = Tables<"loan_debt_repayments">;
export type LoanDebtRepaymentInsert = TablesInsert<"loan_debt_repayments">;
export type LoanDebtRepaymentUpdate = TablesUpdate<"loan_debt_repayments">;

export const LOAN_DEBT_DIRECTIONS = ["lent", "borrowed"] as const;
export type LoanDebtDirection = (typeof LOAN_DEBT_DIRECTIONS)[number];

export const LOAN_DEBT_STATUSES = ["open", "partial", "settled"] as const;
export type LoanDebtStatus = (typeof LOAN_DEBT_STATUSES)[number];

export const LOAN_DEBT_SOURCES = ["manual", "sms"] as const;
export type LoanDebtSource = (typeof LOAN_DEBT_SOURCES)[number];

export const loanDebtDirectionSchema = z.enum(LOAN_DEBT_DIRECTIONS);
export const loanDebtStatusSchema = z.enum(LOAN_DEBT_STATUSES);
export const loanDebtSourceSchema = z.enum(LOAN_DEBT_SOURCES);

export const loanDebtEntrySchema = z.object({
  id: z.string().uuid(),
  business_id: z.string().uuid(),
  branch_id: z.string().uuid().nullable(),
  transaction_id: z.string().uuid().nullable(),
  transaction_reference: z.string().min(1),
  customer_name: z.string().min(1),
  direction: z.string().min(1),
  principal_amount: z.number().nullable(),
  source: z.string().min(1),
  status: z.string().min(1),
  return_date: z.string().nullable(),
  resolved_at: z.string().nullable(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
});

export const loanDebtRepaymentSchema = z.object({
  id: z.string().uuid(),
  business_id: z.string().uuid(),
  loan_debt_entry_id: z.string().uuid(),
  loan_debt_transaction_reference: z.string().min(1),
  repayment_transaction_id: z.string().uuid().nullable(),
  repayment_transaction_reference: z.string().min(1),
  applied_amount: z.number(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
});

export interface CreateLoanDebtEntryParams {
  id?: string;
  business_id: string;
  branch_id?: string | null;
  transaction_id?: string | null;
  transaction_reference: string;
  customer_name: string;
  direction: LoanDebtDirection | string;
  principal_amount?: number | null;
  source?: LoanDebtSource | string;
  status?: LoanDebtStatus | string;
  return_date?: string | null;
  resolved_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export function createLoanDebtEntry(
  params: CreateLoanDebtEntryParams,
): LoanDebtEntry {
  const now = nowIsoString();
  return {
    id: params.id ?? generateUuidV4(),
    business_id: params.business_id,
    branch_id: params.branch_id ?? null,
    transaction_id: params.transaction_id ?? null,
    transaction_reference: params.transaction_reference.trim(),
    customer_name: params.customer_name.trim(),
    direction: params.direction,
    principal_amount: params.principal_amount ?? null,
    source: params.source ?? "manual",
    status: params.status ?? "open",
    return_date: params.return_date ?? null,
    resolved_at: params.resolved_at ?? null,
    created_at: params.created_at ?? now,
    updated_at: params.updated_at ?? now,
  };
}

export interface CreateLoanDebtRepaymentParams {
  id?: string;
  business_id: string;
  loan_debt_entry_id: string;
  loan_debt_transaction_reference: string;
  repayment_transaction_id?: string | null;
  repayment_transaction_reference: string;
  applied_amount: number;
  created_at?: string;
  updated_at?: string;
}

export function createLoanDebtRepayment(
  params: CreateLoanDebtRepaymentParams,
): LoanDebtRepayment {
  const now = nowIsoString();
  return {
    id: params.id ?? generateUuidV4(),
    business_id: params.business_id,
    loan_debt_entry_id: params.loan_debt_entry_id,
    loan_debt_transaction_reference: params.loan_debt_transaction_reference.trim(),
    repayment_transaction_id: params.repayment_transaction_id ?? null,
    repayment_transaction_reference: params.repayment_transaction_reference.trim(),
    applied_amount: params.applied_amount,
    created_at: params.created_at ?? now,
    updated_at: params.updated_at ?? now,
  };
}
