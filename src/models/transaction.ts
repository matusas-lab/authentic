import { z } from "zod";
import type {
  Tables,
  TablesInsert,
  TablesUpdate,
} from "../lib/supabase/database.types";
import { generateUuidV4, nowIsoString } from "./_id";

// ============================================================================
// Schema-Derived Types & Totals Exact Constants
// ============================================================================

export type Transaction = Tables<"transactions">;
export type TransactionInsert = TablesInsert<"transactions">;
export type TransactionUpdate = TablesUpdate<"transactions">;

export const manualOwnerAssignment = "manual" as const;
export const automaticOwnerAssignment = "automatic" as const;
export const defaultOwnerAssignment = "default" as const;
export const conflictingOwnerAssignment = "conflict" as const;

export const OWNER_ASSIGNMENT_SOURCE = {
  manualOwnerAssignment,
  automaticOwnerAssignment,
  defaultOwnerAssignment,
  conflictingOwnerAssignment,
} as const;

export type OwnerAssignmentSource =
  (typeof OWNER_ASSIGNMENT_SOURCE)[keyof typeof OWNER_ASSIGNMENT_SOURCE];

export const TRANSACTION_FLOW_TYPES = [
  "DIRECT_SALE",
  "DEBT_SETTLEMENT",
  "INTERNAL_TRANSFER",
  "OWNER_EQUITY",
  "SUPPLIER_EXPENSE",
  "OPERATING_EXPENSE",
] as const;

export type TransactionFlowType = (typeof TRANSACTION_FLOW_TYPES)[number];

export const TRANSACTION_TYPES = ["CREDIT", "DEBIT"] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const TRANSACTION_STATUSES = ["PENDING", "CLEARED", "SYNCED"] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

const TELEBIRR_BANK_ID = 6;
const TELEBIRR_LEG_MARKER = "__totals_tb_leg_";
const TELEBIRR_LEG_SUFFIX_RE = new RegExp(
  `${TELEBIRR_LEG_MARKER}(?:debit|credit)$`,
  "i",
);

export const ownerAssignmentSourceSchema = z.enum([
  manualOwnerAssignment,
  automaticOwnerAssignment,
  defaultOwnerAssignment,
  conflictingOwnerAssignment,
]);
export const transactionFlowTypeSchema = z.enum(TRANSACTION_FLOW_TYPES);
export const transactionTypeSchema = z.enum(TRANSACTION_TYPES);
export const transactionStatusSchema = z.enum(TRANSACTION_STATUSES);

export const transactionSchema = z.object({
  id: z.string().uuid(),
  business_id: z.string().uuid(),
  branch_id: z.string().uuid().nullable(),
  account_id: z.string().uuid().nullable(),
  bank_id: z.number().int().nullable(),
  amount: z.number(),
  currency_code: z.string().min(1),
  reference: z.string().nullable(),
  creditor: z.string().nullable(),
  receiver: z.string().nullable(),
  note: z.string().nullable(),
  type: transactionTypeSchema.nullable(),
  status: transactionStatusSchema.nullable(),
  flow_type: transactionFlowTypeSchema,
  current_balance: z.number().nullable(),
  service_charge: z.number().nullable(),
  vat: z.number().nullable(),
  disaster_recovery: z.number().nullable(),
  total_amount: z.number().nullable(),
  transaction_link: z.string().nullable(),
  account_number: z.string().nullable(),
  owner_account_number: z.string().nullable(),
  owner_assignment_source: ownerAssignmentSourceSchema.nullable(),
  category_id: z.string().nullable(),
  category_ids: z.unknown().nullable(),
  source_type: z.string().nullable(),
  source_message_id: z.string().nullable(),
  source_fingerprint: z.string().min(1),
  source_subscription_id: z.number().int().nullable(),
  source_device_id: z.string().uuid().nullable(),
  parser_version: z.string().nullable(),
  captured_at: z.string().min(1),
  sms_received_at: z.string().nullable(),
  transaction_at: z.string().nullable(),
  transaction_time_inferred: z.boolean(),
  year: z.number().int().nullable(),
  month: z.number().int().nullable(),
  day: z.number().int().nullable(),
  week: z.number().int().nullable(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
});

// ============================================================================
// Pure Category & Ownership Helpers
// ============================================================================

export interface NormalizeCategoryIdsProps {
  ids?: readonly string[] | null;
  primaryCategoryId?: string | null;
}

export interface ResolvePrimaryCategoryIdProps {
  categoryId?: string | null;
  categoryIds?: readonly string[] | null;
}

export function normalizeCategoryIds({
  ids,
  primaryCategoryId,
}: NormalizeCategoryIdsProps): string[] | null {
  const ordered: string[] = [];

  const addId = (value?: string | null): void => {
    if (typeof value !== "string") return;
    const trimmed = value.trim();
    if (!trimmed || ordered.includes(trimmed)) return;
    ordered.push(trimmed);
  };

  addId(primaryCategoryId);
  if (ids) {
    for (const id of ids) {
      addId(id);
    }
  }

  return ordered.length === 0 ? null : ordered;
}

export function resolvePrimaryCategoryId({
  categoryId,
  categoryIds,
}: ResolvePrimaryCategoryIdProps): string | null {
  if (typeof categoryId === "string" && categoryId.trim().length > 0) {
    return categoryId.trim();
  }
  const normalized = normalizeCategoryIds({ ids: categoryIds ?? null });
  return normalized && normalized.length > 0 ? normalized[0] : null;
}

export function decodeCategoryIds(raw: unknown): string[] | null {
  if (raw == null) return null;

  if (Array.isArray(raw)) {
    return normalizeCategoryIds({
      ids: raw.map((item) => (item == null ? "" : String(item))),
    });
  }

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return decodeCategoryIds(parsed);
      }
    } catch {
      // Fallback to comma-separated parsing
    }
    return normalizeCategoryIds({ ids: trimmed.split(",") });
  }

  return null;
}

