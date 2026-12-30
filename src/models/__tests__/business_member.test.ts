import {
  createStaffUserInputSchema,
  formatStaffEmail,
  getTransactionVisibilityWindowLabel,
  normalizeStaffDomainCode,
  normalizeStaffLocalPart,
  TRANSACTION_VISIBILITY_WINDOWS,
} from "../business_member";

describe("business_member model & Staff Email formatting", () => {
  it("normalizes staff local-part names into valid lowercase email local parts", () => {
    expect(normalizeStaffLocalPart("  Abebe Kebede  ")).toBe("abebe.kebede");
    expect(normalizeStaffLocalPart("Sara_T.")).toBe("sara.t");
    expect(normalizeStaffLocalPart("Dawit-01")).toBe("dawit-01");
    expect(normalizeStaffLocalPart("   ...   ")).toBe("");
  });

  it("normalizes business codes into DNS-safe domain labels", () => {
    expect(normalizeStaffDomainCode("ABYSSINIA_1234")).toBe("abyssinia-1234");
    expect(normalizeStaffDomainCode("acme")).toBe("acme");
    expect(normalizeStaffDomainCode("  My Shop__01  ")).toBe("my-shop-01");
  });

  it("formats Odoo-style Staff Email as <name>@<normalized_code>.com", () => {
    expect(formatStaffEmail("Abebe Kebede", "ABYSSINIA_1234")).toBe(
      "abebe.kebede@abyssinia-1234.com",
    );
    expect(formatStaffEmail("cashier1", "acme")).toBe("cashier1@acme.com");
    expect(formatStaffEmail("   ", "acme")).toBe("");
    expect(formatStaffEmail("abebe", "   ")).toBe("");
  });

  it("exposes all 7 Milestone 5 transaction visibility windows with labels", () => {
    expect(TRANSACTION_VISIBILITY_WINDOWS).toEqual([
      "1_day",
      "1_week",
      "1_month",
      "3_months",
      "6_months",
      "1_year",
      "lifetime",
    ]);

    expect(getTransactionVisibilityWindowLabel("1_day")).toBe("Today (1 day)");
    expect(getTransactionVisibilityWindowLabel("lifetime")).toBe("Lifetime");
  });

  it("validates createStaffUserInputSchema defaults, UUIDs, bounds, and nullable phone", () => {
    const valid = createStaffUserInputSchema.safeParse({
      businessId: "11111111-1111-4111-8111-111111111111",
      displayName: "Abebe",
      username: "abebe",
      temporaryPassword: "password123",
      phone: null,
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.role).toBe("cashier");
      expect(valid.data.transactionVisibilityWindow).toBe("1_day");
      expect(valid.data.isSmsSource).toBe(false);
    }

    expect(
      createStaffUserInputSchema.safeParse({
        businessId: "not-a-uuid",
        displayName: "Abebe",
        username: "abebe",
        temporaryPassword: "password123",
      }).success,
    ).toBe(false);

    expect(
      createStaffUserInputSchema.safeParse({
        businessId: "11111111-1111-4111-8111-111111111111",
        displayName: "Owner",
        username: "owner",
        temporaryPassword: "password123",
        role: "owner",
      }).success,
    ).toBe(false);
  });
});
