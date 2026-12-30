export const STAFF_CREATABLE_ROLES = [
  "admin",
  "manager",
  "cashier",
  "viewer",
] as const;

export type StaffCreatableRole = (typeof STAFF_CREATABLE_ROLES)[number];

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

export interface CreateStaffUserRequest {
  method: string;
  authorizationHeader: string | null | undefined;
  body: unknown;
}

export interface CreateStaffUserResponse {
  status: number;
  body: Record<string, unknown>;
}

export interface CreateStaffUserPorts {
  getCallerUser: (jwt: string) => Promise<{
    user: { id: string; email?: string | null } | null;
    error: { message: string } | null;
  }>;
  getBusiness: (businessId: string) => Promise<{
    business: {
      id: string;
      code: string;
      normalized_code: string | null;
      status: string;
      archived_at: string | null;
    } | null;
    error: { message: string } | null;
  }>;
  getCallerMembership: (
    businessId: string,
    userId: string,
  ) => Promise<{
    member: { id: string; role: string; status: string } | null;
    error: { message: string } | null;
  }>;
  listActiveBranches: (businessId: string) => Promise<{
    branches: { id: string; is_main: boolean; is_active: boolean }[];
    error: { message: string } | null;
  }>;
  isStaffEmailTaken: (email: string) => Promise<{
    taken: boolean;
    error: { message: string } | null;
  }>;
  createAuthUser: (params: {
    email: string;
    password: string;
    emailConfirm: boolean;
    appMetadata: Record<string, unknown>;
    userMetadata: Record<string, unknown>;
  }) => Promise<{
    user: { id: string; email?: string | null } | null;
    error: { message: string; code?: string } | null;
  }>;
  deleteAuthUser: (userId: string) => Promise<{
    error: { message: string } | null;
  }>;
  insertBusinessMember: (row: {
    business_id: string;
    user_id: string;
    username: string;
    normalized_username: string;
    display_name: string;
    phone: string | null;
    role: StaffCreatableRole;
    status: "active";
    transaction_visibility_window: TransactionVisibilityWindow;
    is_sms_source: boolean;
    must_change_password: true;
    created_by: string;
  }) => Promise<{
    member: { id: string } | null;
    error: { message: string; code?: string } | null;
  }>;
  deleteBusinessMember: (memberId: string) => Promise<{
    error: { message: string } | null;
  }>;
  insertBranchMemberships: (
    rows: {
      business_id: string;
      branch_id: string;
      member_id: string;
      assigned_by_member_id: string;
      is_active: true;
    }[],
  ) => Promise<{
    error: { message: string } | null;
  }>;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeStaffLocalPart(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, ".")
    .replace(/\.{2,}/g, ".")
    .replace(/^[.-]+|[.-]+$/g, "");
}

