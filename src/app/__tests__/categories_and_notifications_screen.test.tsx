import { observer } from "@legendapp/state/react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { TamaguiProvider, Theme } from "tamagui";

import { createAutoCategoryRule } from "@/models/auto_category_rule";
import { createBranch } from "@/models/branch";
import { createBusiness } from "@/models/business";
import { autoCategoryRuleProvider$ } from "@/providers/auto_category_rule_provider";
import {
  businessProvider$,
  resolveTamaguiThemeName,
  themeMode$,
} from "@/providers/business_provider";
import { categoryProvider$ } from "@/providers/category_provider";
import {
  notificationSettingsProvider$,
  resetNotificationSettingsForTests,
} from "@/providers/notification_settings_provider";
import { upsertAutoCategoryRule } from "@/repositories/auto_category_rule_repository";
import { clearCategories } from "@/repositories/category_repository";
import tamaguiConfig from "../../../tamagui.config";
import BusinessSettingsScreen from "../(tabs)/settings";
import CategoriesScreen from "../(tabs)/categories";
import NotificationsScreen from "../(tabs)/notifications";

jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  },
  useLocalSearchParams: jest.fn(() => ({})),
}));

jest.mock("expo-notifications", () => ({
  AndroidNotificationPriority: { MAX: "max" },
  AndroidImportance: { MAX: 5 },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn().mockResolvedValue(null),
  getPermissionsAsync: jest.fn().mockResolvedValue({ granted: false }),
  requestPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  scheduleNotificationAsync: jest.fn().mockResolvedValue("id-1"),
  dismissNotificationAsync: jest.fn().mockResolvedValue(undefined),
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const BUSINESS_ID = "b0000000-0000-4000-8000-000000000021";
const BRANCH_ID = "b1000000-0000-4000-8000-000000000021";

const ReactiveRootTheme = observer(function ReactiveRootTheme({
  children,
}: {
  readonly children: React.ReactNode;
}) {
  const themeName = resolveTamaguiThemeName(themeMode$.get(), "dark");
  return <Theme name={themeName}>{children}</Theme>;
});

function renderWithTamagui(ui: React.ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
        <ReactiveRootTheme>{ui}</ReactiveRootTheme>
      </TamaguiProvider>
    </SafeAreaProvider>,
  );
}

describe("M2-09 Business Settings — Categories & Notifications Preferences", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearCategories();
    autoCategoryRuleProvider$.byId.set({});
    autoCategoryRuleProvider$.enabled.set(true);
    resetNotificationSettingsForTests();

    const business = createBusiness({
      id: BUSINESS_ID,
      name: "Abebe Trading",
      code: "ABEBE",
    });
    const branch = createBranch({
      id: BRANCH_ID,
      business_id: BUSINESS_ID,
      name: "Merkato Branch",
      is_main: true,
    });
    businessProvider$.set({
      businesses: { [business.id]: business },
      branches: { [branch.id]: branch },
      activeBusinessId: business.id,
      activeBranchId: branch.id,
      themeMode: "dark",
      calendarMode: "gc",
    });
  });

  it("navigates to Categories, renders BUILT-IN, CUSTOM, and AUTO-CATEGORIZATION sections, creates, updates, and archives a category", async () => {
    const rule = createAutoCategoryRule({
      business_id: BUSINESS_ID,
      category_id: "c0000000-0000-4000-8000-000000000004",
      counterparty: "ELISABIT BELAY",
      flow: "expense",
    });
    upsertAutoCategoryRule(rule);

    await renderWithTamagui(<BusinessSettingsScreen />);

    await fireEvent.press(screen.getByTestId("settings-categories-row"));
    expect(router.push).toHaveBeenCalledWith("/categories");

    await renderWithTamagui(<CategoriesScreen />);

    expect(screen.getByText("Categories")).toBeTruthy();
    expect(screen.getByText("Expenses")).toBeTruthy();
    expect(screen.getByText("Income")).toBeTruthy();
    expect(screen.getByText("BUILT-IN")).toBeTruthy();
    expect(screen.getByText("CUSTOM")).toBeTruthy();
    expect(screen.getByText("AUTO-CATEGORIZATION")).toBeTruthy();
    expect(
      screen.getAllByText("Inventory & Supplies").length,
    ).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("No custom expense categories yet.")).toBeTruthy();
    expect(screen.getByText("ELISABIT BELAY")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("categories-tab-income"));
    expect(screen.getByText("Sales / Revenue")).toBeTruthy();
    expect(screen.getByText("No custom income categories yet.")).toBeTruthy();
    expect(screen.getByText("No auto-categorization rules yet.")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("categories-tab-expense"));
    await fireEvent.press(screen.getByTestId("categories-add-button"));

    await waitFor(() => {
      expect(screen.getByTestId("category-editor-title")).toBeTruthy();
    });

    // Validation error on empty name
    await fireEvent.press(screen.getByTestId("category-save-button"));
    await waitFor(() => {
      expect(screen.getByText("Category name is required")).toBeTruthy();
    });

    // Create a new category
    await fireEvent.changeText(
      screen.getByTestId("category-name-input"),
      "Packaging Materials",
    );
    await fireEvent.press(screen.getByTestId("category-type-essential"));
    await fireEvent.press(screen.getByTestId("category-save-button"));

    await waitFor(() => {
      expect(screen.getByText("Packaging Materials")).toBeTruthy();
    });

    const created = Object.values(categoryProvider$.byId.peek()).find(
      (c) => c.name === "Packaging Materials",
    );
    expect(created).toBeDefined();
    expect(created?.essential).toBe(true);

    // Edit the created category
    await fireEvent.press(screen.getByTestId(`category-row-${created!.id}`));
    await waitFor(() => {
      expect(screen.getByTestId("category-name-input")).toBeTruthy();
    });
    await fireEvent.changeText(
      screen.getByTestId("category-name-input"),
      "Boxes & Bags",
    );
    await fireEvent.press(screen.getByTestId("category-save-button"));

    await waitFor(() => {
      expect(screen.getByText("Boxes & Bags")).toBeTruthy();
    });

    // Archive the custom category
    await fireEvent.press(screen.getByTestId(`category-row-${created!.id}`));
    await waitFor(() => {
      expect(screen.getByTestId("category-archive-button")).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId("category-archive-button"));

    await waitFor(() => {
      expect(screen.queryByText("Boxes & Bags")).toBeNull();
    });
    expect(categoryProvider$.byId.peek()[created!.id]?.is_active).toBe(false);

    // Toggle auto-categorization and delete rule
    await fireEvent(
      screen.getByTestId("categories-auto-categorize-switch"),
      "onCheckedChange",
      false,
    );
    expect(autoCategoryRuleProvider$.enabled.peek()).toBe(false);

    await fireEvent.press(screen.getByTestId(`auto-rule-delete-${rule.id}`));
    await waitFor(() => {
      expect(screen.queryByText("ELISABIT BELAY")).toBeNull();
    });

    // Back to Business Settings
    await fireEvent.press(screen.getByTestId("categories-back-button"));
    expect(router.back).toHaveBeenCalled();
  }, 15000);

  it("navigates to Notifications, renders all 4 sections, persists preferences, and requests permissions", async () => {
    await renderWithTamagui(<BusinessSettingsScreen />);

    await fireEvent.press(screen.getByTestId("settings-notifications-row"));
    expect(router.push).toHaveBeenCalledWith("/notifications");

    await renderWithTamagui(<NotificationsScreen />);

    expect(screen.getByText("Notifications")).toBeTruthy();
    expect(screen.getByText("ALERTS")).toBeTruthy();
    expect(screen.getByText("QUICK CATEGORIZE")).toBeTruthy();
    expect(screen.getByText("SPENDING SUMMARIES")).toBeTruthy();
    expect(screen.getByText("PERMISSIONS")).toBeTruthy();
    expect(screen.getByText("Battery optimization")).toBeTruthy();

    await waitFor(() => {
      expect(
        screen.getByText("Not granted — tap to enable notifications"),
      ).toBeTruthy();
    });

    // Toggle alerts & summaries
    await fireEvent(
      screen.getByTestId("notif-transaction-alerts-switch"),
      "onCheckedChange",
      false,
    );
    await fireEvent(
      screen.getByTestId("notif-failed-parse-switch"),
      "onCheckedChange",
      false,
    );
    await fireEvent(
      screen.getByTestId("notif-weekly-summary-switch"),
      "onCheckedChange",
      false,
    );
    await fireEvent(
      screen.getByTestId("notif-monthly-summary-switch"),
      "onCheckedChange",
      true,
    );

    // Cycle summary time (8:00 PM -> 9:00 PM)
    await fireEvent.press(screen.getByTestId("notif-summary-time-row"));

    // Send test daily summary
    await fireEvent.press(screen.getByTestId("notif-test-daily-row"));
    await waitFor(() => {
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalled();
      expect(screen.getByTestId("notif-test-feedback")).toBeTruthy();
    });

    // Open Quick Income Categories sheet, select 1 category, and save
    await fireEvent.press(screen.getByTestId("notif-quick-income-row"));
    await waitFor(() => {
      expect(screen.getByText("Quick Income Categories")).toBeTruthy();
    });
    await fireEvent.press(
      screen.getByTestId(
        "quick-cat-option-c0000000-0000-4000-8000-000000000001",
      ),
    );
    await fireEvent.press(screen.getByTestId("quick-cat-save-button"));

    // Open Quick Expense Categories sheet, select 1 category, and save
    await fireEvent.press(screen.getByTestId("notif-quick-expense-row"));
    await waitFor(() => {
      expect(screen.getByText("Quick Expense Categories")).toBeTruthy();
    });
    await fireEvent.press(
      screen.getByTestId(
        "quick-cat-option-c0000000-0000-4000-8000-000000000004",
      ),
    );
    await fireEvent.press(screen.getByTestId("quick-cat-save-button"));

    // Toggle Manager / Finance role access ON while Cashier remains OFF
    await fireEvent(
      screen.getByTestId("notif-role-switch-manager"),
      "onCheckedChange",
      true,
    );

    const prefs = notificationSettingsProvider$.peek();
    expect(prefs.transactionAlertsEnabled).toBe(false);
    expect(prefs.failedParseAlertsEnabled).toBe(false);
    expect(prefs.weeklySummaryEnabled).toBe(false);
    expect(prefs.monthlySummaryEnabled).toBe(true);
    expect(prefs.dailySummaryHour).toBe(21);
    expect(prefs.quickCategorizeIncomeIds).toContain(
      "c0000000-0000-4000-8000-000000000001",
    );
    expect(prefs.quickCategorizeExpenseIds).toContain(
      "c0000000-0000-4000-8000-000000000004",
    );
    expect(prefs.quickCategorizeAllowedRoles).toEqual(["owner", "manager"]);

    // Request permission
    await fireEvent.press(screen.getByTestId("notif-enable-permission-button"));
    await waitFor(() => {
      expect(Notifications.requestPermissionsAsync).toHaveBeenCalled();
      expect(screen.getByText("Granted — notifications enabled")).toBeTruthy();
    });

    // Back to Business Settings
    await fireEvent.press(screen.getByTestId("notifications-back-button"));
    expect(router.back).toHaveBeenCalled();
  }, 15000);

  it("shows error notice when test summary scheduling returns null and exposes Open Settings when denied", async () => {
    await renderWithTamagui(<NotificationsScreen />);

    await waitFor(() => {
      expect(screen.getByTestId("notif-open-settings-button")).toBeTruthy();
    });

    const openSettingsSpy = jest
      .spyOn(Linking, "openSettings")
      .mockResolvedValueOnce();
    await fireEvent.press(screen.getByTestId("notif-open-settings-button"));
    expect(openSettingsSpy).toHaveBeenCalledTimes(1);
    openSettingsSpy.mockRestore();

    const scheduleSpy = jest
      .spyOn(Notifications, "scheduleNotificationAsync")
      .mockRejectedValue(new Error("API 24 schedule failure"));
    await fireEvent.press(screen.getByTestId("notif-test-daily-row"));
    await waitFor(() => {
      expect(screen.getByTestId("notif-test-feedback")).toBeTruthy();
      expect(
        screen.getByText(/Could not send sample daily summary/i),
      ).toBeTruthy();
    });
    expect(screen.queryByText("Sample daily summary sent")).toBeNull();
    scheduleSpy.mockRestore();
  });
});