export function selectedCategoryIds(
  tx: Pick<Transaction, "category_id" | "category_ids">,
): string[] {
  const decoded = decodeCategoryIds(tx.category_ids);
  return (
    normalizeCategoryIds({
      ids: decoded,
      primaryCategoryId: tx.category_id,
    }) ?? []
  );
}

export function includesCategory(
  tx: Pick<Transaction, "category_id" | "category_ids">,
  id: string | null | undefined,
): boolean {
  if (typeof id !== "string" || !id.trim()) return false;
  return selectedCategoryIds(tx).includes(id.trim());
}

export function displayReference(
  tx: Pick<Transaction, "bank_id" | "reference">,
): string {
  const value = tx.reference?.trim() ?? "";
  if (tx.bank_id !== TELEBIRR_BANK_ID) return value;
  return value.replace(TELEBIRR_LEG_SUFFIX_RE, "");
}

export function hasManualOwnerAssignment(
  tx: Pick<Transaction, "owner_assignment_source">,
): boolean {
  return tx.owner_assignment_source === manualOwnerAssignment;
}

// ============================================================================
// Calendar Buckets (Africa/Addis_Ababa UTC+3)
// ============================================================================

const ADDIS_ABABA_OFFSET_MS = 3 * 60 * 60 * 1000;

