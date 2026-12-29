import * as Notifications from "expo-notifications";
import { CASH_CONSTANTS, buildAtmReference } from "../../constants/cash_constants";
import { createAccount } from "../../models/account";
import { createBank } from "../../models/bank";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../../models/business";
import { createCategory } from "../../models/category";
import { createTransaction } from "../../models/transaction";
import { autoCategoryRuleProvider$ } from "../../providers/auto_category_rule_provider";
import {
  resetNotificationSettingsForTests,
  setNotificationCategorizationRoleEnabled,
  setQuickCategorizeCategories,
} from "../../providers/notification_settings_provider";
import { transactionProvider$ } from "../../providers/transaction_provider";
import {
  clearCategories,
  upsertCategory,
} from "../../repositories/category_repository";
import {
  clearTransactions,
  upsertTransaction,
} from "../../repositories/transaction_repository";
import {
  listDiagnostics,
  resetDiagnosticsForTests,
} from "../../utils/device_diagnostics";
import {
  QUICK_CATEGORIZE_ACTION_PREFIX,
  TRANSACTION_NOTIFICATION_CHANNEL_ID,
  arePermissionsGranted,
  dismissTransactionNotification,
  handleNotificationActionResponse,
  requestPermissionsIfNeeded,
  resetNotificationServiceForTests,
  sendTestSummaryNotification,
  showTransactionNotification,
  startNotificationResponseListener,
} from "../notification_service";
import { findOwnedAccountTransferMatches } from "../owned_account_transfer_service";
import { transactionsToSuppress } from "../self_transfer_notification_resolver";

interface MockNotificationsModule {
  __mockNotificationState: {
    channels: Map<string, Notifications.NotificationChannelInput>;
    categories: Map<string, Notifications.NotificationAction[]>;
    scheduled: Notifications.NotificationRequestInput[];
    dismissed: string[];
  };
  __emitNotificationResponse: (response: Notifications.NotificationResponse) => void;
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

