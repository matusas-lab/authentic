import {
  activeBusinessBranches$,
  businessProvider$,
  calendarMode$,
  canUsePaidFeatures$,
  cycleThemeMode,
  getCalendarModeLabel,
  getDefaultStaffBranchIds,
  getThemeModeLabel,
  isBusinessSuspended$,
  resolveTamaguiThemeName,
  setCalendarMode,
  setThemeMode,
  themeMode$,
} from "@/providers/business_provider";
import { createBranch } from "@/models/branch";
import {
  createBusiness,
  createDefaultPreauthBusiness,
} from "@/models/business";

describe("business_provider theme & calendar preferences", () => {
  beforeEach(() => {
    businessProvider$.set({
      businesses: {},
      branches: {},
      activeBusinessId: null,
      activeBranchId: null,
      themeMode: "dark",
      calendarMode: "gc",
    });
  });

  it("defaults themeMode$ to dark and calendarMode$ to gc", () => {
    expect(themeMode$.peek()).toBe("dark");
    expect(calendarMode$.peek()).toBe("gc");
  });

  it("sets and cycles themeMode through system -> light -> dark -> system", () => {
    setThemeMode("system");
    expect(themeMode$.peek()).toBe("system");

    expect(cycleThemeMode()).toBe("light");
    expect(themeMode$.peek()).toBe("light");

    expect(cycleThemeMode()).toBe("dark");
    expect(themeMode$.peek()).toBe("dark");

    expect(cycleThemeMode()).toBe("system");
    expect(themeMode$.peek()).toBe("system");
  });

  it("resolves Tamagui theme name for dark, light, and system modes", () => {
    expect(resolveTamaguiThemeName("light", "dark")).toBe("light");
    expect(resolveTamaguiThemeName("dark", "light")).toBe("dark");
    expect(resolveTamaguiThemeName("system", "light")).toBe("light");
    expect(resolveTamaguiThemeName("system", "dark")).toBe("dark");
    expect(resolveTamaguiThemeName("system", "unspecified")).toBe("dark");
    expect(resolveTamaguiThemeName("system", null)).toBe("dark");
    expect(resolveTamaguiThemeName("system", undefined)).toBe("dark");
  });

  it("sets calendarMode and formats theme/calendar labels", () => {
    setCalendarMode("ec");
    expect(calendarMode$.peek()).toBe("ec");
    expect(getCalendarModeLabel("gc")).toBe("GC");
    expect(getCalendarModeLabel("ec")).toBe("EC");

    expect(getThemeModeLabel("system")).toBe("System");
    expect(getThemeModeLabel("light")).toBe("Light");
    expect(getThemeModeLabel("dark")).toBe("Dark");
  });
});

describe("business_provider entitlement selectors", () => {
  beforeEach(() => {
    businessProvider$.set({
      businesses: {},
      branches: {},
      activeBusinessId: null,
      activeBranchId: null,
      themeMode: "dark",
      calendarMode: "gc",
    });
  });

  it("returns false for both selectors when no active business is set", () => {
    expect(isBusinessSuspended$.peek()).toBe(false);
    expect(canUsePaidFeatures$.peek()).toBe(false);
  });

  it("returns false for canUsePaidFeatures$ on the pre-auth local seed business", () => {
    const preauth = createDefaultPreauthBusiness();
    businessProvider$.businesses[preauth.id].set(preauth);
    businessProvider$.activeBusinessId.set(preauth.id);

    expect(isBusinessSuspended$.peek()).toBe(false);
    expect(canUsePaidFeatures$.peek()).toBe(false);
  });

  it("allows paid features when an authenticated business is active and gates them when suspended", () => {
    const activeBiz = createBusiness({
      id: "11111111-1111-4111-8111-111111111111",
      name: "Selam Mart",
      code: "SELAM",
      status: "active",
    });
    businessProvider$.businesses[activeBiz.id].set(activeBiz);
    businessProvider$.activeBusinessId.set(activeBiz.id);

    expect(isBusinessSuspended$.peek()).toBe(false);
    expect(canUsePaidFeatures$.peek()).toBe(true);

    businessProvider$.businesses[activeBiz.id].set({
      ...activeBiz,
      status: "suspended",
      suspension_reason: "subscription_expired",
      suspended_at: "2026-12-29T00:00:00.000Z",
    });

    expect(isBusinessSuspended$.peek()).toBe(true);
    expect(canUsePaidFeatures$.peek()).toBe(false);
  });

  it("filters activeBusinessBranches$ for the active business and resolves default staff branch IDs", () => {
    const bizId = "11111111-1111-4111-8111-111111111111";
    const otherBizId = "99999999-9999-4999-8999-999999999999";
    const mainBranch = createBranch({
      id: "22222222-2222-4222-8222-222222222221",
      business_id: bizId,
      name: "Main Branch",
      is_main: true,
      is_active: true,
    });
    const boleBranch = createBranch({
      id: "22222222-2222-4222-8222-222222222222",
      business_id: bizId,
      name: "Bole Branch",
      is_main: false,
      is_active: true,
    });
    const inactiveBranch = createBranch({
      id: "22222222-2222-4222-8222-222222222223",
      business_id: bizId,
      name: "Closed Branch",
      is_main: false,
      is_active: false,
    });
    const otherBranch = createBranch({
      id: "22222222-2222-4222-8222-222222222224",
      business_id: otherBizId,
      name: "Other Biz Branch",
      is_main: true,
      is_active: true,
    });

    businessProvider$.branches.set({
      [boleBranch.id]: boleBranch,
      [mainBranch.id]: mainBranch,
      [inactiveBranch.id]: inactiveBranch,
      [otherBranch.id]: otherBranch,
    });
    businessProvider$.activeBusinessId.set(bizId);

    const activeBranches = activeBusinessBranches$.peek();
    expect(activeBranches.map((b) => b.id)).toEqual([
      mainBranch.id,
      boleBranch.id,
    ]);

    expect(getDefaultStaffBranchIds([])).toEqual([]);
    expect(getDefaultStaffBranchIds([boleBranch])).toEqual([boleBranch.id]);
    expect(getDefaultStaffBranchIds([boleBranch, mainBranch])).toEqual([
      mainBranch.id,
    ]);
  });
});
