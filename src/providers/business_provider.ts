import { computed, observable } from "@legendapp/state";
import { persistObservable } from "@legendapp/state/persist";
import type { Branch } from "../models/branch";
import type { Business } from "../models/business";
import { ObservablePersistMMKVv4 } from "../repositories/mmkv_persistence";

export type AppThemeMode = "system" | "light" | "dark";
export type AppCalendarMode = "gc" | "ec";

export interface BusinessProviderState {
  businesses: Record<string, Business>;
  branches: Record<string, Branch>;
  activeBusinessId: string | null;
  activeBranchId: string | null;
  themeMode?: AppThemeMode;
  calendarMode?: AppCalendarMode;
}

export const businessProvider$ = observable<BusinessProviderState>({
  businesses: {},
  branches: {},
  activeBusinessId: null,
  activeBranchId: null,
  themeMode: "dark",
  calendarMode: "gc",
});

persistObservable(businessProvider$, {
  local: "authentic_business_context",
  pluginLocal: ObservablePersistMMKVv4,
});

export const activeBusinessId$ = computed(
  () => businessProvider$.activeBusinessId.get(),
);

export const activeBranchId$ = computed(
  () => businessProvider$.activeBranchId.get(),
);

export const activeBusiness$ = computed<Business | null>(() => {
  const id = businessProvider$.activeBusinessId.get();
  if (!id) return null;
  return businessProvider$.businesses.get()[id] ?? null;
});

export const activeBranch$ = computed<Branch | null>(() => {
  const id = businessProvider$.activeBranchId.get();
  if (!id) return null;
  return businessProvider$.branches.get()[id] ?? null;
});

export const themeMode$ = computed<AppThemeMode>(
  () => businessProvider$.themeMode.get() ?? "dark",
);

export const calendarMode$ = computed<AppCalendarMode>(
  () => businessProvider$.calendarMode.get() ?? "gc",
);

export function resolveTamaguiThemeName(
  mode: AppThemeMode,
  systemColorScheme: "light" | "dark" | "unspecified" | null | undefined,
): "light" | "dark" {
  if (mode === "light") return "light";
  if (mode === "dark") return "dark";
  return systemColorScheme === "light" ? "light" : "dark";
}

export function getThemeModeLabel(mode: AppThemeMode): string {
  switch (mode) {
    case "system":
      return "System";
    case "light":
      return "Light";
    case "dark":
      return "Dark";
  }
}

export function getCalendarModeLabel(mode: AppCalendarMode): string {
  return mode === "ec" ? "EC" : "GC";
}

export function setThemeMode(mode: AppThemeMode): void {
  businessProvider$.themeMode.set(mode);
}

export function cycleThemeMode(): AppThemeMode {
  const current = businessProvider$.themeMode.peek() ?? "dark";
  const next: AppThemeMode =
    current === "system" ? "light" : current === "light" ? "dark" : "system";
  businessProvider$.themeMode.set(next);
  return next;
}

export function setCalendarMode(mode: AppCalendarMode): void {
  businessProvider$.calendarMode.set(mode);
}
