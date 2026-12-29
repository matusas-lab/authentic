import { observer } from "@legendapp/state/react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { router } from "expo-router";
import { Share } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { TamaguiProvider, Theme } from "tamagui";

import { SAMPLE_SMS } from "@/data/sample-sms";
import { createAccount } from "@/models/account";
import { createBranch } from "@/models/branch";
import { createBusiness } from "@/models/business";
import {
  businessProvider$,
  resolveTamaguiThemeName,
  themeMode$,
} from "@/providers/business_provider";
import { failedParseList$ } from "@/providers/failed_parse_provider";
import { clearAccounts, saveAccount } from "@/repositories/account_repository";
import {
  addFailedParse,
  clearFailedParses,
} from "@/repositories/failed_parse_repository";
import {
  clearTransactions,
  getTransactionByReference,
} from "@/repositories/transaction_repository";
import {
  listDiagnostics,
  recordDiagnostic,
  recordQuarantinedTable,
  resetDiagnosticsForTests,
} from "@/utils/device_diagnostics";
import * as reparseService from "@/services/account_transaction_reparse_service";
import tamaguiConfig from "../../../tamagui.config";
import BusinessSettingsScreen from "../(tabs)/settings";
import FailedParsingsScreen from "../(tabs)/failed-parsings";
import ToolsScreen from "../(tabs)/tools";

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

const BUSINESS_ID = "b0000000-0000-4000-8000-000000000031";
const BRANCH_ID = "b1000000-0000-4000-8000-000000000031";

const ReactiveRootTheme = observer(function ReactiveRootTheme({
  children,
}: {
  readonly children: React.ReactNode;
}) {
  const themeName = resolveTamaguiThemeName(themeMode$.get(), "dark");
  return <Theme name={themeName}>{children}</Theme>;
});

async function renderWithTamagui(ui: React.ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
        <ReactiveRootTheme>{ui}</ReactiveRootTheme>
      </TamaguiProvider>
    </SafeAreaProvider>,
  );
}

