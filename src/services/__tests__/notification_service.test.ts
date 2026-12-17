import * as Notifications from "expo-notifications";
import { CASH_CONSTANTS, buildAtmReference } from "../../constants/cash_constants";
import { createAccount } from "../../models/account";
import { createBank } from "../../models/bank";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../../models/business";
import { createTransaction } from "../../models/transaction";
import {
  TRANSACTION_NOTIFICATION_CHANNEL_ID,
  arePermissionsGranted,
  dismissTransactionNotification,
  requestPermissionsIfNeeded,
  resetNotificationServiceForTests,
  showTransactionNotification,
} from "../notification_service";
import { findOwnedAccountTransferMatches } from "../owned_account_transfer_service";
import { transactionsToSuppress } from "../self_transfer_notification_resolver";

interface MockNotificationsModule {
  __mockNotificationState: {
    channels: Map<string, Notifications.NotificationChannelInput>;
    scheduled: Notifications.NotificationRequestInput[];
    dismissed: string[];
  };
  __resetNotificationsMock: () => void;
}

const mockNotifications = Notifications as unknown as MockNotificationsModule;

describe("Local Notifications & Self-Transfer Suppression", () => {
  const businessId = DEFAULT_PREAUTH_BUSINESS_ID;
  const branchId = DEFAULT_PREAUTH_MAIN_BRANCH_ID;

  const cbe = createBank({
    id: 1,
    code: "CBE",
    name: "Commercial Bank Of Ethiopia",
    short_name: "CBE",
    sender_ids: ["CBE"],
    mask_pattern: 3,
    uniform_masking: true,
    sim_based: false,
  });

  const telebirr = createBank({
    id: 6,
    code: "TELEBIRR",
    name: "Telebirr",
    short_name: "Telebirr",
    sender_ids: ["127", "Telebirr"],
    sim_based: true,
  });

  beforeEach(() => {
    resetNotificationServiceForTests();
    mockNotifications.__resetNotificationsMock();
  });

  it("configures MAX importance transactions channel and schedules heads-up notification without exposing current_balance", async () => {
    const tx = createTransaction({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 1,
      amount: 2500,
      type: "CREDIT",
      creditor: "Abubeker Demissise",
      reference: "FT-VERIFY-1",
      current_balance: 98765.43,
      source_fingerprint: "fp-notif-1",
    });

    await showTransactionNotification({ transaction: tx, bank: cbe });

    const channel = mockNotifications.__mockNotificationState.channels.get(
      TRANSACTION_NOTIFICATION_CHANNEL_ID,
    );
    expect(channel).toBeDefined();
    expect(channel?.importance).toBe(Notifications.AndroidImportance.MAX);
    expect(channel?.vibrationPattern).toEqual([0, 250, 250, 250]);
    expect(channel?.sound).toBeUndefined();

    expect(mockNotifications.__mockNotificationState.scheduled).toHaveLength(1);
    const req = mockNotifications.__mockNotificationState.scheduled[0]!;
    expect(req.content.title).toContain("CBE");
    expect(req.content.title).toContain("Money In");
    expect(req.content.body).toContain("2,500.00");
    expect(req.content.body).toContain("Abubeker Demissise");
    expect(req.content.body).toContain("FT-VERIFY-1");
    // Cashier privacy: never expose current_balance in notification text
    expect(req.content.body).not.toContain("98,765.43");
    expect(req.content.body).not.toContain("98765.43");
    expect(req.content.sound).toBe("default");
    expect(req.content.vibrate).toEqual([0, 250, 250, 250]);

    await dismissTransactionNotification(tx);
    expect(mockNotifications.__mockNotificationState.dismissed).toEqual([
      req.identifier,
    ]);
  });

  it("detects owned-account self-transfers and suppresses both legs, ATM cash pairs, and Self-categorized rows", () => {
    const cbeAcc = createAccount({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000123454623",
      account_holder_name: "Matusala Abrha",
    });
    const tbAcc = createAccount({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 6,
      account_number_masked: "0911223344",
      account_match_key: "0911223344",
      account_holder_name: "Matusala Abrha",
    });

    const debit = createTransaction({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 1,
      type: "DEBIT",
      amount: 1500,
      reference: "CBE-OUT-1",
      receiver: "Telebirr Matusala Abrha",
      owner_account_number: "1000123454623",
      source_fingerprint: "fp-self-1",
      transaction_at: "2026-11-20T10:00:00.000Z",
    });
    const credit = createTransaction({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 6,
      type: "CREDIT",
      amount: 1500,
      reference: "TB-IN-1__totals_tb_leg_credit",
      creditor: "Commercial Bank Of Ethiopia",
      owner_account_number: "0911223344",
      source_fingerprint: "fp-self-2",
      transaction_at: "2026-11-20T10:02:00.000Z",
    });

    const matches = findOwnedAccountTransferMatches({
      transactions: [debit, credit],
      banks: [cbe, telebirr],
      accounts: [cbeAcc, tbAcc],
    });
    expect(matches).toHaveLength(1);

    const suppressed = transactionsToSuppress({
      transaction: credit,
      transactions: [debit, credit],
      banks: [cbe, telebirr],
      accounts: [cbeAcc, tbAcc],
      categories: [],
    });
    expect(suppressed.map((t) => t.reference)).toEqual([
      "CBE-OUT-1",
      "TB-IN-1__totals_tb_leg_credit",
    ]);

    // ATM pair suppression
    const atmDebit = createTransaction({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 1,
      type: "DEBIT",
      amount: 1000,
      reference: "ATM-REF-9",
      source_fingerprint: "fp-atm-1",
    });
    const atmCash = createTransaction({
      business_id: businessId,
      branch_id: branchId,
      bank_id: CASH_CONSTANTS.BANK_ID,
      type: "CREDIT",
      amount: 1000,
      reference: buildAtmReference("ATM-REF-9"),
      source_fingerprint: "fp-atm-cash-1",
    });
    const atmSuppressed = transactionsToSuppress({
      transaction: atmDebit,
      transactions: [atmDebit, atmCash],
      banks: [cbe, telebirr],
      accounts: [cbeAcc, tbAcc],
      categories: [],
    });
    expect(atmSuppressed.map((t) => t.reference)).toEqual([
      "ATM-REF-9",
      buildAtmReference("ATM-REF-9"),
    ]);

    // Self category suppression
    const selfCatTx = createTransaction({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 1,
      type: "DEBIT",
      amount: 300,
      reference: "SELF-CAT-1",
      category_id: "cat-self-uuid",
      source_fingerprint: "fp-self-cat",
    });
    expect(
      transactionsToSuppress({
        transaction: selfCatTx,
        transactions: [selfCatTx],
        banks: [cbe],
        accounts: [cbeAcc],
        categories: [{ id: "cat-self-uuid", name: "Self" }],
      }).map((t) => t.reference),
    ).toEqual(["SELF-CAT-1"]);
  });

  it("checks and requests notification permissions when not yet granted", async () => {
    const getPermsSpy = jest
      .spyOn(Notifications, "getPermissionsAsync")
      .mockResolvedValueOnce({
        status: Notifications.PermissionStatus.UNDETERMINED,
        expires: "never",
        granted: false,
        canAskAgain: true,
      })
      .mockResolvedValueOnce({
        status: Notifications.PermissionStatus.UNDETERMINED,
        expires: "never",
        granted: false,
        canAskAgain: true,
      });
    const reqPermsSpy = jest
      .spyOn(Notifications, "requestPermissionsAsync")
      .mockResolvedValueOnce({
        status: Notifications.PermissionStatus.GRANTED,
        expires: "never",
        granted: true,
        canAskAgain: true,
      });

    expect(await arePermissionsGranted()).toBe(false);
    expect(await requestPermissionsIfNeeded()).toBe(true);
    expect(reqPermsSpy).toHaveBeenCalledTimes(1);
    expect(
      mockNotifications.__mockNotificationState.channels.has(
        TRANSACTION_NOTIFICATION_CHANNEL_ID,
      ),
    ).toBe(true);

    getPermsSpy.mockRestore();
    reqPermsSpy.mockRestore();
  });
});

