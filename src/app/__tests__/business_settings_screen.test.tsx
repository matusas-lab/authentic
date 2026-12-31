import { observer } from "@legendapp/state/react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Linking, Share } from "react-native";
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
import * as staffProvisioningService from "@/services/staff_provisioning_service";
import {
  __mockClipboardState,
  __resetClipboardMock,
} from "@/services/__mocks__/expo-clipboard";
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
      backgroundColor: "#000000",
    });

    await fireEvent.press(themeRow);
    await waitFor(() => {
      expect(themeMode$.peek()).toBe("system");
      expect(screen.getByText("System")).toBeTruthy();
      expect(
        screen.getByTestId("settings-safe-area").props.style,
      ).toMatchObject({
        backgroundColor: "#000000",
      });
    });

    await fireEvent.press(themeRow);
    await waitFor(() => {
      expect(themeMode$.peek()).toBe("light");
      expect(screen.getByText("Light")).toBeTruthy();
      expect(
        screen.getByTestId("settings-safe-area").props.style,
      ).toMatchObject({
        backgroundColor: "#ffffff",
      });
    });

    await fireEvent.press(themeRow);
    await waitFor(() => {
      expect(themeMode$.peek()).toBe("dark");
      expect(screen.getByText("Dark")).toBeTruthy();
      expect(
        screen.getByTestId("settings-safe-area").props.style,
      ).toMatchObject({
        backgroundColor: "#000000",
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
        transaction_visibility_window: "lifetime",
        is_sms_source: false,
        must_change_password: false,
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
        transaction_visibility_window: "1_day",
        is_sms_source: false,
        must_change_password: false,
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

describe("M5T2 Owner Settings — Create Staff Sheet", () => {
  const SECONDARY_BRANCH_ID = "b2000000-0000-4000-8000-000000000012";

  beforeEach(() => {
    __resetClipboardMock();
    clearAccounts();
    clearTransactions();
    const business = createBusiness({
      id: BUSINESS_ID,
      name: "Selam Mart",
      code: "SELAM_01",
      normalized_code: "selam-01",
    });
    const mainBranch = createBranch({
      id: BRANCH_ID,
      business_id: BUSINESS_ID,
      name: "Bole Branch",
      is_main: true,
    });
    businessProvider$.set({
      businesses: { [business.id]: business },
      branches: { [mainBranch.id]: mainBranch },
      activeBusinessId: business.id,
      activeBranchId: mainBranch.id,
      themeMode: "dark",
      calendarMode: "gc",
    });
    authState$.profile.set({
      id: "member-owner-1",
      business_id: BUSINESS_ID,
      role: "owner",
      display_name: "Owner",
      status: "active",
      transaction_visibility_window: "lifetime",
      is_sms_source: false,
      must_change_password: false,
    });
  });

  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
    authState$.set({
      claims: undefined,
      profile: undefined,
      isLoading: true,
    });
  });

  it("shows Staff Management entry point for owner and admin, and hides it for non-owner/non-admin roles", async () => {
    await renderWithTamagui(<BusinessSettingsScreen />);
    expect(screen.getByTestId("settings-staff-management-row")).toBeTruthy();

    await act(async () => {
      authState$.profile.set({
        id: "member-admin-1",
        business_id: BUSINESS_ID,
        role: "admin",
        display_name: "Admin",
        status: "active",
        transaction_visibility_window: "lifetime",
        is_sms_source: false,
        must_change_password: false,
      });
    });
    expect(screen.getByTestId("settings-staff-management-row")).toBeTruthy();

    await act(async () => {
      authState$.profile.set({
        id: "member-cashier-1",
        business_id: BUSINESS_ID,
        role: "cashier",
        display_name: "Cashier",
        status: "active",
        transaction_visibility_window: "1_day",
        is_sms_source: false,
        must_change_password: false,
      });
    });
    expect(screen.queryByTestId("settings-staff-management-row")).toBeNull();
  });

  it("auto-selects single-branch Main Branch, previews Staff Email live, and validates required fields", async () => {
    await renderWithTamagui(<BusinessSettingsScreen />);
    await fireEvent.press(screen.getByTestId("settings-staff-management-row"));

    await waitFor(() => {
      expect(screen.getByTestId("create-staff-sheet-title")).toBeTruthy();
    });

    // Live Staff Email preview updates as username is typed
    await fireEvent.changeText(
      screen.getByTestId("create-staff-username-input"),
      "Abebe Kebede",
    );
    expect(screen.getByTestId("create-staff-email-preview")).toHaveTextContent(
      "Staff Email: abebe.kebede@selam-01.com",
    );

    // Submit with empty display name and short password -> inline validation errors
    await fireEvent.changeText(
      screen.getByTestId("create-staff-password-input"),
      "123",
    );
    await fireEvent.press(screen.getByTestId("create-staff-submit-button"));

    await waitFor(() => {
      expect(screen.getByTestId("create-staff-display-name-error")).toHaveTextContent(
        "Staff display name is required",
      );
      expect(screen.getByTestId("create-staff-password-error")).toHaveTextContent(
        "Temporary password must be at least 6 characters",
      );
    });

    // Deselecting the single branch triggers branch validation error
    await fireEvent.press(screen.getByTestId(`create-staff-branch-${BRANCH_ID}`));
    await fireEvent.press(screen.getByTestId("create-staff-submit-button"));

    await waitFor(() => {
      expect(screen.getByTestId("create-staff-branches-error")).toHaveTextContent(
        "Select at least one branch",
      );
    });
  });

  it("renders duplicate Staff Email error inline on username without clearing other inputs", async () => {
    const createSpy = jest
      .spyOn(staffProvisioningService, "createStaffUser")
      .mockResolvedValueOnce({
        status: "error",
        code: "STAFF_EMAIL_EXISTS",
        message: 'Staff Email "abebe@selam-01.com" already exists.',
      });

    await renderWithTamagui(<BusinessSettingsScreen />);
    await fireEvent.press(screen.getByTestId("settings-staff-management-row"));

    await waitFor(() => {
      expect(screen.getByTestId("create-staff-sheet-title")).toBeTruthy();
    });

    await fireEvent.changeText(
      screen.getByTestId("create-staff-display-name-input"),
      "Abebe Kebede",
    );
    await fireEvent.changeText(
      screen.getByTestId("create-staff-username-input"),
      "abebe",
    );
    await fireEvent.changeText(
      screen.getByTestId("create-staff-password-input"),
      "TempPass123",
    );
    await fireEvent.press(screen.getByTestId("create-staff-submit-button"));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("create-staff-username-error")).toHaveTextContent(
        'Staff Email "abebe@selam-01.com" already exists.',
      );
    });

    // Other inputs remain intact
    expect(
      screen.getByTestId("create-staff-display-name-input").props.value,
    ).toBe("Abebe Kebede");
    expect(screen.getByTestId("create-staff-password-input").props.value).toBe(
      "TempPass123",
    );
  });

  it("creates a Staff account with selected role, branches, visibility, and SMS source, then displays copy/share credentials", async () => {
    const secondaryBranch = createBranch({
      id: SECONDARY_BRANCH_ID,
      business_id: BUSINESS_ID,
      name: "Piassa Branch",
      is_main: false,
    });
    businessProvider$.branches[SECONDARY_BRANCH_ID].set(secondaryBranch);

    const createSpy = jest
      .spyOn(staffProvisioningService, "createStaffUser")
      .mockResolvedValueOnce({
        status: "ok",
        data: {
          memberId: "m-1",
          userId: "u-1",
          businessId: BUSINESS_ID,
          staffEmail: "sara@selam-01.com",
          displayName: "Sara Tadesse",
          role: "manager",
          branchIds: [BRANCH_ID, SECONDARY_BRANCH_ID],
          transactionVisibilityWindow: "1_month",
          isSmsSource: true,
          mustChangePassword: true,
        },
      });
    const shareSpy = jest
      .spyOn(Share, "share")
      .mockResolvedValue({ action: Share.sharedAction });

    await renderWithTamagui(<BusinessSettingsScreen />);
    await fireEvent.press(screen.getByTestId("settings-staff-management-row"));

    await waitFor(() => {
      expect(screen.getByTestId("create-staff-sheet-title")).toBeTruthy();
    });

    await fireEvent.changeText(
      screen.getByTestId("create-staff-display-name-input"),
      "Sara Tadesse",
    );
    await fireEvent.changeText(
      screen.getByTestId("create-staff-username-input"),
      "sara",
    );
    await fireEvent.changeText(
      screen.getByTestId("create-staff-password-input"),
      "SaraPass99",
    );
    await fireEvent.press(screen.getByTestId("create-staff-role-manager"));
    await fireEvent.press(
      screen.getByTestId(`create-staff-branch-${SECONDARY_BRANCH_ID}`),
    );
    await fireEvent.press(screen.getByTestId("create-staff-visibility-1_month"));
    await fireEvent(
      screen.getByTestId("create-staff-sms-source-switch"),
      "onCheckedChange",
      true,
    );

    await fireEvent.press(screen.getByTestId("create-staff-submit-button"));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        businessId: BUSINESS_ID,
        displayName: "Sara Tadesse",
        username: "sara",
        temporaryPassword: "SaraPass99",
        role: "manager",
        branchIds: [BRANCH_ID, SECONDARY_BRANCH_ID],
        transactionVisibilityWindow: "1_month",
        isSmsSource: true,
      });
      expect(screen.getByTestId("create-staff-credentials-summary")).toBeTruthy();
      expect(screen.getByTestId("create-staff-created-email")).toHaveTextContent(
        "sara@selam-01.com",
      );
      expect(
        screen.getByTestId("create-staff-created-password"),
      ).toHaveTextContent("SaraPass99");
    });

    await fireEvent.press(screen.getByTestId("create-staff-copy-button"));
    await waitFor(() => {
      expect(__mockClipboardState.lastText).toContain("sara@selam-01.com");
      expect(__mockClipboardState.lastText).toContain("SaraPass99");
      expect(screen.getByTestId("create-staff-action-feedback")).toHaveTextContent(
        "Credentials copied to clipboard.",
      );
    });

    await fireEvent.press(screen.getByTestId("create-staff-share-button"));
    await waitFor(() => {
      expect(shareSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining("sara@selam-01.com"),
        }),
      );
    });

    await fireEvent.press(screen.getByTestId("create-staff-done-button"));
    await waitFor(() => {
      expect(screen.queryByTestId("create-staff-credentials-summary")).toBeNull();
    });
  });
});
