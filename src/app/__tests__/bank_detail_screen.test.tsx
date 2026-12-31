import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { TamaguiProvider } from "tamagui";
import { AccountsTab } from "@/components/accounts/accounts-tab";
import { BankDetailView } from "@/components/accounts/bank-detail-view";
import { CASH_CONSTANTS } from "@/constants/cash_constants";
import { createAccount } from "@/models/account";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "@/models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "@/models/business";
import { createTransaction } from "@/models/transaction";
import { accountList$ } from "@/providers/account_provider";
import { accountsOverviewSummary$ } from "@/providers/transaction_selectors";
import { setShowBalance } from "@/providers/ui_preferences_provider";
import { clearAccounts, saveAccount } from "@/repositories/account_repository";
import { initializeDefaultBusinessContext } from "@/repositories/business_repository";
import {
  clearTransactions,
  upsertTransaction,
} from "@/repositories/transaction_repository";
import tamaguiConfig from "../../../tamagui.config";
import BankDetailScreen from "../(tabs)/bank/[bankId]";

jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  },
  useLocalSearchParams: jest.fn(() => ({ bankId: "1" })),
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

describe("BankDetailView, Cash Wallet Reconciliation & AccountActionsSheet (M2-04)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    initializeDefaultBusinessContext();
    clearTransactions();
    clearAccounts();
    setShowBalance(false);
  });

  it("navigates from AccountsSubTab to BankDetailView, switches banks, and shows Other transactions", async () => {
    const cbePrimary = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Primary CBE",
      balance: 2500,
      is_default: true,
    });
    const cbeSecondary = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***8888",
      account_match_key: "1000181718888",
      account_holder_name: "Secondary CBE",
      balance: 500,
      is_default: false,
    });
    const cashAcc = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: CASH_CONSTANTS.BANK_ID,
      account_number_masked: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
      account_match_key: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
      account_holder_name: CASH_CONSTANTS.DEFAULT_ACCOUNT_HOLDER_NAME,
      balance: 100,
    });
    saveAccount(cbePrimary);
    saveAccount(cbeSecondary);
    saveAccount(cashAcc);

    upsertTransaction(
      createTransaction({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        reference: "UNMATCHED-1",
        amount: 200,
        type: "DEBIT",
        account_number: "1***0000",
        source_fingerprint: "fp-unmatched-1",
      }),
    );

    await renderWithTamagui(<AccountsTab />);

    await fireEvent.press(screen.getByText("CBE"));
    expect(router.push).toHaveBeenCalledWith({
      pathname: "/bank/[bankId]",
      params: { bankId: "1" },
    });

    (useLocalSearchParams as jest.Mock).mockReturnValue({ bankId: "1" });
    await renderWithTamagui(<BankDetailScreen />);

    expect(screen.getByText("CBE BALANCE")).toBeTruthy();
    expect(screen.getByText("1000181714623")).toBeTruthy();
    expect(screen.getByText("1000181718888")).toBeTruthy();
    expect(screen.getByText("Default")).toBeTruthy();
    expect(screen.getByLabelText("Reparse accounts")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Toggle balance visibility"));
    expect(screen.getByText("3,000.00")).toBeTruthy();
    expect(screen.getAllByTestId("etb-currency-logo").length).toBeGreaterThanOrEqual(1);

    // Switch to Cash Wallet via the horizontal avatar switcher strip
    await fireEvent.press(screen.getByLabelText("Cash"));
    expect(router.replace).toHaveBeenCalledWith({
      pathname: "/bank/[bankId]",
      params: { bankId: String(CASH_CONSTANTS.BANK_ID) },
    });

    // Return to overview
    await fireEvent.press(screen.getByLabelText("All Banks"));
    expect(router.back).toHaveBeenCalled();
  });

  it("reconciles Cash Wallet via Set Amount and Clear Wallet", async () => {
    saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: CASH_CONSTANTS.BANK_ID,
        account_number_masked: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
        account_match_key: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
        account_holder_name: CASH_CONSTANTS.DEFAULT_ACCOUNT_HOLDER_NAME,
        balance: 250,
      }),
    );

    (useLocalSearchParams as jest.Mock).mockReturnValue({
      bankId: String(CASH_CONSTANTS.BANK_ID),
    });
    await renderWithTamagui(<BankDetailScreen />);
    expect(screen.getByText("Quick add")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Toggle balance visibility"));
    expect(screen.getAllByText("250.00").length).toBeGreaterThanOrEqual(1);

    // Set Amount to 900
    await fireEvent.press(screen.getByLabelText("Set Amount"));
    await waitFor(() => {
      expect(screen.getByLabelText("Target Cash Amount")).toBeTruthy();
    });
    await fireEvent.changeText(
      screen.getByLabelText("Target Cash Amount"),
      "900",
    );
    await fireEvent.press(screen.getByLabelText("Confirm Cash Amount"));

    await waitFor(() => {
      expect(screen.getAllByText("900.00").length).toBeGreaterThanOrEqual(1);
    });

    // Clear Wallet back to 0
    await fireEvent.press(screen.getByLabelText("Clear Wallet"));
    await waitFor(() => {
      expect(screen.getByLabelText("Confirm Clear Wallet")).toBeTruthy();
    });
    await fireEvent.press(screen.getByLabelText("Confirm Clear Wallet"));

    await waitFor(() => {
      expect(screen.getAllByText("0.00").length).toBeGreaterThanOrEqual(1);
    });

    // Quick add Expense from Cash Wallet screen opens Add Expense with Cash Wallet selected
    await fireEvent.press(screen.getByLabelText("Cash Wallet Expense"));
    await waitFor(() => {
      expect(screen.getByText("Add Expense")).toBeTruthy();
      expect(screen.getByText("Save Expense")).toBeTruthy();
    });
    await fireEvent.changeText(screen.getByLabelText("Cash Amount"), "40");
    await fireEvent.changeText(screen.getByLabelText("Cash Note"), "Coffee");
    await fireEvent.press(screen.getByLabelText("Save Cash Transaction"));

    await waitFor(() => {
      expect(screen.getAllByText("40.00").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("updates exclude, dormant, default, and removes account via AccountActionsSheet", async () => {
    const acc1 = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Primary CBE",
      balance: 2000,
      is_default: true,
    });
    const acc2 = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***8888",
      account_match_key: "1000181718888",
      account_holder_name: "Secondary CBE",
      balance: 500,
      is_default: false,
    });
    saveAccount(acc1);
    saveAccount(acc2);

    (useLocalSearchParams as jest.Mock).mockReturnValue({ bankId: "1" });
    await renderWithTamagui(<BankDetailScreen />);

    // Exclude acc2 from total balance
    await fireEvent.press(screen.getByLabelText("Account Actions 1***8888"));
    await waitFor(() => {
      expect(screen.getByText("Exclude from total balance")).toBeTruthy();
    });
    await fireEvent.press(screen.getByText("Exclude from total balance"));

    await waitFor(() => {
      expect(accountsOverviewSummary$.get().totalBalance).toBe(2000);
    });

    // Set acc2 as default
    await fireEvent.press(screen.getByLabelText("Account Actions 1***8888"));
    await waitFor(() => {
      expect(screen.getByText("Set as default")).toBeTruthy();
    });
    await fireEvent.press(screen.getByText("Set as default"));

    await waitFor(() => {
      const updated = accountList$.get().find((a) => a.id === acc2.id);
      expect(updated?.is_default).toBe(true);
    });

    // Remove acc2
    await fireEvent.press(screen.getByLabelText("Account Actions 1***8888"));
    await waitFor(() => {
      expect(screen.getByText("Remove Account")).toBeTruthy();
    });
    await fireEvent.press(screen.getByText("Remove Account"));
    await waitFor(() => {
      expect(screen.getByLabelText("Confirm Remove Account")).toBeTruthy();
    });
    await fireEvent.press(screen.getByLabelText("Confirm Remove Account"));

    await waitFor(() => {
      expect(accountList$.get().some((a) => a.id === acc2.id)).toBe(false);
    });
  });

  it("reparses 60+ SMS messages in BankDetailView without hitting Maximum update depth exceeded", async () => {
    saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 6,
        account_number_masked: "0914220188",
        account_match_key: "0914220188",
        account_holder_name: "Matusala",
        balance: 345,
        is_default: true,
      }),
    );

    const messages = Array.from({ length: 60 }, (_, i) => ({
      id: `reparse-msg-${i}`,
      originatingAddress: "127",
      body: `Dear Matusala\nYou have paid ETB 5.00 for package Daily Internet Package 120 MB purchase made for 914220188 on 12/12/2026 04:34:34. Your transaction number is  DLC2G4REM${i}. Your current balance is ETB 345.00.To download your payment information please click this link: https://transactioninfo.ethiotelecom.et/receipt/DLC2G4REM${i}\nThank you for using telebirr\nEthio telecom`,
      timestamp: Date.now() - i * 1000,
    }));

    await renderWithTamagui(
      <BankDetailView
        bankId={6}
        showBalance={false}
        onToggleBalance={jest.fn()}
        onSelectBank={jest.fn()}
        onBackToOverview={jest.fn()}
        onAddAccountForBank={jest.fn()}
        ports={{
          inboxReader: async () => messages,
        }}
      />,
    );

    await fireEvent.press(screen.getByLabelText("Reparse accounts"));

    await waitFor(
      () => {
        expect(screen.getByLabelText("Reparse accounts")).toBeTruthy();
      },
      { timeout: 10000 },
    );
  });

  it("redirects back to Accounts page when the last account of a bank is deleted", async () => {
    const onlyAccount = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Only CBE",
      balance: 1000,
      is_default: true,
    });
    saveAccount(onlyAccount);

    (useLocalSearchParams as jest.Mock).mockReturnValue({ bankId: "1" });
    await renderWithTamagui(<BankDetailScreen />);

    await fireEvent.press(screen.getByLabelText("Account Actions 1***4623"));
    await waitFor(() => {
      expect(screen.getByText("Remove Account")).toBeTruthy();
    });
    await fireEvent.press(screen.getByText("Remove Account"));
    await waitFor(() => {
      expect(screen.getByLabelText("Confirm Remove Account")).toBeTruthy();
    });
    await fireEvent.press(screen.getByLabelText("Confirm Remove Account"));

    await waitFor(() => {
      expect(router.back).toHaveBeenCalled();
    });
    expect(screen.queryByText(/No accounts found for/)).toBeNull();
  });
});