  it("includes category label in Owner mode when categorized and attaches up to 3 quick-categorize actions when uncategorized, omitting both in Cashier mode", async () => {
    clearCategories();
    clearTransactions();
    autoCategoryRuleProvider$.byId.set({});
    resetNotificationSettingsForTests();

    const salesCat = createCategory({
      business_id: businessId,
      name: "Product Sales",
      flow: "income",
    });
    const clientCat = createCategory({
      business_id: businessId,
      name: "Client Payment",
      flow: "income",
    });
    upsertCategory(salesCat);
    upsertCategory(clientCat);
    setQuickCategorizeCategories("income", [salesCat.id, clientCat.id]);

    // 1. Categorized transaction in Owner mode: shows category label, no quick-categorize actions
    const categorizedTx = createTransaction({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 1,
      amount: 1200,
      type: "CREDIT",
      creditor: "Mekdes",
      reference: "FT-CAT-1",
      category_id: salesCat.id,
      source_fingerprint: "fp-cat-1",
    });
    await showTransactionNotification({ transaction: categorizedTx, bank: cbe });
    const catReq = mockNotifications.__mockNotificationState.scheduled.at(-1)!;
    expect(catReq.content.body).toContain("Product Sales");
    expect(catReq.content.categoryIdentifier).toBeUndefined();

    // 2. Uncategorized transaction in Owner mode: attaches quick-categorize actions and handles tap
    const uncatTx = createTransaction({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 1,
      amount: 850,
      type: "CREDIT",
      creditor: "Dawit",
      reference: "FT-UNCAT-1",
      source_fingerprint: "fp-uncat-1",
    });
    upsertTransaction(uncatTx);

    await showTransactionNotification({ transaction: uncatTx, bank: cbe });
    const uncatReq = mockNotifications.__mockNotificationState.scheduled.at(-1)!;
    expect(uncatReq.content.categoryIdentifier).toBe("tx_quick_cat_income");
    const registeredActions =
      mockNotifications.__mockNotificationState.categories.get(
        "tx_quick_cat_income",
      ) ?? [];
    expect(registeredActions).toHaveLength(2);
    expect(registeredActions[0]?.buttonTitle).toBe("Product Sales");

    const sub = startNotificationResponseListener();
    const responsePayload = {
      actionIdentifier: `${QUICK_CATEGORIZE_ACTION_PREFIX}${salesCat.id}`,
      notification: {
        request: {
          identifier: uncatReq.identifier!,
          content: uncatReq.content as Notifications.NotificationContent,
          trigger: null,
        },
        date: Date.now(),
      },
    } as Notifications.NotificationResponse;
    mockNotifications.__emitNotificationResponse(responsePayload);
    await new Promise((r) => setTimeout(r, 10));
    sub.remove();
    expect(
      transactionProvider$.byId[uncatTx.id].peek()?.category_id,
    ).toBe(salesCat.id);
    // Verify direct handler return value as well
    expect(await handleNotificationActionResponse(responsePayload)).toBe(true);
    expect(Object.keys(autoCategoryRuleProvider$.byId.peek())).toHaveLength(0);
    expect(mockNotifications.__mockNotificationState.dismissed).toContain(
      uncatReq.identifier,
    );

    // 3. Cashier mode (`memberRole: "cashier"`): omits both category label and quick-categorize actions
    await showTransactionNotification({
      transaction: categorizedTx,
      bank: cbe,
      memberRole: "cashier",
    });
    const cashierCatReq =
      mockNotifications.__mockNotificationState.scheduled.at(-1)!;
    expect(cashierCatReq.content.body).not.toContain("Product Sales");
    expect(cashierCatReq.content.categoryIdentifier).toBeUndefined();

    await showTransactionNotification({
      transaction: uncatTx,
      bank: cbe,
      memberRole: "cashier",
    });
    const cashierUncatReq =
      mockNotifications.__mockNotificationState.scheduled.at(-1)!;
    expect(cashierUncatReq.content.categoryIdentifier).toBeUndefined();

    // 4. Role-based access: manager is off by default, enabled when owner grants manager role
    await showTransactionNotification({
      transaction: categorizedTx,
      bank: cbe,
      memberRole: "manager",
    });
    expect(
      mockNotifications.__mockNotificationState.scheduled.at(-1)!.content.body,
    ).not.toContain("Product Sales");

    setNotificationCategorizationRoleEnabled("manager", true);
    await showTransactionNotification({
      transaction: categorizedTx,
      bank: cbe,
      memberRole: "manager",
    });
    expect(
      mockNotifications.__mockNotificationState.scheduled.at(-1)!.content.body,
    ).toContain("Product Sales");

    await showTransactionNotification({
      transaction: uncatTx,
      bank: cbe,
      memberRole: "cashier",
    });
    expect(
      mockNotifications.__mockNotificationState.scheduled.at(-1)!.content
        .categoryIdentifier,
    ).toBeUndefined();

    // 5. Partial record with category_ids populated and category_id: null is treated as categorized
    const idsOnlyTx = createTransaction({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 1,
      amount: 600,
      type: "CREDIT",
      creditor: "Mekdes",
      reference: "FT-IDS-ONLY",
      category_id: null,
      category_ids: [salesCat.id],
      source_fingerprint: "fp-ids-only",
    });
    await showTransactionNotification({ transaction: idsOnlyTx, bank: cbe });
    const idsOnlyReq = mockNotifications.__mockNotificationState.scheduled.at(-1)!;
    expect(idsOnlyReq.content.body).toContain("Product Sales");
    expect(idsOnlyReq.content.categoryIdentifier).toBeUndefined();
  });

