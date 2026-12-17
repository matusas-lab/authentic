import {
  businessProvider$,
  calendarMode$,
  cycleThemeMode,
  getCalendarModeLabel,
  getThemeModeLabel,
  resolveTamaguiThemeName,
  setCalendarMode,
  setThemeMode,
  themeMode$,
} from "@/providers/business_provider";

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
