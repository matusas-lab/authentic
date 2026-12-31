import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import { Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { TamaguiProvider } from "tamagui";
import tamaguiConfig from "../../../tamagui.config";
import { AccountsTab } from "@/components/accounts/accounts-tab";
import { CASH_CONSTANTS } from "@/constants/cash_constants";
import { createAccount } from "@/models/account";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "@/models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "@/models/business";
import { createTransaction } from "@/models/transaction";
import { transactionList$ } from "@/providers/transaction_provider";
import { setShowBalance } from "@/providers/ui_preferences_provider";
import { clearAccounts, saveAccount } from "@/repositories/account_repository";
import { initializeDefaultBusinessContext } from "@/repositories/business_repository";
import {
  clearCategories,
  ensureDefaultCategories,
} from "@/repositories/category_repository";
import {
  clearTransactions,
  upsertTransaction,
} from "@/repositories/transaction_repository";
import type { SmsIngestionPorts } from "@/services/sms_service";
import HomeScreen from "../(tabs)/index";

jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
  },
  useRouter: () => ({
    push: jest.fn(),
    back: jest.fn(),
  }),
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function renderHome(ports?: SmsIngestionPorts) {
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
        <HomeScreen ports={ports} />
      </TamaguiProvider>
    </SafeAreaProvider>,
  );
}