  it("coalesces concurrent requestPermissionsIfNeeded calls to a single OS prompt", async () => {
    resetNotificationServiceForTests();
    resetDiagnosticsForTests();
    mockNotifications.__resetNotificationsMock();

    const getPermsSpy = jest
      .spyOn(Notifications, "getPermissionsAsync")
      .mockResolvedValue({
        status: Notifications.PermissionStatus.UNDETERMINED,
        expires: "never",
        granted: false,
        canAskAgain: true,
      });

    let resolvePrompt!: (value: Notifications.PermissionResponse) => void;
    const reqPermsSpy = jest
      .spyOn(Notifications, "requestPermissionsAsync")
      .mockImplementation(
        () =>
          new Promise<Notifications.PermissionResponse>((resolve) => {
            resolvePrompt = resolve;
          }),
      );

    const p1 = requestPermissionsIfNeeded();
    const p2 = requestPermissionsIfNeeded();

    // Yield until getPermissionsAsync resolves inside the single coalesced flow
    await new Promise((r) => setTimeout(r, 0));
    expect(reqPermsSpy).toHaveBeenCalledTimes(1);

    resolvePrompt({
      status: Notifications.PermissionStatus.GRANTED,
      expires: "never",
      granted: true,
      canAskAgain: true,
    });

    await expect(Promise.all([p1, p2])).resolves.toEqual([true, true]);

    getPermsSpy.mockRestore();
    reqPermsSpy.mockRestore();
  });

  it("degrades cleanly on API 24 channel/category/rich-schedule errors and handles missing tx actions", async () => {
    resetNotificationServiceForTests();
    resetDiagnosticsForTests();
    mockNotifications.__resetNotificationsMock();

    const channelSpy = jest
      .spyOn(Notifications, "setNotificationChannelAsync")
      .mockRejectedValueOnce(new Error("Channels unsupported on API 24"));
    const categorySpy = jest
      .spyOn(Notifications, "setNotificationCategoryAsync")
      .mockRejectedValueOnce(new Error("Category registration failed"));

    const scheduleSpy = jest
      .spyOn(Notifications, "scheduleNotificationAsync")
      .mockRejectedValueOnce(new Error("Rich vibration option rejected"))
      .mockImplementationOnce(async (request) => {
        mockNotifications.__mockNotificationState.scheduled.push(request);
        return "fallback-notif-id";
      });

    const cat = createCategory({
      business_id: businessId,
      name: "Utilities",
      flow: "expense",
    });
    upsertCategory(cat);
    setQuickCategorizeCategories("expense", [cat.id]);

    const tx = createTransaction({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 1,
      amount: 120,
      type: "DEBIT",
      receiver: "Electric Utility",
      reference: "FT-API24-1",
      category_id: null,
      source_fingerprint: "fp-api24-1",
    });
    const bank = createBank({
      id: 1,
      code: "CBE",
      name: "Commercial Bank of Ethiopia",
      short_name: "CBE",
    });

    const scheduledId = await showTransactionNotification({
      transaction: tx,
      bank,
    });

    expect(scheduledId).toBe("fallback-notif-id");
    expect(scheduleSpy).toHaveBeenCalledTimes(2);
    const fallbackReq = mockNotifications.__mockNotificationState.scheduled.at(-1)!;
    expect(fallbackReq.trigger).toBeNull();
    expect(fallbackReq.content.categoryIdentifier).toBeUndefined();

    const codes = listDiagnostics().map((entry) => entry.code);
    expect(codes).toContain("NOTIFICATION_CHANNEL_INIT_FAILED");
    expect(codes).toContain("NOTIFICATION_CATEGORY_FAILED");
    expect(codes).toContain("NOTIFICATION_SCHEDULE_DEGRADED");

    const summaryId = await sendTestSummaryNotification("daily");
    expect(summaryId).toBeTruthy();

    const missingTxAction = await handleNotificationActionResponse({
      actionIdentifier: `${QUICK_CATEGORIZE_ACTION_PREFIX}${cat.id}`,
      notification: {
        request: {
          identifier: "tx:missing-ref",
          content: {
            title: null,
            subtitle: null,
            body: null,
            categoryIdentifier: null,
            sound: null,
            data: { transactionId: "missing-tx-id" },
          },
          trigger: null,
        },
        date: Date.now(),
      },
    } as Notifications.NotificationResponse);

    expect(missingTxAction).toBe(false);
    expect(mockNotifications.__mockNotificationState.dismissed).not.toContain(
      "tx:missing-ref",
    );

    channelSpy.mockRestore();
    categorySpy.mockRestore();
    scheduleSpy.mockRestore();
  });
});

