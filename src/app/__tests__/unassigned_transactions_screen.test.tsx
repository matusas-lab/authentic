import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import UnassignedTransactionsScreen from "../(tabs)/unassigned-transactions";
import { UnassignedTransactionsBanner } from "../../components/home/unassigned-transactions-banner";
import { createAccount } from "../../models/account";
import { createBranch } from "../../models/branch";
import { createBusiness } from "../../models/business";
import {
  createTransaction,
  manualOwnerAssignment,
} from "../../models/transaction";
import { businessProvider$ } from "../../providers/business_provider";
import {
  transactionList$,
  transactionProvider$,
  unassignedTransactions$,
} from "../../providers/transaction_provider";
import { clearAccounts, saveAccount } from "../../repositories/account_repository";
import {
  clearBusinessContext,
  setActiveBusinessContext,
} from "../../repositories/business_repository";
import {
  clearTransactions,
  upsertTransaction,
} from "../../repositories/transaction_repository";
import {
  clearTransactionSourceSms,
  isSmsFingerprintDismissed,
  saveTransactionSourceSms,
} from "../../repositories/transaction_source_sms_repository";

jest.mock("tamagui", () => {
  const mockRN = jest.requireActual<typeof import("react-native")>(
    "react-native",
  );
  return {
    useTheme: () => ({
      background: { val: "#111315" },
      color: { val: "#F1F3F5" },
    }),
    YStack: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.View>{children}</mockRN.View>
    ),
    XStack: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.View>{children}</mockRN.View>
    ),
    Card: ({
      children,
      testID,
    }: {
      children?: React.ReactNode;
      testID?: string;
    }) => <mockRN.View testID={testID}>{children}</mockRN.View>,
    ScrollView: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.ScrollView>{children}</mockRN.ScrollView>
    ),
    Text: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.Text>{children}</mockRN.Text>
    ),
    Paragraph: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.Text>{children}</mockRN.Text>
    ),
    Button: ({
      children,
      onPress,
      testID,
    }: {
      children?: React.ReactNode;
      onPress?: () => void;
      testID?: string;
    }) => (
      <mockRN.Pressable onPress={onPress} testID={testID}>
        {typeof children === "string" ? (
          <mockRN.Text>{children}</mockRN.Text>
        ) : (
          children
        )}
      </mockRN.Pressable>
    ),
  };
});

const mockPush = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
}));

const BIZ_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BRANCH_ID = "11111111-1111-4111-8111-111111111111";

function setupBusiness() {
  const business = createBusiness({
    id: BIZ_ID,
    name: "Abyssinia Coffee",
    code: "ABYSSINIA",
    created_by: "owner-1",
  });
  const branch = createBranch({
    id: BRANCH_ID,
    business_id: BIZ_ID,
    name: "Main Branch",
    code: "MAIN",
    is_main: true,
    is_active: true,
  });
  businessProvider$.businesses.set({ [business.id]: business });
  businessProvider$.branches.set({ [branch.id]: branch });
  setActiveBusinessContext(BIZ_ID, BRANCH_ID);
}

