import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { useLocalSearchParams } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { TamaguiProvider } from "tamagui";
import { createAccount } from "@/models/account";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "@/models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "@/models/business";
import { createTransaction } from "@/models/transaction";
import {
  autoCategoryRuleProvider$,
  setAutoCategorizationEnabled,
} from "@/providers/auto_category_rule_provider";
import { clearAccounts, saveAccount } from "@/repositories/account_repository";
import { initializeDefaultBusinessContext } from "@/repositories/business_repository";
import {
  findMatchingAutoCategoryRule,
  findMatchingAutoCategoryRules,
} from "@/repositories/auto_category_rule_repository";
import {
  clearCategories,
  getAllCategories,
} from "@/repositories/category_repository";
import {
  clearTransactions,
  getAllTransactions,
  upsertTransaction,
} from "@/repositories/transaction_repository";
import tamaguiConfig from "../../../tamagui.config";
import AccountDetailScreen from "../(tabs)/account/[accountId]";
import { CashTransactionSheet } from "@/components/home/cash-transaction-sheet";

jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  },
  useLocalSearchParams: jest.fn(() => ({ accountId: "" })),
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function renderAccountDetailScreen(accountId: string) {
  (useLocalSearchParams as jest.Mock).mockReturnValue({ accountId });
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
        <AccountDetailScreen />
      </TamaguiProvider>
    </SafeAreaProvider>,
  );
}