describe("HomeScreen Empty Onboarding Gate (M2-01)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    initializeDefaultBusinessContext();
    clearCategories();
    ensureDefaultCategories(DEFAULT_PREAUTH_BUSINESS_ID);
    clearTransactions();
    clearAccounts();
    setShowBalance(false);
  });

  it("displays GET STARTED onboarding card and suppresses financial totals when zero Accounts exist", async () => {
    await renderHome();

    expect(screen.getByText("GET STARTED")).toBeTruthy();
    expect(screen.getByText("No bank accounts added yet.")).toBeTruthy();
    expect(screen.getByText("Open Accounts")).toBeTruthy();

    expect(screen.queryByText("Bank BALANCE")).toBeNull();
  });

  it("navigates to Money > Accounts when Open Accounts is pressed", async () => {
    await renderHome();

    await fireEvent.press(screen.getByText("Open Accounts"));

    expect(router.push).toHaveBeenCalledWith({
      pathname: "/money",
      params: { tab: "accounts" },
    });
  });

  it("still shows GET STARTED when only the default Cash Wallet exists", async () => {
    saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: CASH_CONSTANTS.BANK_ID,
        account_number_masked: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
        account_match_key: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
        account_holder_name: CASH_CONSTANTS.DEFAULT_ACCOUNT_HOLDER_NAME,
        balance: 0,
      }),
    );

    await renderHome();

    expect(screen.getByText("GET STARTED")).toBeTruthy();
    expect(screen.queryByText("Bank BALANCE")).toBeNull();
  });

  it("suppresses GET STARTED and renders TOTAL BALANCE once a bank Account exists", async () => {
    saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000181714623",
        account_holder_name: "Matusala Abrha",
        balance: 1250.5,
      }),
    );

    await renderHome();

    expect(screen.queryByText("GET STARTED")).toBeNull();
    expect(screen.queryByText("No bank accounts added yet.")).toBeNull();
    expect(screen.getByText("Bank BALANCE")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Toggle balance visibility"));
    expect(screen.getAllByText("1,250.50").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByTestId("etb-currency-logo").length).toBeGreaterThanOrEqual(1);
  });

  it("clears MMKV data and shows GET STARTED when Clear MMKV Data is pressed", async () => {
    saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000181714623",
        account_holder_name: "Matusala Abrha",
        balance: 1250.5,
      }),
    );

    await renderHome();
    expect(screen.getByText("Bank BALANCE")).toBeTruthy();

    await fireEvent.press(screen.getByText("Clear MMKV Data"));

    expect(screen.getByText("GET STARTED")).toBeTruthy();
    expect(screen.queryByText("Bank BALANCE")).toBeNull();
  });

  it("toggles privacy eye, displays Today/This week summaries, and toggles 7D/30D chart on populated Home (M2-03)", async () => {
    const cbeAcc = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala Abrha",
      balance: 2500,
    });
    saveAccount(cbeAcc);

    const nowIso = new Date().toISOString();
    upsertTransaction(
      createTransaction({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        account_id: cbeAcc.id,
        bank_id: 1,
        amount: 450,
        type: "CREDIT",
        creditor: "Abebe",
        transaction_at: nowIso,
        captured_at: nowIso,
        source_fingerprint: "fp-home-today-1",
      }),
    );

    await renderHome();

    expect(screen.getAllByText("***").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByTestId("etb-currency-logo").length).toBeGreaterThanOrEqual(1);
    await fireEvent.press(screen.getByLabelText("Toggle balance visibility"));
    expect(screen.getByText("2,500.00")).toBeTruthy();
    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByText("This week")).toBeTruthy();
    expect(screen.getAllByText("+ 450").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Today (1)")).toBeTruthy();
    expect(screen.getByText("Abebe")).toBeTruthy();

    expect(screen.getByText("Income vs Expense")).toBeTruthy();
    expect(screen.getByText("Last 7 days")).toBeTruthy();

    await fireEvent.press(screen.getByText("30D"));
    expect(screen.getByText("Last 30 days")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Toggle balance visibility"));
    expect(screen.getAllByText("***").length).toBeGreaterThanOrEqual(1);
  });

  it("records a Cash Wallet transaction via Expense quick action and refreshes Today SMS (M2-03)", async () => {
    saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000181714623",
        account_holder_name: "Matusala Abrha",
        balance: 1000,
      }),
    );

    const messageTimestamp = Date.now() - 1000;
    const fakeInboxReader = jest.fn(async () => [
      {
        id: "today-sms-1",
        originatingAddress: "CBE",
        body: "Dear Customer, your Account 1***4623 has been credited with ETB 2,500.00. Your Current Balance is ETB 2,695.27. Thank you for Banking with CBE! https://apps.cbe.com.et:100/BranchReceipt/FT260123ABCD",
        timestamp: messageTimestamp,
      },
    ]);

    await renderHome({
      inboxReader: fakeInboxReader,
      smsListener: { checkPermission: async () => ({ granted: true }) },
    });

    await fireEvent.press(screen.getByLabelText("Cash Expense"));
    await waitFor(() => {
      expect(screen.getByText("Add Expense")).toBeTruthy();
      expect(screen.getByText("Save Expense")).toBeTruthy();
    });

    await fireEvent.changeText(screen.getByLabelText("Cash Amount"), "85");
    await fireEvent.changeText(screen.getByLabelText("Cash Note"), "Taxi");
    await waitFor(() => {
      expect(screen.getByLabelText("Category Transport & Fuel")).toBeTruthy();
    });
    await fireEvent.press(screen.getByLabelText("Category Transport & Fuel"));
    await fireEvent.changeText(screen.getByLabelText("Balance After"), "415");

    await waitFor(() => {
      expect(
        screen.getByLabelText("Save Cash Transaction").props["aria-disabled"],
      ).toBe(false);
    });
    await fireEvent.press(screen.getByLabelText("Save Cash Transaction"));

    await waitFor(() => {
      const cashTx = transactionList$
        .get()
        .find((tx) => tx.bank_id === CASH_CONSTANTS.BANK_ID);
      expect(cashTx).toBeDefined();
      expect(cashTx?.amount).toBe(85);
      expect(cashTx?.type).toBe("DEBIT");
      expect(cashTx?.note).toBe("Taxi");
      expect(cashTx?.receiver).toBe("Taxi");
      expect(cashTx?.category_id).toBeTruthy();
      expect(cashTx?.current_balance).toBe(415);
    });

    await fireEvent.press(screen.getByLabelText("Refresh today SMS"));
    await waitFor(() => {
      expect(fakeInboxReader).toHaveBeenCalled();
      expect(
        transactionList$.get().some((tx) => tx.bank_id === 1),
      ).toBe(true);
    });
  });

  it("renders the exact same ETB total on Home and Money > Accounts for identical MMKV state (M2-03 parity)", async () => {
    saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000181714623",
        account_holder_name: "Matusala Abrha",
        balance: 1250.5,
      }),
    );
    const cashAccount = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: CASH_CONSTANTS.BANK_ID,
      account_number_masked: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
      account_match_key: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
      account_holder_name: CASH_CONSTANTS.DEFAULT_ACCOUNT_HOLDER_NAME,
      balance: 0,
    });
    saveAccount(cashAccount);

    const now = new Date();
    upsertTransaction(
      createTransaction({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        account_id: cashAccount.id,
        reference: "CASH-IN-1",
        bank_id: CASH_CONSTANTS.BANK_ID,
        account_number: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
        amount: 500,
        type: "CREDIT",
        transaction_at: now.toISOString(),
        source_fingerprint: "test-cash-in-1",
      }),
    );
    upsertTransaction(
      createTransaction({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        account_id: cashAccount.id,
        reference: "CASH-OUT-1",
        bank_id: CASH_CONSTANTS.BANK_ID,
        account_number: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
        amount: 100,
        type: "DEBIT",
        transaction_at: now.toISOString(),
        source_fingerprint: "test-cash-out-1",
      }),
    );

    await renderHome();
    await fireEvent.press(screen.getByLabelText("Toggle balance visibility"));
    expect(screen.getAllByText("1,250.50").length).toBeGreaterThanOrEqual(1);

    await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
          <AccountsTab />
        </TamaguiProvider>
      </SafeAreaProvider>,
    );
    expect(screen.getAllByText("1,250.50").length).toBeGreaterThanOrEqual(1);
  });

  it("opens TransactionDetailsSheet when tapping a transaction on Home (User Story 26)", async () => {
    const cbeAccount = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala Abrha",
      balance: 1250.5,
    });
    saveAccount(cbeAccount);

    upsertTransaction(
      createTransaction({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        account_id: cbeAccount.id,
        reference: "FT26HOME999",
        bank_id: 1,
        account_number: "1***4623",
        amount: 420,
        type: "DEBIT",
        receiver: "Selam Cafe",
        transaction_at: new Date().toISOString(),
        source_fingerprint: "test-home-tx-details",
      }),
    );

    await renderHome();
    await fireEvent.press(screen.getByText("Selam Cafe"));

    await waitFor(() => {
      expect(screen.getByText("Transaction Details")).toBeTruthy();
    });
    expect(screen.getByText("FT26HOME999")).toBeTruthy();
  });

  it("displays and dismisses inline error banner when Refresh today SMS hits permission denial or query failure", async () => {
    saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000181714623",
        account_holder_name: "Matusala Abrha",
        balance: 1000,
      }),
    );

    await renderHome({
      inboxReader: async () => {
        const err = new Error("READ_SMS permission not granted");
        (err as Error & { code?: string }).code = "ERR_SMS_PERMISSION_DENIED";
        throw err;
      },
    });

    await fireEvent.press(screen.getByLabelText("Refresh today SMS"));

    await waitFor(() => {
      expect(screen.getByTestId("home-refresh-sms-error")).toBeTruthy();
      expect(
        screen.getByText("SMS permission is required to read bank messages."),
      ).toBeTruthy();
      expect(screen.getByTestId("home-open-settings-button")).toBeTruthy();
    });

    const openSettingsSpy = jest
      .spyOn(Linking, "openSettings")
      .mockResolvedValueOnce();
    await fireEvent.press(screen.getByTestId("home-open-settings-button"));
    expect(openSettingsSpy).toHaveBeenCalledTimes(1);
    openSettingsSpy.mockRestore();

    await fireEvent.press(
      screen.getByLabelText("Dismiss SMS refresh error"),
    );
    expect(screen.queryByTestId("home-refresh-sms-error")).toBeNull();
  });
});
