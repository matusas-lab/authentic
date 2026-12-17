import { computed, observable } from "@legendapp/state";
import { persistObservable } from "@legendapp/state/persist";
import type { CategoryFlow } from "../models/category";
import { ObservablePersistMMKVv4 } from "../repositories/mmkv_persistence";

export const MAX_QUICK_CATEGORIZE_PER_FLOW = 3;

export interface NotificationSettingsState {
  transactionAlertsEnabled: boolean;
  failedParseAlertsEnabled: boolean;
  quickCategorizeIncomeIds: string[];
  quickCategorizeExpenseIds: string[];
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

export function formatSummaryTime(hour: number, minute: number): string {
  const clampedHour = Math.max(0, Math.min(23, Math.floor(hour)));
  const clampedMinute = Math.max(0, Math.min(59, Math.floor(minute)));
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
  const clampedHour = Math.max(0, Math.min(23, Math.floor(hour)));
  const clampedMinute = Math.max(0, Math.min(59, Math.floor(minute)));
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

export function resetNotificationSettingsForTests(): void {
  notificationSettingsProvider$.set({
    ...DEFAULT_NOTIFICATION_SETTINGS,
    quickCategorizeIncomeIds: [],
    quickCategorizeExpenseIds: [],
  });
}