export function computeAddisAbabaCalendarBuckets(isoTimestamp: string): {
  year: number;
  month: number;
  day: number;
  week: number;
} | null {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return null;

  const shifted = new Date(parsed.getTime() + ADDIS_ABABA_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();

  // ISO-8601 week number in shifted UTC
  const dayNum = shifted.getUTCDay() || 7;
  const thursday = new Date(
    Date.UTC(year, shifted.getUTCMonth(), day + 4 - dayNum),
  );
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const week = Math.ceil(
    ((thursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7,
  );

  return { year, month, day, week };
}

// ============================================================================
// Factory & Immutable Copy Helper
// ============================================================================

export interface CreateTransactionParams {
  id?: string;
  business_id: string;
  branch_id?: string | null;
  account_id?: string | null;
  bank_id?: number | null;
  amount: number;
  currency_code?: string;
  reference?: string | null;
  creditor?: string | null;
  receiver?: string | null;
  note?: string | null;
  type?: TransactionType | string | null;
  status?: TransactionStatus | string | null;
  flow_type?: TransactionFlowType | string;
  current_balance?: number | null;
  service_charge?: number | null;
  vat?: number | null;
  disaster_recovery?: number | null;
  total_amount?: number | null;
  transaction_link?: string | null;
  account_number?: string | null;
  owner_account_number?: string | null;
  owner_assignment_source?: OwnerAssignmentSource | string | null;
  category_id?: string | null;
  category_ids?: readonly string[] | null;
  source_type?: string | null;
  source_message_id?: string | null;
  source_fingerprint: string;
  source_subscription_id?: number | null;
  source_device_id?: string | null;
  parser_version?: string | null;
  captured_at?: string;
  sms_received_at?: string | null;
  transaction_at?: string | null;
  transaction_time_inferred?: boolean;
  year?: number | null;
  month?: number | null;
  day?: number | null;
  week?: number | null;
  created_at?: string;
  updated_at?: string;
}

export function createTransaction(
  params: CreateTransactionParams,
): Transaction {
  const now = nowIsoString();
  const capturedAt = params.captured_at ?? now;
  const effectiveTime = params.transaction_at ?? params.sms_received_at ?? capturedAt;
  const buckets = computeAddisAbabaCalendarBuckets(effectiveTime);

  const primaryCategoryId = resolvePrimaryCategoryId({
    categoryId: params.category_id,
    categoryIds: params.category_ids,
  });
  const normalizedCategoryIds = normalizeCategoryIds({
    ids: params.category_ids,
    primaryCategoryId,
  });

  return {
    id: params.id ?? generateUuidV4(),
    business_id: params.business_id,
    branch_id: params.branch_id ?? null,
    account_id: params.account_id ?? null,
    bank_id: params.bank_id ?? null,
    amount: params.amount,
    currency_code: params.currency_code ?? "ETB",
    reference: params.reference ?? null,
    creditor: params.creditor ?? null,
    receiver: params.receiver ?? null,
    note: params.note ?? null,
    type: params.type ?? null,
    status: params.status ?? null,
    flow_type: params.flow_type ?? "DIRECT_SALE",
    current_balance: params.current_balance ?? null,
    service_charge: params.service_charge ?? null,
    vat: params.vat ?? null,
    disaster_recovery: params.disaster_recovery ?? null,
    total_amount: params.total_amount ?? null,
    transaction_link: params.transaction_link ?? null,
    account_number: params.account_number ?? null,
    owner_account_number: params.owner_account_number ?? null,
    owner_assignment_source: params.owner_assignment_source ?? null,
    category_id: primaryCategoryId,
    category_ids: normalizedCategoryIds,
    source_type: params.source_type ?? null,
    source_message_id: params.source_message_id ?? null,
    source_fingerprint: params.source_fingerprint,
    source_subscription_id: params.source_subscription_id ?? null,
    source_device_id: params.source_device_id ?? null,
    parser_version: params.parser_version ?? null,
    captured_at: capturedAt,
    sms_received_at: params.sms_received_at ?? null,
    transaction_at: params.transaction_at ?? null,
    transaction_time_inferred: params.transaction_time_inferred ?? false,
    year: params.year ?? buckets?.year ?? null,
    month: params.month ?? buckets?.month ?? null,
    day: params.day ?? buckets?.day ?? null,
    week: params.week ?? buckets?.week ?? null,
    created_at: params.created_at ?? now,
    updated_at: params.updated_at ?? now,
  };
}

export interface CopyTransactionWithPatch extends Partial<Transaction> {
  clearCategoryId?: boolean;
  clearCategoryIds?: boolean;
  clearNote?: boolean;
  clearOwnerAccountNumber?: boolean;
}

export function copyTransactionWith(
  tx: Transaction,
  patch: CopyTransactionWithPatch,
): Transaction {
  let nextCategoryId = tx.category_id;
  let nextCategoryIds = decodeCategoryIds(tx.category_ids);

  if (patch.clearCategoryId || patch.clearCategoryIds) {
    nextCategoryId = null;
    nextCategoryIds = null;
  } else if (patch.category_ids !== undefined) {
    const incoming = decodeCategoryIds(patch.category_ids);
    const currentPrimaryStillSelected =
      patch.category_id === undefined &&
      tx.category_id !== null &&
      (incoming?.includes(tx.category_id) ?? false);
    const preferredPrimary =
      patch.category_id !== undefined
        ? patch.category_id
        : currentPrimaryStillSelected
          ? tx.category_id
          : null;
    nextCategoryId = resolvePrimaryCategoryId({
      categoryId: preferredPrimary,
      categoryIds: incoming,
    });
    nextCategoryIds = normalizeCategoryIds({
      ids: incoming,
      primaryCategoryId: nextCategoryId,
    });
  } else if (patch.category_id !== undefined) {
    nextCategoryId = resolvePrimaryCategoryId({
      categoryId: patch.category_id,
      categoryIds: [],
    });
    nextCategoryIds = normalizeCategoryIds({
      ids: nextCategoryId ? [nextCategoryId] : [],
      primaryCategoryId: nextCategoryId,
    });
  }

  const {
    clearCategoryId: _ccid,
    clearCategoryIds: _ccids,
    clearNote,
    clearOwnerAccountNumber,
    ...restPatch
  } = patch;

  return {
    ...tx,
    ...restPatch,
    note: clearNote ? null : (restPatch.note !== undefined ? restPatch.note : tx.note),
    owner_account_number: clearOwnerAccountNumber
      ? null
      : restPatch.owner_account_number !== undefined
        ? restPatch.owner_account_number
        : tx.owner_account_number,
    category_id: nextCategoryId,
    category_ids: nextCategoryIds,
    updated_at: restPatch.updated_at ?? nowIsoString(),
  };
}

// ============================================================================
// Temporary #3 Compatibility Aliases (removed in Issue #3)
// ============================================================================

/** @deprecated Temporary camelCase alias for #3-scoped SMS files. */
export interface LegacyTransaction {
  amount: number;
  reference: string;
  creditor?: string | null;
  receiver?: string | null;
  note?: string | null;
  time?: string | null;
  status?: TransactionStatus | string | null;
  currentBalance?: string | null;
  bankId?: number | null;
  type?: TransactionType | string | null;
  transactionLink?: string | null;
  accountNumber?: string | null;
  categoryId?: number | null;
  categoryIds?: number[] | null;
  selectedCategoryIds?: number[] | null;
  profileId?: number | null;
  serviceCharge?: number | null;
  vat?: number | null;
  sourceType?: string | null;
  sourceMessageId?: string | null;
  sourceFingerprint?: string | null;
}

/** @deprecated Temporary camelCase factory for #3-scoped SMS files. */
export function createLegacyTransaction(
  props: LegacyTransaction,
): LegacyTransaction {
  return {
    ...props,
    creditor: props.creditor ?? null,
    receiver: props.receiver ?? null,
    note: props.note ?? null,
    time: props.time ?? null,
    status: props.status ?? null,
    currentBalance: props.currentBalance ?? null,
    bankId: props.bankId ?? null,
    type: props.type ?? null,
    transactionLink: props.transactionLink ?? null,
    accountNumber: props.accountNumber ?? null,
    categoryId: props.categoryId ?? null,
    categoryIds: props.categoryIds ?? null,
    selectedCategoryIds: props.selectedCategoryIds ?? props.categoryIds ?? [],
    profileId: props.profileId ?? null,
    serviceCharge: props.serviceCharge ?? null,
    vat: props.vat ?? null,
    sourceType: props.sourceType ?? null,
    sourceMessageId: props.sourceMessageId ?? null,
    sourceFingerprint: props.sourceFingerprint ?? null,
  };
}

/** @deprecated Temporary camelCase copy helper for #3-scoped SMS files. */
export function copyLegacyTransactionWith(
  tx: LegacyTransaction,
  patch: Partial<LegacyTransaction> & {
    clearCategoryId?: boolean;
    clearCategoryIds?: boolean;
    clearNote?: boolean;
  },
): LegacyTransaction {
  const { clearCategoryId, clearCategoryIds, clearNote, ...rest } = patch;
  return createLegacyTransaction({
    ...tx,
    ...rest,
    note: clearNote ? null : (rest.note ?? tx.note),
    categoryId: clearCategoryId || clearCategoryIds ? null : (rest.categoryId ?? tx.categoryId),
    categoryIds: clearCategoryId || clearCategoryIds ? null : (rest.categoryIds ?? tx.categoryIds),
  });
}

/** @deprecated Temporary camelCase JSON parser for #3-scoped SMS files. */
export function createLegacyTransactionFromJson(
  json: Record<string, unknown>,
): LegacyTransaction {
  const toNum = (v: unknown): number => {
    if (typeof v === "number") return Number.isFinite(v) ? v : 0;
    if (typeof v === "string") {
      const parsed = parseFloat(v.replace(/,/g, "").trim());
      return Number.isNaN(parsed) ? 0 : parsed;
    }
    return 0;
  };
  const toNumOrNull = (v: unknown): number | null => {
    if (v == null) return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string") {
      const parsed = parseFloat(v.replace(/,/g, "").trim());
      return Number.isNaN(parsed) ? null : parsed;
    }
    return null;
  };
  const toStrOrNull = (v: unknown): string | null =>
    v == null ? null : String(v);

  return createLegacyTransaction({
    amount: toNum(json["amount"]),
    reference: json["reference"] != null ? String(json["reference"]) : "",
    creditor: toStrOrNull(json["creditor"]),
    receiver: toStrOrNull(json["receiver"]),
    note: toStrOrNull(json["note"]),
    time: toStrOrNull(json["time"]),
    status: toStrOrNull(json["status"]),
    currentBalance: toStrOrNull(json["currentBalance"]),
    bankId: toNumOrNull(json["bankId"]),
    type: toStrOrNull(json["type"]),
    transactionLink: toStrOrNull(json["transactionLink"]),
    accountNumber: toStrOrNull(json["accountNumber"]),
    categoryId: toNumOrNull(json["categoryId"]),
    profileId: toNumOrNull(json["profileId"]),
    serviceCharge: toNumOrNull(json["serviceCharge"]),
    vat: toNumOrNull(json["vat"]),
    sourceType: toStrOrNull(json["sourceType"]),
    sourceMessageId: toStrOrNull(json["sourceMessageId"]),
    sourceFingerprint: toStrOrNull(json["sourceFingerprint"]),
  });
}
