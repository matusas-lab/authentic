import { BankDetailView } from "@/components/accounts/bank-detail-view";
import { createAccount } from "@/models/account";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "@/models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "@/models/business";
import { clearAccounts, saveAccount } from "@/repositories/account_repository";
import { initializeDefaultBusinessContext } from "@/repositories/business_repository";
import {
  clearTransactions,
  getAllTransactions,
} from "@/repositories/transaction_repository";
import type { SmsIngestionPorts } from "@/services/sms_service";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { router } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { TamaguiProvider } from "tamagui";
import AccountReparseResultScreen from "../(tabs)/reparse-result";
import tamaguiConfig from "../../../tamagui.config";

jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  },
  useLocalSearchParams: jest.fn(() => ({})),
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function renderWithTamagui(ui: React.ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
        {ui}
      </TamaguiProvider>
    </SafeAreaProvider>,
  );
}

describe("AccountReparseSheet & AccountReparseResultPage (M2-06)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    initializeDefaultBusinessContext();
    clearTransactions();
    clearAccounts();
  });

  it("opens AccountReparseSheet, toggles selections/actions/start date, runs reparse, and shows AccountReparseResultPage", async () => {
    const cbeAccount = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala",
      balance: 195.27,
      is_default: true,
    });
    saveAccount(cbeAccount);

    const sampleBody =
      "Dear Matusala Abrha Alemayoh You have received ETB 2,500.00 from account 1***8132 (Abubeker Demissise Shewanega) to your account 1***4623. Your current balance is ETB2,695.27. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxzIrFFkAajkLwkVD";

    const inboxReader: SmsIngestionPorts["inboxReader"] = async () => [
      {
        id: "sms-reparse-1",
        originatingAddress: "CBE",
        body: sampleBody,
        timestamp: Date.now() - 60_000,
        subscriptionId: 1,
      },
    ];

    await renderWithTamagui(
      <BankDetailView
        bankId={1}
        showBalance={false}
        onToggleBalance={jest.fn()}
        onSelectBank={jest.fn()}
        onBackToOverview={jest.fn()}
        onAddAccountForBank={jest.fn()}
        ports={{ inboxReader }}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Reparse accounts"));

    await waitFor(() => {
      expect(screen.getByText("Refresh existing transactions")).toBeTruthy();
    });

    expect(screen.getByText("Import missed transactions")).toBeTruthy();
    expect(screen.getByText("Apply auto-categorization")).toBeTruthy();
    expect(screen.getByText("Other transactions")).toBeTruthy();

    // Clear selections -> submit disabled / validation
    await fireEvent.press(screen.getByText("Clear"));
    expect(screen.getByText("Reparse 0 selections")).toBeTruthy();

    // Re-select Matusala account and pick Last 30 days
    const matusalaMatches = screen.getAllByText("Matusala");
    await fireEvent.press(matusalaMatches[matusalaMatches.length - 1]);
    await fireEvent.press(screen.getByText("All available bank messages"));
    await fireEvent.press(screen.getByText("Last 30 days"));

    await fireEvent.press(screen.getByText("Reparse 1 selection"));

    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith("/reparse-result");
    });

    await renderWithTamagui(<AccountReparseResultScreen />);

    expect(screen.getByText("Reparse details")).toBeTruthy();

    expect(screen.getByText(/Imported \(1\)/)).toBeTruthy();
    expect(screen.getByText(/Removed duplicates \(0\)/)).toBeTruthy();
    expect(screen.getByText(/Reference: v2-hfHCxzIrFFkAajkLwkVD/)).toBeTruthy();
    expect(screen.getByText(/SMS source: Dear Matusala/)).toBeTruthy();
    expect(getAllTransactions()).toHaveLength(1);
  }, 15000);

  it("shows permissionDenied message on AccountReparseResultPage instead of 0 imported when READ_SMS is denied", async () => {
    const cbeAccount = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala",
      balance: 195.27,
      is_default: true,
    });
    saveAccount(cbeAccount);

    await renderWithTamagui(
      <BankDetailView
        bankId={1}
        showBalance={false}
        onToggleBalance={jest.fn()}
        onSelectBank={jest.fn()}
        onBackToOverview={jest.fn()}
        onAddAccountForBank={jest.fn()}
        ports={{
          inboxReader: async () => {
            const err = new Error("READ_SMS permission not granted");
            (err as Error & { code?: string }).code =
              "ERR_SMS_PERMISSION_DENIED";
            throw err;
          },
        }}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Reparse accounts"));

    await waitFor(() => {
      expect(screen.getByText("Reparse 1 selection")).toBeTruthy();
    });
    await fireEvent.press(screen.getByText("Reparse 1 selection"));

    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith("/reparse-result");
    });

    await renderWithTamagui(<AccountReparseResultScreen />);

    expect(
      screen.getByText("SMS permission is required to read bank messages."),
    ).toBeTruthy();
  });
});
