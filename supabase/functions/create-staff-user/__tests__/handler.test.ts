import {
  type CreateStaffUserPorts,
  handleCreateStaffUser,
} from "../handler";

const BUSINESS_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_UID = "22222222-2222-4222-8222-222222222222";
const OWNER_MEMBER_ID = "33333333-3333-4333-8333-333333333333";
const MAIN_BRANCH_ID = "44444444-4444-4444-8444-444444444444";
const SECOND_BRANCH_ID = "55555555-5555-4555-8555-555555555555";
const CREATED_UID = "66666666-6666-4666-8666-666666666666";
const CREATED_MEMBER_ID = "77777777-7777-4777-8777-777777777777";

function makeRequest(body: unknown, authHeader = "Bearer valid-jwt") {
  return {
    method: "POST",
    authorizationHeader: authHeader,
    body,
  };
}

function makePorts(
  overrides: Partial<CreateStaffUserPorts> = {},
): CreateStaffUserPorts {
  return {
    getCallerUser: jest.fn().mockResolvedValue({
      user: { id: OWNER_UID, email: "owner@example.com" },
      error: null,
    }),
    getBusiness: jest.fn().mockResolvedValue({
      business: {
        id: BUSINESS_ID,
        code: "ABYSSINIA_1234",
        normalized_code: "abyssinia_1234",
        status: "active",
        archived_at: null,
      },
      error: null,
    }),
    getCallerMembership: jest.fn().mockResolvedValue({
      member: {
        id: OWNER_MEMBER_ID,
        role: "owner",
        status: "active",
      },
      error: null,
    }),
    listActiveBranches: jest.fn().mockResolvedValue({
      branches: [{ id: MAIN_BRANCH_ID, is_main: true, is_active: true }],
      error: null,
    }),
    isStaffEmailTaken: jest.fn().mockResolvedValue({
      taken: false,
      error: null,
    }),
    createAuthUser: jest.fn().mockResolvedValue({
      user: { id: CREATED_UID, email: "abebe@abyssinia-1234.com" },
      error: null,
    }),
    deleteAuthUser: jest.fn().mockResolvedValue({ error: null }),
    insertBusinessMember: jest.fn().mockResolvedValue({
      member: { id: CREATED_MEMBER_ID },
      error: null,
    }),
    deleteBusinessMember: jest.fn().mockResolvedValue({ error: null }),
    insertBranchMemberships: jest.fn().mockResolvedValue({ error: null }),
    ...overrides,
  };
}