describe("Business Settings — Tools & Failed Parsings Inspector", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetDiagnosticsForTests();
    clearFailedParses();
    clearTransactions();
    clearAccounts();

    const business = createBusiness({
      id: BUSINESS_ID,
      name: "Addis Cafe",
      code: "ADDIS",
    });
    const branch = createBranch({
      id: BRANCH_ID,
      business_id: BUSINESS_ID,
      name: "Bole Branch",
      code: "BOLE",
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

    saveAccount(
      createAccount({
        business_id: BUSINESS_ID,
        branch_id: BRANCH_ID,
        bank_id: 1,
        account_match_key: "1000181714623",
        account_number_masked: "1***4623",
        account_holder_name: "Matusala",
        balance: 195.27,
        is_default: true,
      }),
    );
  });

  it("navigates from Business Settings -> Tools -> Failed Parsings, searches, retries, and clears items", async () => {
    const parseable = addFailedParse(
      {
        business_id: BUSINESS_ID,
        sender: "CBE",
        body: SAMPLE_SMS[2].rawSms,
        reason: "Temporary pattern mismatch",
        parser_version: "1.0.0",
        received_at: "2026-12-01T10:00:00.000Z",
      },
      "fp-parseable",
    );

    const unparseable = addFailedParse(
      {
        business_id: BUSINESS_ID,
        sender: "AwashBank",
        body: "Promotional announcement with no transaction details",
        reason: "No matching pattern found",
        parser_version: "1.0.0",
        received_at: "2026-12-01T09:00:00.000Z",
      },
      "fp-unparseable",
    );

    await renderWithTamagui(<BusinessSettingsScreen />);

    await fireEvent.press(screen.getByTestId("settings-tools-row"));
    expect(router.push).toHaveBeenCalledWith("/tools");

    await renderWithTamagui(<ToolsScreen />);

    await waitFor(() => {
      expect(screen.getByTestId("tools-failed-parsings-row")).toBeTruthy();
      expect(screen.getByTestId("tools-failed-parsings-count")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("tools-failed-parsings-row"));
    expect(router.push).toHaveBeenCalledWith("/failed-parsings");

    await renderWithTamagui(<FailedParsingsScreen />);

    await waitFor(() => {
      expect(screen.getByTestId("failed-parsings-search-input")).toBeTruthy();
      expect(
        screen.getByTestId(`failed-parse-card-${parseable.client_id}`),
      ).toBeTruthy();
      expect(
        screen.getByTestId(`failed-parse-card-${unparseable.client_id}`),
      ).toBeTruthy();
    });

    // Search filters visible failed parsings
    await fireEvent.changeText(
      screen.getByTestId("failed-parsings-search-input"),
      "AwashBank",
    );
    await waitFor(() => {
      expect(
        screen.queryByTestId(`failed-parse-card-${parseable.client_id}`),
      ).toBeNull();
      expect(
        screen.getByTestId(`failed-parse-card-${unparseable.client_id}`),
      ).toBeTruthy();
    });

    await fireEvent.changeText(
      screen.getByTestId("failed-parsings-search-input"),
      "",
    );
    await waitFor(() => {
      expect(
        screen.getByTestId(`failed-parse-card-${parseable.client_id}`),
      ).toBeTruthy();
    });

    // Retry single parseable entry -> resolves and creates transaction
    await fireEvent.press(
      screen.getByTestId(`failed-parse-retry-${parseable.client_id}`),
    );
    await waitFor(() => {
      expect(
        screen.queryByTestId(`failed-parse-card-${parseable.client_id}`),
      ).toBeNull();
      expect(getTransactionByReference("v2-hfHCxzIrFFkAajkLwkVD")).toBeTruthy();
      expect(failedParseList$.peek()).toHaveLength(1);
    });

    // Clear remaining entry
    await fireEvent.press(
      screen.getByTestId(`failed-parse-clear-${unparseable.client_id}`),
    );
    await waitFor(() => {
      expect(screen.getByTestId("failed-parsings-empty-state")).toBeTruthy();
      expect(failedParseList$.peek()).toHaveLength(0);
    });
  });

  it("supports Retry All and Clear All confirmation", async () => {
    addFailedParse(
      {
        business_id: BUSINESS_ID,
        sender: "CBE",
        body: SAMPLE_SMS[2].rawSms,
        reason: "No matching pattern found",
        received_at: "2026-12-01T10:00:00.000Z",
      },
      "fp-bulk-1",
    );
    addFailedParse(
      {
        business_id: BUSINESS_ID,
        sender: "DashenBank",
        body: "Your OTP is 492019",
        reason: "No matching pattern found",
        received_at: "2026-12-01T08:00:00.000Z",
      },
      "fp-bulk-2",
    );

    await renderWithTamagui(<FailedParsingsScreen />);

    await waitFor(() => {
      expect(screen.getByTestId("failed-parsings-retry-all-button")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("failed-parsings-retry-all-button"));
    await waitFor(() => {
      expect(screen.getByTestId("failed-parsings-feedback")).toBeTruthy();
      expect(failedParseList$.peek()).toHaveLength(1);
    });

    await fireEvent.press(screen.getByTestId("failed-parsings-clear-all-button"));
    await waitFor(() => {
      expect(
        screen.getByTestId("failed-parsings-confirm-clear-button"),
      ).toBeTruthy();
    });
    await fireEvent.press(
      screen.getByTestId("failed-parsings-confirm-clear-button"),
    );

    await waitFor(() => {
      expect(screen.getByTestId("failed-parsings-empty-state")).toBeTruthy();
      expect(failedParseList$.peek()).toHaveLength(0);
    });
  });

  it("displays Device Diagnostics card in Tools, shares diagnostic report, clears log, and shares failed parse sample", async () => {
    const shareSpy = jest
      .spyOn(Share, "share")
      .mockResolvedValue({ action: Share.sharedAction });

    recordDiagnostic({
      category: "headless_sms",
      code: "HEADLESS_SMS_TASK_FAILED",
      message: "Background MMKV lock",
    });
    recordQuarantinedTable({
      table: "authentic_accounts",
      quarantinedAt: "2026-12-22T00:00:00.000Z",
      byteLength: 42,
      preview: "{bad",
      reason: "Invalid JSON",
    });

    await renderWithTamagui(<ToolsScreen />);

    await waitFor(() => {
      expect(screen.getByTestId("tools-diagnostics-card")).toBeTruthy();
      expect(screen.getByTestId("tools-diagnostics-count")).toBeTruthy();
      expect(screen.getByTestId("tools-quarantine-warning")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("tools-share-diagnostics-button"));
    expect(shareSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("HEADLESS_SMS_TASK_FAILED"),
      }),
    );

    await fireEvent.press(screen.getByTestId("tools-clear-diagnostics-button"));
    expect(listDiagnostics()).toHaveLength(0);

    addFailedParse(
      {
        business_id: BUSINESS_ID,
        sender: "AwashBank",
        body: "Unparsed sample SMS body",
        reason: "No matching pattern found",
        received_at: "2026-12-01T10:00:00.000Z",
      },
      "fp-share-1",
    );

    await renderWithTamagui(<FailedParsingsScreen />);
    await fireEvent.press(screen.getByTestId("failed-parse-share-fp-share-1"));
    expect(shareSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("Unparsed sample SMS body"),
      }),
    );

    shareSpy.mockRestore();
  });

  it("handles Retry All exceptions cleanly with inline error feedback and diagnostic recording", async () => {
    addFailedParse(
      {
        business_id: BUSINESS_ID,
        sender: "CBE",
        body: "Malformed entry",
        reason: "No matching pattern found",
        received_at: "2026-12-01T10:00:00.000Z",
      },
      "fp-err-1",
    );

    const retryAllSpy = jest
      .spyOn(reparseService, "reparseFailedParses")
      .mockRejectedValueOnce(new Error("Pattern storage unavailable"));

    await renderWithTamagui(<FailedParsingsScreen />);
    await fireEvent.press(screen.getByTestId("failed-parsings-retry-all-button"));

    await waitFor(() => {
      expect(screen.getByTestId("failed-parsings-feedback")).toBeTruthy();
      expect(screen.getByText("Pattern storage unavailable")).toBeTruthy();
    });

    expect(listDiagnostics().some((d) => d.code === "FAILED_PARSINGS_RETRY_ALL_FAILED")).toBe(
      true,
    );
    retryAllSpy.mockRestore();
  });
});
