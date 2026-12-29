import { observer } from "@legendapp/state/react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { TamaguiProvider, Theme } from "tamagui";
import { createAccount } from "@/models/account";
import { createBranch } from "@/models/branch";
import { createBusiness } from "@/models/business";
import { createTransaction } from "@/models/transaction";
import { authState$ } from "@/providers/auth_provider";
import {
  businessProvider$,
  calendarMode$,
  resolveTamaguiThemeName,
  themeMode$,
} from "@/providers/business_provider";
import { clearAccounts, saveAccount } from "@/repositories/account_repository";
import {
  clearTransactions,
  upsertTransaction,
} from "@/repositories/transaction_repository";
import { formatCalendarDate } from "@/utils/date_formatter";
import tamaguiConfig from "../../../tamagui.config";
import MoneyScreen from "../(tabs)/money";
import BusinessSettingsScreen from "../(tabs)/settings";

jest.mock("expo-router", () => ({
  useLocalSearchParams: jest.fn(() => ({})),
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const BUSINESS_ID = "b0000000-0000-4000-8000-000000000011";
const BRANCH_ID = "b1000000-0000-4000-8000-000000000011";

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

describe("M2-08 Business Settings, Theme & kenat GC/EC Calendar", () => {
  beforeEach(() => {
    clearAccounts();
    clearTransactions();
    const business = createBusiness({
      id: BUSINESS_ID,
      name: "Selam Mart",
      code: "SELAM",
    });
    const branch = createBranch({
      id: BRANCH_ID,
      business_id: BUSINESS_ID,
      name: "Bole Branch",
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

  it("displays Active Business Context and grouped preference cards", async () => {
    await renderWithTamagui(<BusinessSettingsScreen />);

    expect(screen.getByText("Business Settings")).toBeTruthy();
    expect(screen.getByText("Selam Mart")).toBeTruthy();
    expect(screen.getByText("Bole Branch")).toBeTruthy();
    expect(screen.getByText("Active")).toBeTruthy();

    expect(screen.getByText("PREFERENCES")).toBeTruthy();
    expect(screen.getByText("Theme")).toBeTruthy();
    expect(screen.getByTestId("settings-calendar-row")).toBeTruthy();
    expect(screen.getByText("Categories")).toBeTruthy();
    expect(screen.getByText("Notifications")).toBeTruthy();
    expect(screen.getByText("Tools")).toBeTruthy();
    expect(screen.getByText("Dark")).toBeTruthy();
    expect(screen.getByText("GC")).toBeTruthy();
  });

  it("falls back to My Shop and Main Branch when activeBusiness$ is null", async () => {
    businessProvider$.set({
      businesses: {},
      branches: {},
      activeBusinessId: null,
      activeBranchId: null,
      themeMode: "dark",
      calendarMode: "gc",
    });

    await renderWithTamagui(<BusinessSettingsScreen />);

    expect(screen.getByText("My Shop")).toBeTruthy();
    expect(screen.getByText("Main Branch")).toBeTruthy();
  });

  it("cycles Theme preference (Dark -> System -> Light -> Dark), persists in businessProvider$, and updates resolved Tamagui theme colors", async () => {
    await renderWithTamagui(<BusinessSettingsScreen />);

    const themeRow = screen.getByTestId("settings-theme-row");
    expect(screen.getByTestId("settings-safe-area").props.style).toMatchObject({
      backgroundColor: "hsla(0, 0%, 0%, 1)",
    });

    await fireEvent.press(themeRow);
    await waitFor(() => {
      expect(themeMode$.peek()).toBe("system");
      expect(screen.getByText("System")).toBeTruthy();
      expect(
        screen.getByTestId("settings-safe-area").props.style,
      ).toMatchObject({
        backgroundColor: "hsla(0, 0%, 0%, 1)",
      });
    });

    await fireEvent.press(themeRow);
    await waitFor(() => {
      expect(themeMode$.peek()).toBe("light");
      expect(screen.getByText("Light")).toBeTruthy();
      expect(
        screen.getByTestId("settings-safe-area").props.style,
      ).toMatchObject({
        backgroundColor: "hsla(0, 0%, 100%, 1)",
      });
    });

    await fireEvent.press(themeRow);
    await waitFor(() => {
      expect(themeMode$.peek()).toBe("dark");
      expect(screen.getByText("Dark")).toBeTruthy();
      expect(
        screen.getByTestId("settings-safe-area").props.style,
      ).toMatchObject({
        backgroundColor: "hsla(0, 0%, 0%, 1)",
      });
    });
  });

  it("switches Calendar between GC and EC via CalendarPickerSheet and persists choice", async () => {
    await renderWithTamagui(<BusinessSettingsScreen />);

    await fireEvent.press(screen.getByTestId("settings-calendar-row"));
    await waitFor(() => {
      expect(screen.getByText("Gregorian Calendar (GC)")).toBeTruthy();
      expect(screen.getByText("Ethiopian Calendar (EC)")).toBeTruthy();
    });

    // Select EC then cancel -> remains GC
    await fireEvent.press(screen.getByTestId("calendar-option-ec"));
    await fireEvent.press(screen.getByTestId("calendar-cancel-button"));
    await waitFor(() => {
      expect(calendarMode$.peek()).toBe("gc");
      expect(screen.getByText("GC")).toBeTruthy();
    });

    // Re-open, select EC, and apply -> persists EC
    await fireEvent.press(screen.getByTestId("settings-calendar-row"));
    await waitFor(() => {
      expect(screen.getByText("Ethiopian Calendar (EC)")).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId("calendar-option-ec"));
    await fireEvent.press(screen.getByTestId("calendar-apply-button"));

    await waitFor(() => {
      expect(calendarMode$.peek()).toBe("ec");
      expect(screen.getByText("EC")).toBeTruthy();
    });
  });

  it("formats transaction date headers across Money > Activity when switching between GC and EC", async () => {
    const account = createAccount({
      business_id: BUSINESS_ID,
      branch_id: BRANCH_ID,
      bank_id: 1,
      account_match_key: "1000181714623",
      account_number_masked: "1***4623",
      account_holder_name: "Matusala",
      balance: 2500,
    });
    saveAccount(account);

    const txDate = new Date(2025, 8, 11, 10, 0, 0);
    const tx = createTransaction({
      business_id: BUSINESS_ID,
      branch_id: BRANCH_ID,
      bank_id: 1,
      account_id: account.id,
      type: "CREDIT",
      amount: 1200,
      reference: "FT-EC-2018",
      source_fingerprint: "fp-ec-2018",
      creditor: "Abebe Kebede",
      transaction_at: txDate.toISOString(),
      captured_at: txDate.toISOString(),
    });
    upsertTransaction(tx);

    const expectedGc = formatCalendarDate(txDate, "gc");
    const expectedEc = formatCalendarDate(txDate, "ec");

    await renderWithTamagui(<MoneyScreen />);
    expect(screen.getByText(expectedGc)).toBeTruthy();

    await act(async () => {
      businessProvider$.calendarMode.set("ec");
    });
    await waitFor(() => {
      expect(screen.getByText(expectedEc)).toBeTruthy();
    });
  });
});

describe("M4T9-3 Live Business status badge & owner reactivation request card", () => {
  beforeEach(() => {
    clearAccounts();
    clearTransactions();
    authState$.set({
      claims: { sub: "user-owner-1" },
      profile: {
        id: "member-1",
        business_id: BUSINESS_ID,
        role: "owner",
        display_name: "Owner",
        status: "active",
      },
      isLoading: false,
    });
    const business = createBusiness({
      id: BUSINESS_ID,
      name: "Selam Mart",
      code: "SELAM",
      status: "active",
    });
    const branch = createBranch({
      id: BRANCH_ID,
      business_id: BUSINESS_ID,
      name: "Bole Branch",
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

  afterEach(() => {
    cleanup();
    authState$.set({
      claims: undefined,
      profile: undefined,
      isLoading: true,
    });
  });

  it("renders live Active/Suspended status badge and shows owner-only reactivation card when suspended", async () => {
    await renderWithTamagui(<BusinessSettingsScreen />);

    expect(screen.getByTestId("business-status-badge")).toBeTruthy();
    expect(screen.getByText("Active")).toBeTruthy();
    expect(screen.queryByTestId("business-reactivation-card")).toBeNull();

    await act(async () => {
      const current = businessProvider$.businesses[BUSINESS_ID].peek();
      businessProvider$.businesses[BUSINESS_ID].set({
        ...current,
        status: "suspended",
        suspension_reason: "subscription_expired",
        suspended_at: "2026-12-29T00:00:00.000Z",
      });
    });

    await waitFor(() => {
      expect(screen.getByText("Suspended")).toBeTruthy();
      expect(screen.getByTestId("business-reactivation-card")).toBeTruthy();
      expect(screen.getByText("Subscription expired")).toBeTruthy();
      expect(screen.getByTestId("request-reactivation-button")).toBeTruthy();
    });
  });

  it("hides the owner reactivation request card for non-owner members", async () => {
    await act(async () => {
      const current = businessProvider$.businesses[BUSINESS_ID].peek();
      businessProvider$.businesses[BUSINESS_ID].set({
        ...current,
        status: "suspended",
        suspension_reason: "payment_failed",
        suspended_at: "2026-12-29T00:00:00.000Z",
      });
      authState$.profile.set({
        id: "member-2",
        business_id: BUSINESS_ID,
        role: "cashier",
        display_name: "Cashier",
        status: "active",
      });
    });

    await renderWithTamagui(<BusinessSettingsScreen />);

    expect(screen.getByText("Suspended")).toBeTruthy();
    expect(screen.queryByTestId("business-reactivation-card")).toBeNull();
  });

  it("opens a prefilled reactivation support request when the owner presses Request Reactivation", async () => {
    const openUrlSpy = jest
      .spyOn(Linking, "openURL")
      .mockResolvedValue(true as never);

    try {
      await act(async () => {
        const current = businessProvider$.businesses[BUSINESS_ID].peek();
        businessProvider$.businesses[BUSINESS_ID].set({
          ...current,
          status: "suspended",
          suspension_reason: "admin_suspended",
          suspended_at: "2026-12-29T00:00:00.000Z",
        });
      });

      await renderWithTamagui(<BusinessSettingsScreen />);

      await fireEvent.press(screen.getByTestId("request-reactivation-button"));

      await waitFor(() => {
        expect(openUrlSpy).toHaveBeenCalledTimes(1);
        const url = openUrlSpy.mock.calls[0]?.[0] ?? "";
        expect(url).toContain("mailto:support@authentic.et");
        expect(url).toContain("Selam%20Mart");
        expect(url).toContain(BUSINESS_ID);
        expect(screen.getByTestId("reactivation-request-feedback")).toBeTruthy();
      });
    } finally {
      openUrlSpy.mockRestore();
    }
  });
});
