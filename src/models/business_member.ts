import { z } from "zod";
import type {
  Tables,
  TablesInsert,
  TablesUpdate,
} from "../lib/supabase/database.types";

export type BusinessMember = Tables<"business_members">;
export type BusinessMemberInsert = TablesInsert<"business_members">;
export type BusinessMemberUpdate = TablesUpdate<"business_members">;

export const TRANSACTION_VISIBILITY_WINDOWS = [
  "1_day",
  "1_week",
  "1_month",
  "3_months",
  "6_months",
  "1_year",
  "lifetime",
] as const;

export type TransactionVisibilityWindow =
  (typeof TRANSACTION_VISIBILITY_WINDOWS)[number];

export const transactionVisibilityWindowSchema = z.enum(
  TRANSACTION_VISIBILITY_WINDOWS,
);

const TRANSACTION_VISIBILITY_WINDOW_LABELS: Record<
  TransactionVisibilityWindow,
  string
> = {
  "1_day": "Today (1 day)",
  "1_week": "Last 7 days",
  "1_month": "Last 30 days",
  "3_months": "Last 3 months",
  "6_months": "Last 6 months",
  "1_year": "Last 1 year",
  lifetime: "Lifetime",
};

export function getTransactionVisibilityWindowLabel(
  window: TransactionVisibilityWindow,
): string {
  return TRANSACTION_VISIBILITY_WINDOW_LABELS[window];
}

export const BUSINESS_MEMBER_ROLES = [
  "owner",
  "admin",
  "manager",
  "cashier",
  "viewer",
] as const;

export type BusinessMemberRole = (typeof BUSINESS_MEMBER_ROLES)[number];

export const STAFF_CREATABLE_ROLES = [
  "admin",
  "manager",
  "cashier",
  "viewer",
] as const;

export type StaffCreatableRole = (typeof STAFF_CREATABLE_ROLES)[number];

export const staffCreatableRoleSchema = z.enum(STAFF_CREATABLE_ROLES);

const STAFF_ROLE_LABELS: Record<StaffCreatableRole, string> = {
  admin: "Admin",
  manager: "Manager",
  cashier: "Cashier",
  viewer: "Viewer",
};

export function getStaffRoleLabel(role: StaffCreatableRole): string {
  return STAFF_ROLE_LABELS[role];
}

export const BUSINESS_MEMBER_STATUSES = ["active", "suspended"] as const;

export type BusinessMemberStatus = (typeof BUSINESS_MEMBER_STATUSES)[number];

/**
 * Returns `true` for staff roles (`cashier`, `viewer`) whose device
 * registration/heartbeat use `SECURITY DEFINER` RPCs and whose SMS ingestion is
 * gated by `is_sms_source`.
 */
export function isRestrictedStaffRole(
  role: BusinessMemberRole | string | null | undefined,
): boolean {
  return role === "cashier" || role === "viewer";
}

export type ActiveBusinessMemberProfile = Pick<
  BusinessMember,
  "id" | "business_id" | "display_name" | "is_sms_source" | "must_change_password"
> & {
  role: BusinessMemberRole;
  status: BusinessMemberStatus;
  transaction_visibility_window: TransactionVisibilityWindow;
};

export const staffLoginFormSchema = z.object({
  staffEmail: z
    .string()
    .trim()
    .min(1, "Staff email is required")
    .email("Enter a valid staff email (e.g. name@shop.com)"),
  password: z.string().min(1, "Password is required"),
});

export type StaffLoginFormValues = z.infer<typeof staffLoginFormSchema>;

export const setPasswordFormSchema = z
  .object({
    newPassword: z
      .string()
      .min(6, "Password must be at least 6 characters")
      .max(128, "Password must be 128 characters or fewer"),
    confirmPassword: z.string().min(1, "Please confirm your password"),
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type SetPasswordFormValues = z.infer<typeof setPasswordFormSchema>;

/**
 * Normalizes a staff name or username into a valid lowercase email local part.
 */
export function normalizeStaffLocalPart(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, ".")
    .replace(/\.{2,}/g, ".")
    .replace(/^[.-]+|[.-]+$/g, "");
}

/**
 * Normalizes a Business normalized_code into a DNS-safe domain label.
 */
export function normalizeStaffDomainCode(normalizedCode: string): string {
  return normalizedCode
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Formats an Odoo-style Staff Email as `<name>@<normalized_code>.com`.
 * Returns an empty string if either local part or business code is empty.
 */
export function formatStaffEmail(name: string, normalizedCode: string): string {
  const localPart = normalizeStaffLocalPart(name);
  const domainCode = normalizeStaffDomainCode(normalizedCode);
  if (!localPart || !domainCode) {
    return "";
  }
  return `${localPart}@${domainCode}.com`;
}

export const createStaffUserInputSchema = z.object({
  businessId: z.string().uuid("Valid business ID is required"),
  displayName: z
    .string()
    .trim()
    .min(1, "Staff display name is required")
    .max(120, "Display name must be 120 characters or fewer"),
  username: z
    .string()
    .trim()
    .min(1, "Staff username is required")
    .max(64, "Username must be 64 characters or fewer"),
  temporaryPassword: z
    .string()
    .min(6, "Temporary password must be at least 6 characters")
    .max(128, "Temporary password must be 128 characters or fewer"),
  role: staffCreatableRoleSchema.default("cashier"),
  branchIds: z.array(z.string().uuid("Invalid branch ID")).optional(),
  transactionVisibilityWindow:
    transactionVisibilityWindowSchema.default("1_day"),
  isSmsSource: z.boolean().default(false),
  phone: z
    .string()
    .trim()
    .max(32, "Phone number must be 32 characters or fewer")
    .optional()
    .nullable(),
});

export type CreateStaffUserInput = z.input<typeof createStaffUserInputSchema>;
export type ParsedCreateStaffUserInput = z.infer<
  typeof createStaffUserInputSchema
>;

export interface CreatedStaffUserResult {
  memberId: string;
  userId: string;
  businessId: string;
  staffEmail: string;
  displayName: string;
  role: StaffCreatableRole;
  branchIds: string[];
  transactionVisibilityWindow: TransactionVisibilityWindow;
  isSmsSource: boolean;
  mustChangePassword: boolean;
}

export const createStaffFormSchema = z.object({
  displayName: createStaffUserInputSchema.shape.displayName,
  username: createStaffUserInputSchema.shape.username.refine(
    (val) => normalizeStaffLocalPart(val).length > 0,
    "Username must contain at least one letter or number",
  ),
  temporaryPassword: createStaffUserInputSchema.shape.temporaryPassword,
  role: staffCreatableRoleSchema,
  branchIds: z
    .array(z.string().uuid("Invalid branch ID"))
    .min(1, "Select at least one branch"),
  transactionVisibilityWindow: transactionVisibilityWindowSchema,
  isSmsSource: z.boolean(),
});

export type CreateStaffFormValues = z.infer<typeof createStaffFormSchema>;

export function formatStaffCredentialsSummary(params: {
  readonly displayName: string;
  readonly staffEmail: string;
  readonly temporaryPassword: string;
  readonly role: StaffCreatableRole;
  readonly businessName?: string | null;
}): string {
  const businessLine = params.businessName?.trim()
    ? `Business: ${params.businessName.trim()}\n`
    : "";
  return [
    `Authentic Staff Credentials (${params.displayName})`,
    `${businessLine}Role: ${getStaffRoleLabel(params.role)}`,
    `Staff Email: ${params.staffEmail}`,
    `Temporary Password: ${params.temporaryPassword}`,
    "You will be asked to change this password after signing in.",
  ].join("\n");
}