function normalizeStaffDomainCode(normalizedCode: string): string {
  return normalizedCode
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatStaffEmail(name: string, normalizedCode: string): string {
  const localPart = normalizeStaffLocalPart(name);
  const domainCode = normalizeStaffDomainCode(normalizedCode);
  if (!localPart || !domainCode) {
    return "";
  }
  return `${localPart}@${domainCode}.com`;
}

function isDuplicateEmailError(
  error: { message?: string; code?: string } | null | undefined,
): boolean {
  if (!error) return false;
  if (error.code === "23505" || error.code === "email_exists") return true;
  const msg = (error.message ?? "").toLowerCase();
  return (
    msg.includes("already exists") ||
    msg.includes("already been registered") ||
    msg.includes("duplicate")
  );
}

function extractBearerToken(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token && token.length > 0 ? token : null;
}

function duplicateStaffEmailResponse(
  staffEmail: string,
): CreateStaffUserResponse {
  return {
    status: 409,
    body: {
      error: `Staff Email "${staffEmail}" already exists.`,
      code: "STAFF_EMAIL_EXISTS",
      staffEmail,
    },
  };
}

interface ValidatedPayload {
  businessId: string;
  displayName: string;
  username: string;
  temporaryPassword: string;
  role: StaffCreatableRole;
  branchIds: string[];
  transactionVisibilityWindow: TransactionVisibilityWindow;
  isSmsSource: boolean;
  phone: string | null;
}

function validatePayload(
  raw: unknown,
): { ok: true; data: ValidatedPayload } | { ok: false; message: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, message: "Request body must be a JSON object." };
  }

  const record = raw as Record<string, unknown>;
  const businessId =
    typeof record.businessId === "string" ? record.businessId.trim() : "";
  if (!UUID_REGEX.test(businessId)) {
    return { ok: false, message: "Valid businessId is required." };
  }

  const displayName =
    typeof record.displayName === "string" ? record.displayName.trim() : "";
  if (!displayName || displayName.length > 120) {
    return {
      ok: false,
      message: "displayName must be between 1 and 120 characters.",
    };
  }

  const username =
    typeof record.username === "string" ? record.username.trim() : "";
  if (!username || username.length > 64) {
    return {
      ok: false,
      message: "username must be between 1 and 64 characters.",
    };
  }

  const temporaryPassword =
    typeof record.temporaryPassword === "string"
      ? record.temporaryPassword
      : "";
  if (temporaryPassword.length < 6 || temporaryPassword.length > 128) {
    return {
      ok: false,
      message: "temporaryPassword must be between 6 and 128 characters.",
    };
  }

  const rawRole = record.role === undefined ? "cashier" : record.role;
  if (
    typeof rawRole !== "string" ||
    !(STAFF_CREATABLE_ROLES as readonly string[]).includes(rawRole)
  ) {
    return {
      ok: false,
      message: "role must be one of admin, manager, cashier, or viewer.",
    };
  }

  const rawWindow =
    record.transactionVisibilityWindow === undefined
      ? "1_day"
      : record.transactionVisibilityWindow;
  if (
    typeof rawWindow !== "string" ||
    !(TRANSACTION_VISIBILITY_WINDOWS as readonly string[]).includes(rawWindow)
  ) {
    return {
      ok: false,
      message: "Invalid transactionVisibilityWindow.",
    };
  }

  const isSmsSource =
    record.isSmsSource === undefined ? false : record.isSmsSource;
  if (typeof isSmsSource !== "boolean") {
    return { ok: false, message: "isSmsSource must be a boolean." };
  }

  let branchIds: string[] = [];
  if (record.branchIds !== undefined && record.branchIds !== null) {
    if (!Array.isArray(record.branchIds)) {
      return { ok: false, message: "branchIds must be an array of UUIDs." };
    }
    const deduped = new Set<string>();
    for (const item of record.branchIds) {
      if (typeof item !== "string" || !UUID_REGEX.test(item.trim())) {
        return { ok: false, message: "branchIds contains an invalid UUID." };
      }
      deduped.add(item.trim());
    }
    branchIds = Array.from(deduped);
  }

  let phone: string | null = null;
  if (record.phone !== undefined && record.phone !== null) {
    if (typeof record.phone !== "string") {
      return { ok: false, message: "phone must be a string." };
    }
    const trimmedPhone = record.phone.trim();
    if (trimmedPhone.length > 32) {
      return { ok: false, message: "phone must be 32 characters or fewer." };
    }
    phone = trimmedPhone.length > 0 ? trimmedPhone : null;
  }

  return {
    ok: true,
    data: {
      businessId,
      displayName,
      username,
      temporaryPassword,
      role: rawRole as StaffCreatableRole,
      branchIds,
      transactionVisibilityWindow: rawWindow as TransactionVisibilityWindow,
      isSmsSource,
      phone,
    },
  };
}