describe("create-staff-user Edge Function handler (M5T1)", () => {
  it("rejects requests without a valid Bearer JWT", async () => {
    const ports = makePorts();
    const res = await handleCreateStaffUser(
      makeRequest(
        {
          businessId: BUSINESS_ID,
          displayName: "Abebe",
          username: "abebe",
          temporaryPassword: "password123",
        },
        "",
      ),
      ports,
    );

    expect(res.status).toBe(401);
    expect(ports.createAuthUser).not.toHaveBeenCalled();
  });

  it("rejects callers who are not active owner or admin", async () => {
    const ports = makePorts({
      getCallerMembership: jest.fn().mockResolvedValue({
        member: { id: "m-cashier", role: "cashier", status: "active" },
        error: null,
      }),
    });

    const res = await handleCreateStaffUser(
      makeRequest({
        businessId: BUSINESS_ID,
        displayName: "Abebe",
        username: "abebe",
        temporaryPassword: "password123",
      }),
      ports,
    );

    expect(res.status).toBe(403);
    expect(ports.createAuthUser).not.toHaveBeenCalled();
  });

  it("rejects staff creation when the Business is suspended or archived", async () => {
    const ports = makePorts({
      getBusiness: jest.fn().mockResolvedValue({
        business: {
          id: BUSINESS_ID,
          code: "ABYSSINIA_1234",
          normalized_code: "abyssinia_1234",
          status: "suspended",
          archived_at: null,
        },
        error: null,
      }),
    });

    const res = await handleCreateStaffUser(
      makeRequest({
        businessId: BUSINESS_ID,
        displayName: "Abebe",
        username: "abebe",
        temporaryPassword: "password123",
      }),
      ports,
    );

    expect(res.status).toBe(403);
    expect(ports.createAuthUser).not.toHaveBeenCalled();
  });

  it("rejects duplicate Staff Email across business_members and auth.users with 409", async () => {
    const ports = makePorts({
      isStaffEmailTaken: jest.fn().mockResolvedValue({
        taken: true,
        error: null,
      }),
    });

    const res = await handleCreateStaffUser(
      makeRequest({
        businessId: BUSINESS_ID,
        displayName: "Abebe",
        username: "abebe",
        temporaryPassword: "password123",
      }),
      ports,
    );

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAFF_EMAIL_EXISTS",
      staffEmail: "abebe@abyssinia-1234.com",
    });
    expect(ports.createAuthUser).not.toHaveBeenCalled();
  });

  it("defaults role to cashier, visibility to 1_day, isSmsSource to false, mustChangePassword to true, and assigns Main Branch for single-branch Businesses", async () => {
    const ports = makePorts();

    const res = await handleCreateStaffUser(
      makeRequest({
        businessId: BUSINESS_ID,
        displayName: "Abebe Kebede",
        username: "abebe",
        temporaryPassword: "TempPass123!",
      }),
      ports,
    );

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      memberId: CREATED_MEMBER_ID,
      userId: CREATED_UID,
      businessId: BUSINESS_ID,
      staffEmail: "abebe@abyssinia-1234.com",
      displayName: "Abebe Kebede",
      role: "cashier",
      branchIds: [MAIN_BRANCH_ID],
      transactionVisibilityWindow: "1_day",
      isSmsSource: false,
      mustChangePassword: true,
    });

    expect(ports.createAuthUser).toHaveBeenCalledWith({
      email: "abebe@abyssinia-1234.com",
      password: "TempPass123!",
      emailConfirm: true,
      appMetadata: {
        must_change_password: true,
        business_id: BUSINESS_ID,
        role: "cashier",
      },
      userMetadata: {
        display_name: "Abebe Kebede",
      },
    });

    expect(ports.insertBusinessMember).toHaveBeenCalledWith({
      business_id: BUSINESS_ID,
      user_id: CREATED_UID,
      username: "abebe@abyssinia-1234.com",
      normalized_username: "abebe@abyssinia-1234.com",
      display_name: "Abebe Kebede",
      phone: null,
      role: "cashier",
      status: "active",
      transaction_visibility_window: "1_day",
      is_sms_source: false,
      must_change_password: true,
      created_by: OWNER_UID,
    });

    expect(ports.insertBranchMemberships).toHaveBeenCalledWith([
      {
        business_id: BUSINESS_ID,
        branch_id: MAIN_BRANCH_ID,
        member_id: CREATED_MEMBER_ID,
        assigned_by_member_id: OWNER_MEMBER_ID,
        is_active: true,
      },
    ]);
  });

  it("supports parameterized role, custom visibility window, isSmsSource, and explicit branchIds", async () => {
    const ports = makePorts({
      listActiveBranches: jest.fn().mockResolvedValue({
        branches: [
          { id: MAIN_BRANCH_ID, is_main: true, is_active: true },
          { id: SECOND_BRANCH_ID, is_main: false, is_active: true },
        ],
        error: null,
      }),
    });

    const res = await handleCreateStaffUser(
      makeRequest({
        businessId: BUSINESS_ID,
        displayName: "Sara",
        username: "sara",
        temporaryPassword: "TempPass123!",
        role: "manager",
        branchIds: [MAIN_BRANCH_ID, SECOND_BRANCH_ID],
        transactionVisibilityWindow: "1_month",
        isSmsSource: true,
        phone: "+251911000000",
      }),
      ports,
    );

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      role: "manager",
      branchIds: [MAIN_BRANCH_ID, SECOND_BRANCH_ID],
      transactionVisibilityWindow: "1_month",
      isSmsSource: true,
      mustChangePassword: true,
    });
  });

  it("rolls back the Auth user if business_members insert fails", async () => {
    const ports = makePorts({
      insertBusinessMember: jest.fn().mockResolvedValue({
        member: null,
        error: { message: "db error", code: "50000" },
      }),
    });

    const res = await handleCreateStaffUser(
      makeRequest({
        businessId: BUSINESS_ID,
        displayName: "Abebe",
        username: "abebe",
        temporaryPassword: "TempPass123!",
      }),
      ports,
    );

    expect(res.status).toBe(500);
    expect(ports.deleteAuthUser).toHaveBeenCalledWith(CREATED_UID);
  });

  it("rolls back business_members and Auth user if branch_memberships insert fails", async () => {
    const ports = makePorts({
      insertBranchMemberships: jest.fn().mockResolvedValue({
        error: { message: "branch insert failed" },
      }),
    });

    const res = await handleCreateStaffUser(
      makeRequest({
        businessId: BUSINESS_ID,
        displayName: "Abebe",
        username: "abebe",
        temporaryPassword: "TempPass123!",
      }),
      ports,
    );

    expect(res.status).toBe(500);
    expect(ports.deleteBusinessMember).toHaveBeenCalledWith(CREATED_MEMBER_ID);
    expect(ports.deleteAuthUser).toHaveBeenCalledWith(CREATED_UID);
  });
});
