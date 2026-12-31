import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { useLocalSearchParams } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { TamaguiProvider } from "tamagui";
import type { SmsIngestionPorts } from "@/services/sms_service";
import tamaguiConfig from "../../../tamagui.config";
import { createAccount } from "@/models/account";
import { createTransaction } from "@/models/transaction";
import { accountProvider$ } from "@/providers/account_provider";
import { transactionList$ } from "@/providers/transaction_provider";
import { setShowBalance } from "@/providers/ui_preferences_provider";
import { clearAccounts, saveAccount } from "@/repositories/account_repository";
import { initializeDefaultBusinessContext } from "@/repositories/business_repository";
import { clearFailedParses } from "@/repositories/failed_parse_repository";
import {
  clearTransactions,
  upsertTransaction,
} from "@/repositories/transaction_repository";
import { clearTransactionSourceSms } from "@/repositories/transaction_source_sms_repository";
import { clearDetectedBanksCache } from "@/services/bank_detection_service";
import MoneyScreen from "../(tabs)/money";

jest.mock("expo-router", () => ({
  useLocalSearchParams: jest.fn(() => ({ tab: "accounts" })),
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

type InboxReader = NonNullable<SmsIngestionPorts["inboxReader"]>;

function renderMoneyAccounts(inboxReader?: InboxReader) {
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
        <MoneyScreen ports={inboxReader ? { inboxReader } : undefined} />
      </TamaguiProvider>
    </SafeAreaProvider>,
  );
}

describe("M2-02 Money > Accounts Grid, Auto-Detected Banks & AddAccountSheet", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ tab: "accounts" });
    initializeDefaultBusinessContext();
    clearTransactions();
    clearTransactionSourceSms();
    clearFailedParses();
    clearAccounts();
    clearDetectedBanksCache();
    setShowBalance(false);
  });

  it("renders TOTAL BALANCE summary with privacy eye toggle and configured Bank cards", async () => {
    const cbeAcc = createAccount({
      business_id: "00000000-0000-4000-8000-000000000001",
      branch_id: null,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala",
      balance: 2500,
      include_in_totals: true,
    });
    saveAccount(cbeAcc);
    upsertTransaction(
      createTransaction({
        business_id: "00000000-0000-4000-8000-000000000001",
        account_id: cbeAcc.id,
        bank_id: 1,
        amount: 2500,
        type: "CREDIT",
        source_fingerprint: "fp-cbe-1",
      }),
    );

    const fakeInboxReader: InboxReader = jest.fn(async () => []);
    await renderMoneyAccounts(fakeInboxReader);

    expect(screen.getByText("Bank BALANCE")).toBeTruthy();
    expect(screen.getAllByText("***").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByTestId("etb-currency-logo").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("1 Bank | 1 Account | 1 Transaction")).toBeTruthy();
    expect(screen.getByText("CBE")).toBeTruthy();
    expect(screen.getByText("*****")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Toggle balance visibility"));
    expect(screen.getAllByText("2,500.00").length).toBeGreaterThanOrEqual(1);
  });

  it("shows auto-detected unconfigured Banks, opens prefilled AddAccountSheet, validates, and saves new Account", async () => {
    const fakeInboxReader: InboxReader = jest.fn(async () => [
      {
        id: "201",
        originatingAddress: "DashenBank",
        body: "Dear Feysel, you have transferred ETB 2,000.00 from your account 2940****211.",
        timestamp: Date.now() - 2000,
      },
      {
        id: "202",
        originatingAddress: "DashenBank",
        body: "Dear Feysel, your account 2940****211 was credited.",
        timestamp: Date.now() - 4000,
      },
    ]);

    await renderMoneyAccounts(fakeInboxReader);

    await waitFor(() => {
      expect(screen.getByText("Dashen")).toBeTruthy();
      expect(screen.getByText("2 messages")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("Tap to add"));

    await waitFor(() => {
      expect(screen.getByText("Dashen Bank")).toBeTruthy();
      expect(screen.queryByText("Dual-SIM Slot")).toBeNull();
      expect(screen.queryByText("Default Account")).toBeNull();
    });

    // Validation: touch & clear required fields -> inline error visible & Add Account button disabled
    const accountNumberInput = screen.getByLabelText("Account Number");
    const holderNameInput = screen.getByLabelText("Account Holder Name");
    await fireEvent.changeText(accountNumberInput, "");
    await fireEvent.changeText(holderNameInput, "");

    await waitFor(() => {
      expect(screen.getAllByText("Required").length).toBeGreaterThanOrEqual(1);
    });

    // Fill valid values and toggle Sync SMS History
    await fireEvent.changeText(accountNumberInput, "2940****211");
    await fireEvent.changeText(holderNameInput, "Feysel Sied");
    await fireEvent.press(screen.getByLabelText("Sync SMS History"));

    await waitFor(() => {
      const submitBtn = screen.getByLabelText("Submit Add Account");
      expect(submitBtn.props["aria-disabled"]).toBe(false);
    });

    await fireEvent.press(screen.getByLabelText("Submit Add Account"));

    await waitFor(() => {
      const dashenAccounts = Object.values(accountProvider$.byId.peek()).filter(
        (a) => a.bank_id === 4,
      );
      expect(dashenAccounts).toHaveLength(1);
      expect(dashenAccounts[0].account_holder_name).toBe("Feysel Sied");
      expect(dashenAccounts[0].account_number_masked).toBe("2940****211");
      expect(dashenAccounts[0].is_default).toBe(true);
    });
  });

  it("opens AddAccountSheet from Add Account card, switches bank via selector, and registers account", async () => {
    const fakeInboxReader: InboxReader = jest.fn(async () => []);
    await renderMoneyAccounts(fakeInboxReader);

    await fireEvent.press(screen.getByText("Add Account"));

    await waitFor(() => {
      expect(screen.getByLabelText("Select Bank")).toBeTruthy();
    });

    await fireEvent.press(screen.getByLabelText("Select Bank"));

    await waitFor(() => {
      expect(screen.getByText("Commercial Bank Of Ethiopia")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("Commercial Bank Of Ethiopia"));
    await fireEvent.changeText(
      screen.getByLabelText("Account Number"),
      "1000181714623",
    );
    await fireEvent.changeText(
      screen.getByLabelText("Account Holder Name"),
      "Matusala Abrha",
    );
    await fireEvent.press(screen.getByLabelText("Sync SMS History"));

    await waitFor(() => {
      const submitBtn = screen.getByLabelText("Submit Add Account");
      expect(submitBtn.props["aria-disabled"]).toBe(false);
    });

    await fireEvent.press(screen.getByLabelText("Submit Add Account"));

    await waitFor(() => {
      const cbeAccounts = Object.values(accountProvider$.byId.peek()).filter(
        (a) => a.bank_id === 1,
      );
      expect(cbeAccounts).toHaveLength(1);
      expect(cbeAccounts[0].account_number_masked).toBe("1***623");
      expect(cbeAccounts[0].account_match_key).toBe("1000181714623");
    });
  });

  it("triggers historical SMS sync when Sync SMS History stays enabled on AddAccountSheet submit", async () => {
    const fakeInboxReader: InboxReader = jest.fn(async () => [
      {
        id: "cbe-hist-1",
        originatingAddress: "CBE",
        body: "Dear Matusala Abrha Alemayoh You have received ETB 2,500.00 from account 1***8132 (Abubeker Demissise Shewanega) to your account 1***4623. Your current balance is ETB2,695.27. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxzIrFFkAajkLwkVD",
        timestamp: Date.now() - 5000,
      },
    ]);

    await renderMoneyAccounts(fakeInboxReader);

    await fireEvent.press(screen.getByText("Add Account"));
    await waitFor(() => {
      expect(screen.getByLabelText("Select Bank")).toBeTruthy();
    });

    await fireEvent.press(screen.getByLabelText("Select Bank"));
    await waitFor(() => {
      expect(screen.getByText("Commercial Bank Of Ethiopia")).toBeTruthy();
    });
    await fireEvent.press(screen.getByText("Commercial Bank Of Ethiopia"));

    await fireEvent.changeText(
      screen.getByLabelText("Account Number"),
      "1000181714623",
    );
    await fireEvent.changeText(
      screen.getByLabelText("Account Holder Name"),
      "Matusala Abrha",
    );

    await waitFor(() => {
      const submitBtn = screen.getByLabelText("Submit Add Account");
      expect(submitBtn.props["aria-disabled"]).toBe(false);
    });

    await fireEvent.press(screen.getByLabelText("Submit Add Account"));

    await waitFor(() => {
      expect(transactionList$.get().length).toBeGreaterThanOrEqual(1);
    });

    await fireEvent.press(screen.getByLabelText("Toggle balance visibility"));
    expect(screen.getAllByText("2,695.27").length).toBeGreaterThanOrEqual(1);
  });

  it("displays an inline detection banner when inbox bank detection fails with READ_SMS permission denial", async () => {
    const deniedInboxReader: InboxReader = jest.fn(async () => {
      const err = new Error("READ_SMS permission not granted");
      (err as Error & { code?: string }).code = "ERR_SMS_PERMISSION_DENIED";
      throw err;
    });

    await renderMoneyAccounts(deniedInboxReader);

    await waitFor(() => {
      expect(screen.getByTestId("accounts-detection-error")).toBeTruthy();
      expect(
        screen.getByText("SMS permission is required to read bank messages."),
      ).toBeTruthy();
    });
  });
});
