import {
  createStaffUser,
  type StaffProvisioningPort,
} from "../staff_provisioning_service";

const BUSINESS_ID = "11111111-1111-4111-8111-111111111111";
const BRANCH_ID = "22222222-2222-4222-8222-222222222222";

describe("staff_provisioning_service (M5T1)", () => {
  it("rejects invalid input via Zod without calling Supabase", async () => {
    const getSession = jest.fn();
    const invokeCreateStaffUser = jest.fn();

    const result = await createStaffUser(
      {
        businessId: BUSINESS_ID,
        displayName: "   ",
        username: "abebe",
        temporaryPassword: "123",
      },
      { client: { getSession, invokeCreateStaffUser } },
    );

    expect(result.status).toBe("error");
    expect(getSession).not.toHaveBeenCalled();
    expect(invokeCreateStaffUser).not.toHaveBeenCalled();
  });

  it("returns an error when there is no active auth session", async () => {
    const invokeCreateStaffUser = jest.fn();
    const client: StaffProvisioningPort = {
      getSession: jest.fn().mockResolvedValue({
        data: { session: null },
        error: null,
      }),
      invokeCreateStaffUser,
    };

    const result = await createStaffUser(
      {
        businessId: BUSINESS_ID,
        displayName: "Abebe",
        username: "abebe",
        temporaryPassword: "TempPassword123!",
      },
      { client },
    );

    expect(result).toEqual({
      status: "error",
      message: "You must be signed in to create staff accounts.",
    });
    expect(invokeCreateStaffUser).not.toHaveBeenCalled();
  });

  it("invokes create-staff-user with defaults and returns CreatedStaffUserResult", async () => {
    const invokeCreateStaffUser = jest.fn().mockResolvedValue({
      data: {
        memberId: "33333333-3333-4333-8333-333333333333",
        userId: "44444444-4444-4444-8444-444444444444",
        businessId: BUSINESS_ID,
        staffEmail: "abebe@abyssinia-1234.com",
        displayName: "Abebe",
        role: "cashier",
        branchIds: [BRANCH_ID],
        transactionVisibilityWindow: "1_day",
        isSmsSource: false,
        mustChangePassword: true,
      },
      error: null,
    });

    const client: StaffProvisioningPort = {
      getSession: jest.fn().mockResolvedValue({
        data: { session: { access_token: "jwt-token-1" } },
        error: null,
      }),
      invokeCreateStaffUser,
    };

    const result = await createStaffUser(
      {
        businessId: BUSINESS_ID,
        displayName: "Abebe",
        username: "abebe",
        temporaryPassword: "TempPassword123!",
      },
      { client },
    );

    expect(invokeCreateStaffUser).toHaveBeenCalledWith({
      accessToken: "jwt-token-1",
      body: {
        businessId: BUSINESS_ID,
        displayName: "Abebe",
        username: "abebe",
        temporaryPassword: "TempPassword123!",
        role: "cashier",
        transactionVisibilityWindow: "1_day",
        isSmsSource: false,
      },
    });
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.data.staffEmail).toBe("abebe@abyssinia-1234.com");
      expect(result.data.mustChangePassword).toBe(true);
    }
  });

  it("passes parameterized role, branchIds, visibility window, isSmsSource, and phone", async () => {
    const invokeCreateStaffUser = jest.fn().mockResolvedValue({
      data: {
        memberId: "33333333-3333-4333-8333-333333333333",
        userId: "44444444-4444-4444-8444-444444444444",
        businessId: BUSINESS_ID,
        staffEmail: "sara@abyssinia-1234.com",
        displayName: "Sara",
        role: "manager",
        branchIds: [BRANCH_ID],
        transactionVisibilityWindow: "1_month",
        isSmsSource: true,
        mustChangePassword: true,
      },
      error: null,
    });

    const client: StaffProvisioningPort = {
      getSession: jest.fn().mockResolvedValue({
        data: { session: { access_token: "jwt-token-2" } },
        error: null,
      }),
      invokeCreateStaffUser,
    };

    const result = await createStaffUser(
      {
        businessId: BUSINESS_ID,
        displayName: "Sara",
        username: "sara",
        temporaryPassword: "TempPassword123!",
        role: "manager",
        branchIds: [BRANCH_ID],
        transactionVisibilityWindow: "1_month",
        isSmsSource: true,
        phone: "+251911000000",
      },
      { client },
    );

    expect(invokeCreateStaffUser).toHaveBeenCalledWith({
      accessToken: "jwt-token-2",
      body: {
        businessId: BUSINESS_ID,
        displayName: "Sara",
        username: "sara",
        temporaryPassword: "TempPassword123!",
        role: "manager",
        branchIds: [BRANCH_ID],
        transactionVisibilityWindow: "1_month",
        isSmsSource: true,
        phone: "+251911000000",
      },
    });
    expect(result.status).toBe("ok");
  });

  it("surfaces duplicate Staff Email error code and message from the Edge Function", async () => {
    const client: StaffProvisioningPort = {
      getSession: jest.fn().mockResolvedValue({
        data: { session: { access_token: "jwt-token-1" } },
        error: null,
      }),
      invokeCreateStaffUser: jest.fn().mockResolvedValue({
        data: null,
        error: {
          message: 'Staff Email "abebe@abyssinia-1234.com" already exists.',
          status: 409,
          code: "STAFF_EMAIL_EXISTS",
        },
      }),
    };

    const result = await createStaffUser(
      {
        businessId: BUSINESS_ID,
        displayName: "Abebe",
        username: "abebe",
        temporaryPassword: "TempPassword123!",
      },
      { client },
    );

    expect(result).toEqual({
      status: "error",
      message: 'Staff Email "abebe@abyssinia-1234.com" already exists.',
      code: "STAFF_EMAIL_EXISTS",
    });
  });
});
