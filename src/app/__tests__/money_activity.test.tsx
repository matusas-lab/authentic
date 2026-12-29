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
import { createTransaction } from "@/models/transaction";
import { createTransactionSourceSmsRecord } from "@/models/transaction_source_sms";
import { clearAccounts, saveAccount } from "@/repositories/account_repository";
import { setActiveBusinessContext } from "@/repositories/business_repository";
import {
  clearCategories,
  ensureDefaultCategories,
} from "@/repositories/category_repository";
import {
  clearTransactions,
  getTransactionById,
  upsertTransaction,
} from "@/repositories/transaction_repository";
import {
  clearTransactionSourceSms,
  saveTransactionSourceSms,
} from "@/repositories/transaction_source_sms_repository";
import tamaguiConfig from "../../../tamagui.config";
import MoneyScreen from "../(tabs)/money";

jest.mock("expo-router", () => ({
  useLocalSearchParams: jest.fn(() => ({})),
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const BUSINESS_ID = "b0000000-0000-4000-8000-000000000001";
const BRANCH_ID = "b1000000-0000-4000-8000-000000000001";

function renderMoneyActivity() {
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
        <MoneyScreen />
      </TamaguiProvider>
    </SafeAreaProvider>,
  );
}

describe("Money > Activity Integration (M2-07)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    setActiveBusinessContext(BUSINESS_ID, BRANCH_ID);
    clearAccounts();
    clearTransactions();
    clearTransactionSourceSms();
    clearCategories();
  });

  it("renders searchable ledger without Financial Health card, filters via FilterTransactionsSheet, and inspects/deletes via TransactionDetailsSheet", async () => {
    const account = createAccount({
      id: "a0000000-0000-4000-8000-000000000001",
      business_id: BUSINESS_ID,
      branch_id: BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala",
    });
    saveAccount(account);
    ensureDefaultCategories(BUSINESS_ID);

    const txCredit = createTransaction({
      id: "t0000000-0000-4000-8000-000000000001",
      business_id: BUSINESS_ID,
      branch_id: BRANCH_ID,
      bank_id: 1,
      account_id: account.id,
      type: "CREDIT",
      amount: 2500,
      creditor: "Abubeker Shewanega",
      reference: "REF-CREDIT-1",
      source_fingerprint: "fp-credit-1",
      current_balance: 2695.27,
      transaction_at: "2026-11-01T10:00:00.000Z",
      captured_at: "2026-11-01T10:00:00.000Z",
    });
    const txDebit = createTransaction({
      id: "t0000000-0000-4000-8000-000000000002",
      business_id: BUSINESS_ID,
      branch_id: BRANCH_ID,
      bank_id: 1,
      account_id: account.id,
      type: "DEBIT",
      amount: 400,
      receiver: "Selam Cafe",
      reference: "REF-DEBIT-2",
      source_fingerprint: "fp-debit-2",
      current_balance: 2295.27,
      transaction_at: "2026-11-02T14:15:00.000Z",
      captured_at: "2026-11-02T14:15:00.000Z",
    });
    upsertTransaction(txCredit);
    upsertTransaction(txDebit);

    saveTransactionSourceSms(
      createTransactionSourceSmsRecord({
        transaction_reference: "REF-CREDIT-1",
        sender_address: "CBE",
        body: "Dear   Matusala,\u00A0\u00A0you received  ETB 2,500.00\r\nfrom Abubeker Shewanega.  Ref: REF-CREDIT-1.",
      }),
    );

    await renderMoneyActivity();

    // Financial Health card is omitted per M2-07
    expect(screen.queryByText(/FINANCIAL HEALTH/i)).toBeNull();

    // Both transactions visible initially
    expect(screen.getByText("Abubeker Shewanega")).toBeTruthy();
    expect(screen.getByText("Selam Cafe")).toBeTruthy();
    expect(screen.getByText("2 transactions")).toBeTruthy();

    // Search narrows ledger
    await fireEvent.changeText(
      screen.getByPlaceholderText("Search Transactions"),
      "Selam",
    );
    await waitFor(() => {
      expect(screen.queryByText("Abubeker Shewanega")).toBeNull();
    });
    expect(screen.getByText("Selam Cafe")).toBeTruthy();

    // Clear search
    await fireEvent.changeText(
      screen.getByPlaceholderText("Search Transactions"),
      "",
    );
    await waitFor(() => {
      expect(screen.getByText("Abubeker Shewanega")).toBeTruthy();
    });

    // Open FilterTransactionsSheet and filter by Income (CREDIT)
    await fireEvent.press(screen.getByLabelText("Open filter transactions"));
    await waitFor(() => {
      expect(screen.getByText("Filter Transactions")).toBeTruthy();
    });
    await fireEvent.press(screen.getByText("Income"));
    await fireEvent.press(screen.getByText("Apply Filters"));

    await waitFor(() => {
      expect(screen.getByText("Abubeker Shewanega")).toBeTruthy();
      expect(screen.queryByText("Selam Cafe")).toBeNull();
    });

    // Open TransactionDetailsSheet and view original SMS
    await fireEvent.press(screen.getByText("Abubeker Shewanega"));
    await waitFor(() => {
      expect(screen.getByText("Transaction Details")).toBeTruthy();
      expect(screen.getByText("REF-CREDIT-1")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("View Original SMS"));
    await waitFor(() => {
      expect(
        screen.getByText(
          "Dear Matusala, you received ETB 2,500.00\nfrom Abubeker Shewanega. Ref: REF-CREDIT-1.",
        ),
      ).toBeTruthy();
    });

    // Delete transaction
    await fireEvent.press(screen.getByText("Delete transaction"));
    await waitFor(() => {
      expect(screen.getByText("Confirm Delete")).toBeTruthy();
    });
    await fireEvent.press(screen.getByText("Confirm Delete"));

    await waitFor(() => {
      expect(getTransactionById(txCredit.id)).toBeNull();
    });
  });

  it("paginates when more than 20 transactions exist", async () => {
    const account = createAccount({
      id: "a0000000-0000-4000-8000-000000000001",
      business_id: BUSINESS_ID,
      branch_id: BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala",
    });
    saveAccount(account);

    for (let i = 1; i <= 22; i += 1) {
      upsertTransaction(
        createTransaction({
          id: `t0000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
          business_id: BUSINESS_ID,
          branch_id: BRANCH_ID,
          bank_id: 1,
          account_id: account.id,
          type: "CREDIT",
          amount: 100 + i,
          creditor: `Counterparty ${i}`,
          reference: `REF-${i}`,
          source_fingerprint: `fp-${i}`,
          transaction_at: `2026-11-${String(i).padStart(2, "0")}T10:00:00.000Z`,
          captured_at: `2026-11-${String(i).padStart(2, "0")}T10:00:00.000Z`,
        }),
      );
    }

    await renderMoneyActivity();

    expect(screen.getByLabelText("Activity pagination")).toBeTruthy();
    expect(screen.getByText("22 transactions")).toBeTruthy();
    // Newest (22) is on page 1, oldest (1) is on page 2
    expect(screen.getByText("Counterparty 22")).toBeTruthy();
    expect(screen.queryByText("Counterparty 1")).toBeNull();

    fireEvent.press(screen.getByLabelText("Page 2"));
    await waitFor(() => {
      expect(screen.getByText("Counterparty 1")).toBeTruthy();
    });
  });
});
