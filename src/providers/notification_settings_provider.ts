import { computed, observable } from "@legendapp/state";
import { persistObservable } from "@legendapp/state/persist";
import type { CategoryFlow } from "../models/category";
import { ObservablePersistMMKVv4 } from "../repositories/mmkv_persistence";

export const MAX_QUICK_CATEGORIZE_PER_FLOW = 3;

export const BUSINESS_MEMBER_ROLES = [
  "owner",
  "admin",
  "manager",
  "cashier",
  "viewer",
] as const;
export type BusinessMemberRole = (typeof BUSINESS_MEMBER_ROLES)[number];

export const DEFAULT_QUICK_CATEGORIZE_ROLES: readonly BusinessMemberRole[] = [
  "owner",
];

export interface NotificationSettingsState {
  transactionAlertsEnabled: boolean;
  failedParseAlertsEnabled: boolean;
  quickCategorizeIncomeIds: string[];
  quickCategorizeExpenseIds: string[];
  quickCategorizeAllowedRoles: BusinessMemberRole[];
  dailySummaryEnabled: boolean;
  dailySummaryHour: number;
  dailySummaryMinute: number;
  weeklySummaryEnabled: boolean;
  monthlySummaryEnabled: boolean;
}

const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettingsState = {
  transactionAlertsEnabled: true,
  failedParseAlertsEnabled: true,
  quickCategorizeIncomeIds: [],
  quickCategorizeExpenseIds: [],
  quickCategorizeAllowedRoles: [...DEFAULT_QUICK_CATEGORIZE_ROLES],
  dailySummaryEnabled: true,
  dailySummaryHour: 20,
  dailySummaryMinute: 0,
  weeklySummaryEnabled: true,
  monthlySummaryEnabled: false,
};

export const notificationSettingsProvider$ =
  observable<NotificationSettingsState>({
    ...DEFAULT_NOTIFICATION_SETTINGS,
  });

persistObservable(notificationSettingsProvider$, {
  local: "authentic_notification_settings",
  pluginLocal: ObservablePersistMMKVv4,
});

export const dailySummaryTimeFormatted$ = computed(() => {
  const hour = notificationSettingsProvider$.dailySummaryHour.get();
  const minute = notificationSettingsProvider$.dailySummaryMinute.get();
  return formatSummaryTime(hour, minute);
});

function clampSummaryComponent(
  value: number,
  max: number,
  fallback: number,
): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(max, Math.floor(value)));
}

export function formatSummaryTime(hour: number, minute: number): string {
  const clampedHour = clampSummaryComponent(hour, 23, 20);
  const clampedMinute = clampSummaryComponent(minute, 59, 0);
  const period = clampedHour >= 12 ? "PM" : "AM";
  const displayHour = clampedHour % 12 === 0 ? 12 : clampedHour % 12;
  const paddedMinute = String(clampedMinute).padStart(2, "0");
  return `${displayHour}:${paddedMinute} ${period}`;
}

export function setTransactionAlertsEnabled(enabled: boolean): void {
  notificationSettingsProvider$.transactionAlertsEnabled.set(enabled);
}

export function setFailedParseAlertsEnabled(enabled: boolean): void {
  notificationSettingsProvider$.failedParseAlertsEnabled.set(enabled);
}

export function setDailySummaryEnabled(enabled: boolean): void {
  notificationSettingsProvider$.dailySummaryEnabled.set(enabled);
}

export function setDailySummaryTime(hour: number, minute: number): void {
  const clampedHour = clampSummaryComponent(hour, 23, 20);
  const clampedMinute = clampSummaryComponent(minute, 59, 0);
  notificationSettingsProvider$.dailySummaryHour.set(clampedHour);
  notificationSettingsProvider$.dailySummaryMinute.set(clampedMinute);
}

export function setWeeklySummaryEnabled(enabled: boolean): void {
  notificationSettingsProvider$.weeklySummaryEnabled.set(enabled);
}

export function setMonthlySummaryEnabled(enabled: boolean): void {
  notificationSettingsProvider$.monthlySummaryEnabled.set(enabled);
}

export function toggleQuickCategorizeCategory(
  flow: CategoryFlow,
  categoryId: string,
): boolean {
  const target$ =
    flow === "income"
      ? notificationSettingsProvider$.quickCategorizeIncomeIds
      : notificationSettingsProvider$.quickCategorizeExpenseIds;
  const current = target$.peek();

  if (current.includes(categoryId)) {
    target$.set(current.filter((id) => id !== categoryId));
    return true;
  }

  if (current.length >= MAX_QUICK_CATEGORIZE_PER_FLOW) {
    return false;
  }

  target$.set([...current, categoryId]);
  return true;
}

export function setQuickCategorizeCategories(
  flow: CategoryFlow,
  categoryIds: readonly string[],
): void {
  const target$ =
    flow === "income"
      ? notificationSettingsProvider$.quickCategorizeIncomeIds
      : notificationSettingsProvider$.quickCategorizeExpenseIds;
  target$.set(categoryIds.slice(0, MAX_QUICK_CATEGORIZE_PER_FLOW));
}

function resolveAllowedQuickCategorizeRoles(): BusinessMemberRole[] {
  const stored = notificationSettingsProvider$.quickCategorizeAllowedRoles.peek();
  return Array.isArray(stored) ? stored : [...DEFAULT_QUICK_CATEGORIZE_ROLES];
}

function isBusinessMemberRole(value: string): value is BusinessMemberRole {
  return (BUSINESS_MEMBER_ROLES as readonly string[]).includes(value);
}

export function isNotificationCategorizationAllowedForRole(
  role: BusinessMemberRole | string | null | undefined = "owner",
): boolean {
  const normalized = (role ?? "owner").trim().toLowerCase();
  if (!isBusinessMemberRole(normalized)) {
    return false;
  }
  return resolveAllowedQuickCategorizeRoles().includes(normalized);
}

export function setNotificationCategorizationRoleEnabled(
  role: BusinessMemberRole,
  enabled: boolean,
): void {
  const current = resolveAllowedQuickCategorizeRoles();
  if (enabled) {
    if (!current.includes(role)) {
      notificationSettingsProvider$.quickCategorizeAllowedRoles.set([
        ...current,
        role,
      ]);
    }
    return;
  }
  notificationSettingsProvider$.quickCategorizeAllowedRoles.set(
    current.filter((item) => item !== role),
  );
}

export function resetNotificationSettingsForTests(): void {
  notificationSettingsProvider$.set({
    ...DEFAULT_NOTIFICATION_SETTINGS,
    quickCategorizeIncomeIds: [],
    quickCategorizeExpenseIds: [],
  });
}