describe("Unassigned Transactions Banner & List Screen (ADR 0007)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearBusinessContext();
    clearAccounts();
    clearTransactions();
    clearTransactionSourceSms();
  });

  it("hides the banner when there are no unassigned transactions and shows count, effect, and redirect link when present", async () => {
    setupBusiness();
    const view = await render(<UnassignedTransactionsBanner />);
    expect(view.queryByTestId("unassigned-transactions-banner")).toBeNull();

    const unassignedTx = createTransaction({
      business_id: BIZ_ID,
      branch_id: BRANCH_ID,
      account_id: null,
      bank_id: 1,
      amount: 1200,
      type: "CREDIT",
      reference: "FT-BANNER-1",
      source_fingerprint: "fp-banner-1",
    });
    await act(async () => {
      upsertTransaction(unassignedTx);
    });

    await view.rerender(<UnassignedTransactionsBanner />);

    expect(view.getByTestId("unassigned-transactions-banner")).toBeTruthy();
    expect(view.getByText(/1 Unassigned Transaction/i)).toBeTruthy();
    expect(
      view.getByText(/excluded from financial totals and cloud sync/i),
    ).toBeTruthy();

    await fireEvent.press(view.getByTestId("unassigned-transactions-link"));
    expect(mockPush).toHaveBeenCalledWith("/unassigned-transactions");
  });

  it("lets Owner assign an unassigned transaction to a registered account or dismiss it", async () => {
    setupBusiness();
    const cbeAccount = createAccount({
      business_id: BIZ_ID,
      branch_id: BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1****4623",
      account_match_key: "1000181714623",
      account_holder_name: "Abyssinia Coffee",
    });
    saveAccount(cbeAccount);

    const txAssign = createTransaction({
      business_id: BIZ_ID,
      branch_id: BRANCH_ID,
      account_id: null,
      bank_id: 1,
      amount: 1500,
      type: "CREDIT",
      reference: "FT-ASSIGN-UI-1",
      source_fingerprint: "fp-assign-ui-1",
    });
    const txDismiss = createTransaction({
      business_id: BIZ_ID,
      branch_id: BRANCH_ID,
      account_id: null,
      bank_id: 1,
      amount: 400,
      type: "DEBIT",
      reference: "FT-DISMISS-UI-2",
      source_fingerprint: "fp-dismiss-ui-2",
    });
    upsertTransaction(txAssign);
    upsertTransaction(txDismiss);
    saveTransactionSourceSms({
      transaction_reference: "FT-ASSIGN-UI-1",
      body: "Dear Customer, You have received ETB 1,500.00 to your account.",
      sender_address: "CBE",
      received_at: null,
      message_id: null,
    });

    const view = await render(<UnassignedTransactionsScreen />);

    expect(unassignedTransactions$.get()).toHaveLength(2);
    expect(transactionList$.get()).toHaveLength(0);
    expect(
      view.getByText(
        "Dear Customer, You have received ETB 1,500.00 to your account.",
      ),
    ).toBeTruthy();

    await fireEvent.press(
      view.getByTestId(`assign-tx-${txAssign.id}-to-${cbeAccount.id}`),
    );
    expect(unassignedTransactions$.get()).toHaveLength(1);
    expect(transactionList$.get()).toHaveLength(1);
    expect(transactionList$.get()[0]?.owner_assignment_source).toBe(
      manualOwnerAssignment,
    );

    await fireEvent.press(view.getByTestId(`dismiss-tx-${txDismiss.id}`));
    expect(unassignedTransactions$.get()).toHaveLength(0);
    expect(isSmsFingerprintDismissed("fp-dismiss-ui-2")).toBe(true);
  });

  it("shows registered accounts across all branches of the active Business in the assignment picker", async () => {
    setupBusiness();
    const OTHER_BRANCH_ID = "22222222-2222-4222-8222-222222222222";
    const branchBAccount = createAccount({
      business_id: BIZ_ID,
      branch_id: OTHER_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "1****8888",
      account_match_key: "1000181718888",
      account_holder_name: "Bole Branch CBE",
    });
    saveAccount(branchBAccount);

    const tx = createTransaction({
      business_id: BIZ_ID,
      branch_id: BRANCH_ID,
      account_id: null,
      bank_id: 1,
      amount: 900,
      type: "CREDIT",
      reference: "FT-CROSS-BRANCH-1",
      source_fingerprint: "fp-cross-branch-1",
    });
    upsertTransaction(tx);

    const view = await render(<UnassignedTransactionsScreen />);
    await fireEvent.press(
      view.getByTestId(`assign-tx-${tx.id}-to-${branchBAccount.id}`),
    );
    expect(unassignedTransactions$.get()).toHaveLength(0);
    expect(transactionProvider$.byId[tx.id].peek()?.account_id).toBe(
      branchBAccount.id,
    );
  });

  it("deletes an orphaned unassigned transaction directly via the Delete button", async () => {
    setupBusiness();
    const tx = createTransaction({
      business_id: BIZ_ID,
      branch_id: BRANCH_ID,
      account_id: null,
      bank_id: 1,
      amount: 450,
      type: "DEBIT",
      reference: "FT-ORPHAN-DEL-1",
      source_fingerprint: "fp-orphan-del-1",
    });
    upsertTransaction(tx);

    const view = await render(<UnassignedTransactionsScreen />);
    expect(view.getByText("No active accounts found for this bank.")).toBeTruthy();

    await fireEvent.press(view.getByTestId(`delete-tx-${tx.id}`));
    expect(unassignedTransactions$.get()).toHaveLength(0);
    expect(transactionProvider$.byId[tx.id].peek()).toBeUndefined();
    expect(isSmsFingerprintDismissed("fp-orphan-del-1")).toBe(false);
  });
});