export async function handleCreateStaffUser(
  req: CreateStaffUserRequest,
  ports: CreateStaffUserPorts,
): Promise<CreateStaffUserResponse> {
  if (req.method !== "POST") {
    return { status: 405, body: { error: "Method not allowed." } };
  }

  const token = extractBearerToken(req.authorizationHeader);
  if (!token) {
    return {
      status: 401,
      body: { error: "Missing or invalid Authorization header." },
    };
  }

  const callerRes = await ports.getCallerUser(token);
  if (callerRes.error || !callerRes.user) {
    return {
      status: 401,
      body: { error: callerRes.error?.message ?? "Unauthorized." },
    };
  }
  const caller = callerRes.user;

  const validated = validatePayload(req.body);
  if (!validated.ok) {
    return { status: 400, body: { error: validated.message } };
  }
  const input = validated.data;

  const businessRes = await ports.getBusiness(input.businessId);
  if (businessRes.error || !businessRes.business) {
    return {
      status: 404,
      body: { error: businessRes.error?.message ?? "Business not found." },
    };
  }
  const business = businessRes.business;
  if (business.status !== "active" || business.archived_at !== null) {
    return {
      status: 403,
      body: { error: "Business is suspended or archived." },
    };
  }

  const membershipRes = await ports.getCallerMembership(
    input.businessId,
    caller.id,
  );
  const callerMember = membershipRes.member;
  if (
    membershipRes.error ||
    !callerMember ||
    callerMember.status !== "active" ||
    (callerMember.role !== "owner" && callerMember.role !== "admin")
  ) {
    return {
      status: 403,
      body: {
        error: "Only an active Owner or Admin can create staff accounts.",
      },
    };
  }

  const staffEmail = formatStaffEmail(
    input.username,
    business.normalized_code ?? business.code,
  );
  if (!staffEmail) {
    return {
      status: 400,
      body: {
        error: "Unable to format Staff Email from username and business code.",
      },
    };
  }

  const takenRes = await ports.isStaffEmailTaken(staffEmail);
  if (takenRes.error) {
    return {
      status: 500,
      body: { error: takenRes.error.message },
    };
  }
  if (takenRes.taken) {
    return duplicateStaffEmailResponse(staffEmail);
  }

  const branchesRes = await ports.listActiveBranches(input.businessId);
  if (branchesRes.error) {
    return {
      status: 500,
      body: { error: branchesRes.error.message },
    };
  }

  const activeBranches = branchesRes.branches.filter((b) => b.is_active);
  if (activeBranches.length === 0) {
    return {
      status: 400,
      body: { error: "No active branches found for this business." },
    };
  }

  let resolvedBranchIds: string[];
  if (input.branchIds.length > 0) {
    const activeIds = new Set(activeBranches.map((b) => b.id));
    const allValid = input.branchIds.every((id) => activeIds.has(id));
    if (!allValid) {
      return {
        status: 400,
        body: { error: "One or more selected branches are invalid or inactive." },
      };
    }
    resolvedBranchIds = input.branchIds;
  } else if (activeBranches.length === 1) {
    resolvedBranchIds = [activeBranches[0].id];
  } else {
    return {
      status: 400,
      body: { error: "Select at least one branch for this staff member." },
    };
  }

  const authRes = await ports.createAuthUser({
    email: staffEmail,
    password: input.temporaryPassword,
    emailConfirm: true,
    appMetadata: {
      must_change_password: true,
      business_id: input.businessId,
      role: input.role,
    },
    userMetadata: {
      display_name: input.displayName,
    },
  });

  if (authRes.error || !authRes.user) {
    if (isDuplicateEmailError(authRes.error)) {
      return duplicateStaffEmailResponse(staffEmail);
    }
    return {
      status: 500,
      body: { error: authRes.error?.message ?? "Failed to create Auth user." },
    };
  }

  const createdUserId = authRes.user.id;

  const memberInsertRes = await ports.insertBusinessMember({
    business_id: input.businessId,
    user_id: createdUserId,
    username: staffEmail,
    normalized_username: staffEmail,
    display_name: input.displayName,
    phone: input.phone,
    role: input.role,
    status: "active",
    transaction_visibility_window: input.transactionVisibilityWindow,
    is_sms_source: input.isSmsSource,
    must_change_password: true,
    created_by: caller.id,
  });

  if (memberInsertRes.error || !memberInsertRes.member) {
    await ports.deleteAuthUser(createdUserId);
    if (isDuplicateEmailError(memberInsertRes.error)) {
      return duplicateStaffEmailResponse(staffEmail);
    }
    return {
      status: 500,
      body: {
        error:
          memberInsertRes.error?.message ?? "Failed to create staff member.",
      },
    };
  }

  const createdMemberId = memberInsertRes.member.id;

  const branchInsertRes = await ports.insertBranchMemberships(
    resolvedBranchIds.map((branchId) => ({
      business_id: input.businessId,
      branch_id: branchId,
      member_id: createdMemberId,
      assigned_by_member_id: callerMember.id,
      is_active: true,
    })),
  );

  if (branchInsertRes.error) {
    await ports.deleteBusinessMember(createdMemberId);
    await ports.deleteAuthUser(createdUserId);
    return {
      status: 500,
      body: { error: branchInsertRes.error.message },
    };
  }

  return {
    status: 201,
    body: {
      memberId: createdMemberId,
      userId: createdUserId,
      businessId: input.businessId,
      staffEmail,
      displayName: input.displayName,
      role: input.role,
      branchIds: resolvedBranchIds,
      transactionVisibilityWindow: input.transactionVisibilityWindow,
      isSmsSource: input.isSmsSource,
      mustChangePassword: true,
    },
  };
}
