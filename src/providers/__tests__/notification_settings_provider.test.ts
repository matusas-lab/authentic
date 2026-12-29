import {
  BUILTIN_CATEGORY_SEEDS,
  createCategory,
} from "@/models/category";
import { categoryFormSchema } from "@/models/category_form";
import { categoryProvider$ } from "@/providers/category_provider";
import {
  MAX_QUICK_CATEGORIZE_PER_FLOW,
  dailySummaryTimeFormatted$,
  formatSummaryTime,
  isNotificationCategorizationAllowedForRole,
  notificationSettingsProvider$,
  resetNotificationSettingsForTests,
  setDailySummaryEnabled,
  setDailySummaryTime,
  setFailedParseAlertsEnabled,
  setMonthlySummaryEnabled,
  setNotificationCategorizationRoleEnabled,
  setTransactionAlertsEnabled,
  setWeeklySummaryEnabled,
  toggleQuickCategorizeCategory,
} from "@/providers/notification_settings_provider";
import {
  clearCategories,
  deactivateCategory,
  ensureDefaultCategories,
  saveCategoryFromForm,
} from "@/repositories/category_repository";

describe("M2-09 Notification Settings Provider & Category Repository Helpers", () => {
  beforeEach(() => {
    resetNotificationSettingsForTests();
    clearCategories();
  });

  it("persists alert and summary preference toggles and formats daily summary time", () => {
    expect(notificationSettingsProvider$.transactionAlertsEnabled.get()).toBe(true);
    expect(dailySummaryTimeFormatted$.get()).toBe("8:00 PM");

    setTransactionAlertsEnabled(false);
    setFailedParseAlertsEnabled(false);
    setDailySummaryEnabled(false);
    setDailySummaryTime(21, 30);
    setWeeklySummaryEnabled(false);
    setMonthlySummaryEnabled(true);

    const state = notificationSettingsProvider$.get();
    expect(state.transactionAlertsEnabled).toBe(false);
    expect(state.failedParseAlertsEnabled).toBe(false);
    expect(state.dailySummaryEnabled).toBe(false);
    expect(state.dailySummaryHour).toBe(21);
    expect(state.dailySummaryMinute).toBe(30);
    expect(state.weeklySummaryEnabled).toBe(false);
    expect(state.monthlySummaryEnabled).toBe(true);
    expect(dailySummaryTimeFormatted$.get()).toBe("9:30 PM");
    expect(formatSummaryTime(0, 5)).toBe("12:05 AM");
  });

  it("enforces max 3 quick-categorize categories per flow and allows toggling off", () => {
    expect(MAX_QUICK_CATEGORIZE_PER_FLOW).toBe(3);

    expect(toggleQuickCategorizeCategory("income", "cat-1")).toBe(true);
    expect(toggleQuickCategorizeCategory("income", "cat-2")).toBe(true);
    expect(toggleQuickCategorizeCategory("income", "cat-3")).toBe(true);
    expect(toggleQuickCategorizeCategory("income", "cat-4")).toBe(false);

    expect(notificationSettingsProvider$.quickCategorizeIncomeIds.get()).toEqual([
      "cat-1",
      "cat-2",
      "cat-3",
    ]);

    expect(toggleQuickCategorizeCategory("income", "cat-2")).toBe(true);
    expect(notificationSettingsProvider$.quickCategorizeIncomeIds.get()).toEqual([
      "cat-1",
      "cat-3",
    ]);
  });

  it("validates categoryFormSchema, creates/updates custom categories, and protects built-ins from deactivation", () => {
    const invalid = categoryFormSchema.safeParse({
      name: "   ",
      flow: "expense",
      type: "regular",
      recurring: false,
      is_cogs: false,
      is_tax_deductible: false,
      icon_key: "tag",
      color_key: "blue",
    });
    expect(invalid.success).toBe(false);

    const created = saveCategoryFromForm({
      values: {
        name: "Packaging",
        flow: "expense",
        type: "essential",
        recurring: true,
        is_cogs: true,
        is_tax_deductible: false,
        description: "Boxes and bags",
        icon_key: "cart",
        color_key: "amber",
      },
    });
    expect(created.name).toBe("Packaging");
    expect(created.essential).toBe(true);
    expect(created.is_cogs).toBe(true);
    expect(categoryProvider$.byId[created.id].get()?.name).toBe("Packaging");

    const updated = saveCategoryFromForm({
      existing: created,
      values: {
        name: "Shipping & Packaging",
        flow: "expense",
        type: "regular",
        recurring: false,
        is_cogs: false,
        is_tax_deductible: true,
        description: "",
        icon_key: "car",
        color_key: "green",
      },
    });
    expect(updated.id).toBe(created.id);
    expect(updated.name).toBe("Shipping & Packaging");
    expect(updated.is_tax_deductible).toBe(true);

    expect(deactivateCategory(created.id)).toBe(true);
    expect(categoryProvider$.byId[created.id].get()?.is_active).toBe(false);

    ensureDefaultCategories();
    const builtinId = BUILTIN_CATEGORY_SEEDS[0].id;
    expect(deactivateCategory(builtinId)).toBe(false);

    const customIncome = createCategory({
      business_id: created.business_id,
      name: "Consulting",
      flow: "income",
    });
    expect(customIncome.flow).toBe("income");
  });

  it("defaults notification categorization to owner only and allows toggling other roles", () => {
    expect(isNotificationCategorizationAllowedForRole("owner")).toBe(true);
    expect(isNotificationCategorizationAllowedForRole("manager")).toBe(false);
    expect(isNotificationCategorizationAllowedForRole("cashier")).toBe(false);

    setNotificationCategorizationRoleEnabled("manager", true);
    expect(isNotificationCategorizationAllowedForRole("manager")).toBe(true);
    expect(isNotificationCategorizationAllowedForRole("cashier")).toBe(false);

    setNotificationCategorizationRoleEnabled("manager", false);
    expect(isNotificationCategorizationAllowedForRole("manager")).toBe(false);
  });
});