describe("AccountDetailPage, Search/Filter & CategorizeTransactionSheet (M2-05)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    initializeDefaultBusinessContext();
    clearTransactions();
    clearAccounts();
    clearCategories();
    autoCategoryRuleProvider$.byId.set({});
    autoCategoryRuleProvider$.enabled.set(true);
  });

  function seedAccountAndTransactions() {
    const account = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala",
      balance: 2500,
      is_default: true,
    });
    saveAccount(account);

    const categories = getAllCategories(DEFAULT_PREAUTH_BUSINESS_ID);
    const expenseCat = categories.find((c) => c.flow === "expense")!;

    const txCredit = createTransaction({
      id: "11111111-1111-4111-8111-111111111111",
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: account.id,
      bank_id: 1,
      amount: 1000,
      type: "CREDIT",
      creditor: "Abebe Kebede",
      reference: "FT-CRED-01",
      transaction_at: "2026-11-01T10:15:00.000Z",
      captured_at: "2026-11-01T10:15:00.000Z",
      source_fingerprint: "fp-m205-1",
    });

    const txDebit = createTransaction({
      id: "22222222-2222-4222-8222-222222222222",
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: account.id,
      bank_id: 1,
      amount: 450,
      type: "DEBIT",
      receiver: "Ethio Telecom",
      reference: "FT-DEB-02",
      category_id: expenseCat.id,
      category_ids: [expenseCat.id],
      transaction_at: "2026-10-31T14:00:00.000Z",
      captured_at: "2026-10-31T14:00:00.000Z",
      source_fingerprint: "fp-m205-2",
    });

    upsertTransaction(txCredit);
    upsertTransaction(txDebit);

    return { account, txCredit, txDebit, expenseCat };
  }

  it("opens AccountDetailPage from BankDetailView, shows summary metrics, and filters by search and type", async () => {
    const { account } = seedAccountAndTransactions();

    await renderAccountDetailScreen(account.id);

    await waitFor(() => {
      expect(screen.getByText("Matusala • 1000181714623")).toBeTruthy();
    });
    expect(screen.getByText("2 transactions")).toBeTruthy();
    expect(screen.getByText("Abebe Kebede")).toBeTruthy();
    expect(screen.getByText("Ethio Telecom")).toBeTruthy();

    await fireEvent.changeText(
      screen.getByPlaceholderText("Search Transactions"),
      "FT-DEB-02",
    );
    expect(screen.queryByText("Abebe Kebede")).toBeNull();
    expect(screen.getByText("Ethio Telecom")).toBeTruthy();

    await fireEvent.changeText(
      screen.getByPlaceholderText("Search Transactions"),
      "",
    );
    await fireEvent.press(screen.getByText("Credits"));
    expect(screen.getByText("Abebe Kebede")).toBeTruthy();
    expect(screen.queryByText("Ethio Telecom")).toBeNull();

    await fireEvent.press(screen.getByText("Debits"));
    expect(screen.queryByText("Abebe Kebede")).toBeNull();
    expect(screen.getByText("Ethio Telecom")).toBeTruthy();
  });

  it("categorizes a transaction via CategorizeTransactionSheet and updates UI reactively", async () => {
    const { account, txCredit } = seedAccountAndTransactions();
    const categories = getAllCategories(DEFAULT_PREAUTH_BUSINESS_ID);
    const incomeCat = categories.find((c) => c.flow === "income")!;

    await renderAccountDetailScreen(account.id);

    await waitFor(() => {
      expect(screen.getByText("Categorize")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("Categorize"));
    await waitFor(() => {
      expect(screen.getAllByText(incomeCat.name).length).toBeGreaterThan(0);
    });

    const matches = screen.getAllByText(incomeCat.name);
    await fireEvent.press(matches[matches.length - 1]);
    await fireEvent.press(screen.getByText("Save Category"));

    await waitFor(() => {
      const updated = getAllTransactions().find((t) => t.id === txCredit.id);
      expect(updated?.category_id).toBe(incomeCat.id);
    });
    expect(screen.getAllByText(incomeCat.name).length).toBeGreaterThan(0);
    // Brand-new counterparty defaults unchecked, so no rule is created unless checked
    expect(Object.keys(autoCategoryRuleProvider$.byId.peek())).toHaveLength(0);
  });

  it("creates an AutoCategoryRule when Auto-categorize future transactions is checked in CategorizeTransactionSheet", async () => {
    const { account, txCredit } = seedAccountAndTransactions();
    const categories = getAllCategories(DEFAULT_PREAUTH_BUSINESS_ID);
    const incomeCat = categories.find((c) => c.flow === "income")!;

    await renderAccountDetailScreen(account.id);

    await waitFor(() => {
      expect(screen.getByText("Categorize")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("Categorize"));
    const autoCheckbox = await screen.findByLabelText(
      "Auto-categorize future transactions",
    );
    expect(autoCheckbox.props.accessibilityState?.checked).toBe(false);

    const matches = screen.getAllByText(incomeCat.name);
    await fireEvent.press(matches[matches.length - 1]);
    await fireEvent.press(autoCheckbox);
    await fireEvent.press(screen.getByText("Save Category"));

    await waitFor(() => {
      const rule = findMatchingAutoCategoryRule({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        counterparty: txCredit.creditor!,
        flow: "income",
      });
      expect(rule?.category_id).toBe(incomeCat.id);
    });
  });

  it("re-enables autoCategoryRuleProvider$.enabled when saving an Auto-categorize rule", async () => {
    setAutoCategorizationEnabled(false);
    const { account } = seedAccountAndTransactions();
    const categories = getAllCategories(DEFAULT_PREAUTH_BUSINESS_ID);
    const incomeCat = categories.find((c) => c.flow === "income")!;

    await renderAccountDetailScreen(account.id);

    await waitFor(() => {
      expect(screen.getByText("Categorize")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("Categorize"));
    const autoCheckbox = await screen.findByLabelText(
      "Auto-categorize future transactions",
    );
    const matches = screen.getAllByText(incomeCat.name);
    await fireEvent.press(matches[matches.length - 1]);
    await fireEvent.press(autoCheckbox);
    await fireEvent.press(screen.getByText("Save Category"));

    await waitFor(() => {
      expect(autoCategoryRuleProvider$.enabled.peek()).toBe(true);
    });
  });

  it("supports multi-select categories and dismissible remembered rule chips in CategorizeTransactionSheet", async () => {
    const { account, txCredit } = seedAccountAndTransactions();
    const categories = getAllCategories(DEFAULT_PREAUTH_BUSINESS_ID).filter(
      (c) => c.flow === "income",
    );
    expect(categories.length).toBeGreaterThanOrEqual(2);
    const catOne = categories[0]!;
    const catTwo = categories[1]!;

    await renderAccountDetailScreen(account.id);

    await waitFor(() => {
      expect(screen.getByText("Categorize")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("Categorize"));
    const autoCheckbox = await screen.findByLabelText(
      "Auto-categorize future transactions",
    );

    const catOneMatches = screen.getAllByText(catOne.name);
    await fireEvent.press(catOneMatches[catOneMatches.length - 1]);
    const catTwoMatches = screen.getAllByText(catTwo.name);
    await fireEvent.press(catTwoMatches[catTwoMatches.length - 1]);
    await fireEvent.press(autoCheckbox);

    // Dismiss catTwo from remembered chips while keeping both on the transaction
    const dismissChip = await screen.findByLabelText(
      `Dismiss remembered category ${catTwo.name}`,
    );
    await fireEvent.press(dismissChip);
    await fireEvent.press(screen.getByText("Save Category"));

    await waitFor(() => {
      const updated = getAllTransactions().find((t) => t.id === txCredit.id);
      expect(updated?.category_id).toBe(catOne.id);
      expect(updated?.category_ids).toEqual([catOne.id, catTwo.id]);
    });

    const savedRules = findMatchingAutoCategoryRules({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      counterparty: txCredit.creditor!,
      flow: "income",
    });
    expect(savedRules.map((r) => r.category_id)).toEqual([catOne.id]);
  });

  it("supports multi-select deletion of transactions from local MMKV state", async () => {
    const { account, txCredit, txDebit } = seedAccountAndTransactions();

    await renderAccountDetailScreen(account.id);

    await waitFor(() => {
      expect(screen.getByText("Select")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("Select"));
    await fireEvent.press(screen.getByLabelText(`Select transaction ${txCredit.id}`));
    await fireEvent.press(screen.getByLabelText(`Select transaction ${txDebit.id}`));

    await fireEvent.press(screen.getByText("Delete (2)"));
    await fireEvent.press(screen.getByText("Confirm Delete"));

    await waitFor(() => {
      expect(getAllTransactions()).toHaveLength(0);
    });
    expect(screen.getByText("0 transactions")).toBeTruthy();
  });

  it("validates AccountDetailPage filter dates with Zod and applies valid date range filters", async () => {
    const { account } = seedAccountAndTransactions();

    await renderAccountDetailScreen(account.id);

    await waitFor(() => {
      expect(screen.getByLabelText("Filter Transactions")).toBeTruthy();
    });

    await fireEvent.press(screen.getByLabelText("Filter Transactions"));
    await waitFor(() => {
      expect(screen.getByTestId("account-filter-start-date")).toBeTruthy();
    });

    await fireEvent.changeText(
      screen.getByTestId("account-filter-start-date"),
      "bad-date",
    );
    await fireEvent.press(screen.getByTestId("account-filter-apply-button"));

    await waitFor(() => {
      expect(screen.getByText("Use YYYY-MM-DD format")).toBeTruthy();
    });

    await fireEvent.changeText(
      screen.getByTestId("account-filter-start-date"),
      "2026-11-01",
    );
    await fireEvent.changeText(
      screen.getByTestId("account-filter-end-date"),
      "2026-11-01",
    );
    await fireEvent.press(screen.getByTestId("account-filter-apply-button"));

    await waitFor(() => {
      expect(screen.queryByText("Ethio Telecom")).toBeNull();
    });
    expect(screen.getByText("Abebe Kebede")).toBeTruthy();
  });

  it("opens TransactionDetailsSheet when tapping a transaction row (User Story 26)", async () => {
    const cbeAccount = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala Abrha",
      balance: 2000,
    });
    saveAccount(cbeAccount);

    upsertTransaction(
      createTransaction({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        account_id: cbeAccount.id,
        reference: "FT26DETAIL88",
        bank_id: 1,
        account_number: "1***4623",
        amount: 350,
        type: "DEBIT",
        receiver: "Tomoca Coffee",
        transaction_at: "2026-11-01T10:00:00.000Z",
        source_fingerprint: "test-detail-tx-sheet",
      }),
    );

    await renderAccountDetailScreen(cbeAccount.id);

    await fireEvent.press(screen.getByText("Tomoca Coffee"));
    await waitFor(() => {
      expect(screen.getByText("Transaction Details")).toBeTruthy();
    });
    expect(screen.getByText("FT26DETAIL88")).toBeTruthy();
  });

  it("does not update CashTransactionSheet while rendering AccountDetailPage when categories are unseeded", async () => {
    const account = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala",
      balance: 2500,
      is_default: true,
    });
    saveAccount(account);

    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      (useLocalSearchParams as jest.Mock).mockReturnValue({
        accountId: account.id,
      });
      const { rerender } = await render(
        <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
          <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
            <CashTransactionSheet
              open={false}
              mode="DEBIT"
              onOpenChange={jest.fn()}
            />
          </TamaguiProvider>
        </SafeAreaProvider>,
      );

      await rerender(
        <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
          <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
            <CashTransactionSheet
              open={false}
              mode="DEBIT"
              onOpenChange={jest.fn()}
            />
            <AccountDetailScreen />
          </TamaguiProvider>
        </SafeAreaProvider>,
      );

      const setStateInRenderErrors = errorSpy.mock.calls
        .map((args) => args.map(String).join(" "))
        .filter((msg) => msg.includes("Cannot update a component"));
      expect(setStateInRenderErrors).toEqual([]);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
