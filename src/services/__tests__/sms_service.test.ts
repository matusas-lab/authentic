import type { AppStateStatus } from "react-native";
import { mapPersistences } from "@legendapp/state/persist";
import * as Notifications from "expo-notifications";
import * as ExpoSmsListener from "expo-sms-listener";
import { CASH_CONSTANTS, buildAtmReference } from "../../constants/cash_constants";
import { createAccount } from "../../models/account";
import { createAutoCategoryRule } from "../../models/auto_category_rule";
import {
  createBusiness,
  DEFAULT_PREAUTH_BUSINESS_ID,
} from "../../models/business";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
import {
  automaticOwnerAssignment,
  manualOwnerAssignment,
  selectedCategoryIds,
} from "../../models/transaction";
import { accountProvider$ } from "../../providers/account_provider";
import {
  autoCategoryRuleProvider$,
  setAutoCategorizationEnabled,
} from "../../providers/auto_category_rule_provider";
import { businessProvider$ } from "../../providers/business_provider";
import { failedParseProvider$ } from "../../providers/failed_parse_provider";
import { transactionProvider$ } from "../../providers/transaction_provider";
import {
  clearAccounts,
  ensureCashAccount,
  saveAccount,
} from "../../repositories/account_repository";
import { upsertAutoCategoryRule } from "../../repositories/auto_category_rule_repository";
import { initializeDefaultBusinessContext } from "../../repositories/business_repository";
import { clearFailedParses } from "../../repositories/failed_parse_repository";
import {
  ObservablePersistMMKVv4,
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  type MmkvStorageLike,
  resetMmkvFactory,
} from "../../repositories/mmkv_persistence";
import {
  clearTransactions,
  getAllTransactions,
  getTransactionByReference,
  upsertTransaction,
} from "../../repositories/transaction_repository";
import {
  clearTransactionSourceSms,
  getTransactionSourceSmsByReference,
  listTransactionSourceSms,
} from "../../repositories/transaction_source_sms_repository";
import { SmsFilter, type SmsMessage } from "../../../modules/sms-reader";
import { resetNotificationServiceForTests } from "../notification_service";
import {
  ParseStatus,
  getLastSmsCatchupAt,
  getRelevantBank,
  isRelevantMessage,
  looksLikeTransactionMessage,
  onBackgroundMessage,
  processInboxMessages,
  processMessage,
  processMessageInternal,
  resetSmsServiceStateForTests,
  retryFailedParse,
  startSmsIngestion,
  syncBankSmsRange,
  syncMissedBankSmsSinceLastCatchup,
  syncTodayBankSms,
} from "../sms_service";

interface MockNotificationsModule {
  __mockNotificationState: {
    channels: Map<string, Notifications.NotificationChannelInput>;
    scheduled: Notifications.NotificationRequestInput[];
    dismissed: string[];
  };
  __resetNotificationsMock: () => void;
}

const mockNotifications = Notifications as unknown as MockNotificationsModule;

describe("SMS Collection & Ingestion Engine (Design 3 & MMKV v4 Persistence)", () => {
  const sampleCbeCredit =
    "Dear Matusala Abrha Alemayoh You have received ETB 2,500.00 from account 1***8132 (Abubeker Demissise Shewanega) to your account 1***4623. Your current balance is ETB2,695.27. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxzIrFFkAajkLwkVD";

  const sampleCbeTransfer =
    "Dear Matusala Abrha Alemayoh You have successfully transferred ETB3000.00 from account 1***4623 to account 1***9867 (Abebayehu Deboch Debisa). Service charge of ETB 1.00 and VAT(15%) of ETB0.15 and Disaster Recovery(5%) of 0.05 with total of ETB3001.20 .Your current balance is ETB41,472.68. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxG64qtwCxNvE8Ppu";

  const sampleDashenTransfer =
    "Dear Feysel, you have successfully transferred ETB 2,000.00 from your account 2940****211 to Feysel Sied Ibrahim tele birr account +251986776393 on 2026-07-27 at 01:21:03 with transaction reference C12LTWI2620800WH. The service charge is ETB 5, VAT (15%) ETB 0.75 and DRRF (5%) ETB 0.25. Your current balance is ETB 21,244.48. Download receipt: = https://receipts.dashenbanksc.com/receipt/C12LTWI2620800WH";

  const sampleTelebirrCredit =
    "Dear Matusala You have received ETB 450.00 from Abebe Bikila (251911223344) on 20/11/2026 14:00:00. Your transaction number is TB100200. Your current E-Money Account balance is ETB 1,950.00. Thank you for using telebirr.";

  const sampleTelebirrAtmAuth =
    "ATM withdrawal secret code is 492019. Please use this code to withdraw cash from any ATM.";

  const sampleTelebirrAirtime =
    "You have received ETB 50.00 airtime from 0911223344. Your transaction number is TB991122. Thank you for using Telebirr.";

  let backing: MmkvStorageLike;

  function registerDefaultTestAccounts(): void {
    saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000123454623",
        account_holder_name: "Matusala Abrha",
        is_default: true,
      }),
    );
    saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 4,
        account_number_masked: "2940****211",
        account_match_key: "2940****211",
        account_holder_name: "Feysel",
        is_default: true,
      }),
    );
    saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 6,
        account_number_masked: "0911223344",
        account_match_key: "0911223344",
        account_holder_name: "Matusala",
        is_default: true,
      }),
    );
  }

  function resetProviders(): void {
    mapPersistences.delete(ObservablePersistMMKVv4);
    businessProvider$.set({
      businesses: {},
      branches: {},
      activeBusinessId: null,
      activeBranchId: null,
    });
    clearAccounts();
    clearTransactions();
    clearFailedParses();
    autoCategoryRuleProvider$.byId.set({});
    clearTransactionSourceSms();
    initializeDefaultBusinessContext();
  }

  beforeEach(() => {
    backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);
    resetSmsServiceStateForTests();
    resetNotificationServiceForTests();
    mockNotifications.__resetNotificationsMock();
    resetProviders();
  });

  afterEach(() => {
    resetSmsServiceStateForTests();
    resetMmkvFactory();
  });

  it("identifies bank relevance for Ethiopian bank sender IDs and returns null on miss", async () => {
    expect(
      await isRelevantMessage("CBE", { allowRemoteBankFetch: false }),
    ).toBe(true);
    expect(
      await isRelevantMessage("127", { allowRemoteBankFetch: false }),
    ).toBe(true);
    expect(
      await isRelevantMessage("Telebirr", { allowRemoteBankFetch: false }),
    ).toBe(true);
    expect(
      await isRelevantMessage("DashenBank", { allowRemoteBankFetch: false }),
    ).toBe(true);
    expect(
      await isRelevantMessage("UnknownSpamSender", {
        allowRemoteBankFetch: false,
      }),
    ).toBe(false);

    const cbeBank = await getRelevantBank("CBE", {
      allowRemoteFetch: false,
    });
    expect(cbeBank).toBeTruthy();
    expect(cbeBank?.name).toBe("Commercial Bank Of Ethiopia");
    expect(
      await getRelevantBank("UnknownSpamSender", { allowRemoteFetch: false }),
    ).toBeNull();
  });

  it("distinguishes financial messages from non-financial messages", () => {
    expect(looksLikeTransactionMessage(sampleCbeCredit)).toBe(true);
    expect(looksLikeTransactionMessage(sampleDashenTransfer)).toBe(true);
    expect(
      looksLikeTransactionMessage("Hey bro, are we meeting for coffee today?"),
    ).toBe(false);
  });

  it("rejects SMS from banks with no registered Account", async () => {
    // Only Cash Wallet exists; no CBE account registered
    const internalRes = await processMessageInternal(sampleCbeCredit, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
    expect(internalRes.status).toBe(ParseStatus.unregisteredBank);

    const tx = await processMessage(sampleCbeCredit, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
    expect(tx).toBeNull();
    expect(getAllTransactions(DEFAULT_PREAUTH_BUSINESS_ID)).toHaveLength(0);
  });

  it("filters out non-ledger Telebirr notices (ATM codes & airtime receipts) without persisting", async () => {
    registerDefaultTestAccounts();

    const atmResult = await processMessage(sampleTelebirrAtmAuth, "Telebirr", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      sourceMessageId: "1",
      sourceSubscriptionId: 1,
    });
    expect(atmResult).toBeNull();

    const airtimeResult = await processMessage(
      sampleTelebirrAirtime,
      "Telebirr",
      {
        allowRemoteBankFetch: false,
        allowRemotePatternFetch: false,
        sourceMessageId: "2",
        sourceSubscriptionId: 1,
      },
    );
    expect(airtimeResult).toBeNull();
    expect(getAllTransactions(DEFAULT_PREAUTH_BUSINESS_ID)).toHaveLength(0);
  });

  it("persists CBE Credit with Addis Ababa calendar buckets, FNV-1a fingerprint, and local source SMS", async () => {
    registerDefaultTestAccounts();

    // 22:00 UTC is 01:00 next day in Africa/Addis_Ababa (UTC+3)
    const receivedAt = new Date("2026-11-20T22:00:00.000Z");

    const tx = await processMessage(sampleCbeCredit, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      messageDate: receivedAt,
      sourceMessageId: "msg-abc-999",
      ports: {
        now: () => new Date("2026-11-20T22:00:05.000Z"),
      },
    });

    expect(tx).toBeTruthy();
    expect(tx?.business_id).toBe(DEFAULT_PREAUTH_BUSINESS_ID);
    expect(tx?.branch_id).toBe(DEFAULT_PREAUTH_MAIN_BRANCH_ID);
    expect(tx?.amount).toBe(2500);
    expect(tx?.type).toBe("CREDIT");
    expect(tx?.reference).toBe("v2-hfHCxzIrFFkAajkLwkVD");
    expect(tx?.current_balance).toBe(2695.27);
    expect(tx?.creditor).toBe("Abubeker Demissise Shewanega");
    expect(tx?.owner_assignment_source).toBe(automaticOwnerAssignment);
    expect(tx?.source_type).toBe("sms");
    expect(tx?.source_message_id).toBe("msg-abc-999");
    expect(tx?.source_fingerprint).toHaveLength(16);
    expect(tx?.year).toBe(2026);
    expect(tx?.month).toBe(11);
    expect(tx?.day).toBe(21);

    expect(transactionProvider$.byId[tx!.id].peek()?.amount).toBe(2500);

    const sourceRecord = getTransactionSourceSmsByReference(tx!.reference!);
    expect(sourceRecord?.body).toBe(sampleCbeCredit);
    expect(sourceRecord?.sender_address).toBe("CBE");
    expect(sourceRecord?.message_id).toBe("msg-abc-999");
  });

  it("parses CBE Transfer with VAT, service charge, DRRF, total amount, and numeric balance", async () => {
    registerDefaultTestAccounts();

    const tx = await processMessage(sampleCbeTransfer, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });

    expect(tx).toBeTruthy();
    expect(tx?.amount).toBe(3000);
    expect(tx?.type).toBe("DEBIT");
    expect(tx?.service_charge).toBe(1.0);
    expect(tx?.vat).toBe(0.15);
    expect(tx?.disaster_recovery).toBe(0.05);
    expect(tx?.total_amount).toBe(3001.2);
    expect(tx?.current_balance).toBe(41472.68);
    expect(tx?.reference).toBe("v2-hfHCxG64qtwCxNvE8Ppu");
  });

  it("parses Dashen Bank Transfer with explicit reference and fees", async () => {
    registerDefaultTestAccounts();

    const tx = await processMessage(sampleDashenTransfer, "DashenBank", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });

    expect(tx).toBeTruthy();
    expect(tx?.amount).toBe(2000);
    expect(tx?.type).toBe("DEBIT");
    expect(tx?.service_charge).toBe(5.0);
    expect(tx?.vat).toBe(0.75);
    expect(tx?.disaster_recovery).toBe(0.25);
    expect(tx?.current_balance).toBe(21244.48);
    expect(tx?.reference).toBe("C12LTWI2620800WH");
  });

  it("applies AutoCategoryRule matching from autoCategoryRuleProvider$", async () => {
    registerDefaultTestAccounts();

    upsertAutoCategoryRule(
      createAutoCategoryRule({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        category_id: "cat-sales-primary",
        counterparty: "abubeker demissise shewanega",
        flow: "income",
        is_primary: true,
      }),
    );

    const tx = await processMessage(sampleCbeCredit, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });

    expect(tx?.category_id).toBe("cat-sales-primary");
    expect(selectedCategoryIds(tx!)).toEqual(["cat-sales-primary"]);
  });

  it("skips AutoCategoryRule matching when autoCategoryRuleProvider$.enabled is false", async () => {
    registerDefaultTestAccounts();

    upsertAutoCategoryRule(
      createAutoCategoryRule({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        category_id: "cat-sales-primary",
        counterparty: "abubeker demissise shewanega",
        flow: "income",
        is_primary: true,
      }),
    );

    setAutoCategorizationEnabled(false);
    try {
      const tx = await processMessage(sampleCbeCredit, "CBE", {
        allowRemoteBankFetch: false,
        allowRemotePatternFetch: false,
      });

      expect(tx?.category_id).toBeNull();
      expect(selectedCategoryIds(tx!)).toEqual([]);
    } finally {
      setAutoCategorizationEnabled(true);
    }
  });

  it("matches phone/mask/greeting, binds dual-SIM sms_subscription_id, and falls back deterministically to is_default", async () => {
    // 1. Two Telebirr accounts: primary (SIM 1 learned from greeting) & secondary (SIM 2)
    const tbMain = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 6,
        account_number_masked: "0911223344",
        account_match_key: "+251911223344",
        account_holder_name: "Matusala",
      }),
    );
    const tbStore = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 6,
        account_number_masked: "0922334455",
        account_match_key: "0922334455",
        account_holder_name: "Store Cashier",
        sms_subscription_id: 2,
      }),
    );

    // Explicit greeting "Dear Matusala" on SIM 1 binds sms_subscription_id = 1 to tbMain
    const learnedTx = await processMessage(sampleTelebirrCredit, "127", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      sourceMessageId: "tb-learn-1",
      sourceSubscriptionId: 1,
    });
    expect(learnedTx?.account_id).toBe(tbMain.id);
    expect(learnedTx?.owner_assignment_source).toBe(automaticOwnerAssignment);
    expect(accountProvider$.byId[tbMain.id].peek()?.sms_subscription_id).toBe(
      1,
    );

    // Subsequent Telebirr SMS with generic greeting "Dear Customer" and counterparty 0911223344 on SIM 2
    // routes to tbStore via dual-SIM sms_subscription_id = 2 rather than counterparty phone
    const genericTelebirrOnSim2 =
      "Dear Customer You have received ETB 300.00 from Matusala (251911223344) on 21/11/2026 10:00:00. Your transaction number is TB200300. Your current E-Money Account balance is ETB 800.00. Thank you for using telebirr.";
    const sim2Tx = await processMessage(genericTelebirrOnSim2, "127", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      sourceMessageId: "tb-sim2-1",
      sourceSubscriptionId: 2,
    });
    expect(sim2Tx?.account_id).toBe(tbStore.id);
    expect(sim2Tx?.owner_account_number).toBe("0922334455");
    expect(sim2Tx?.owner_assignment_source).toBe(automaticOwnerAssignment);

    // 2. CBE accounts: generic SMS without account number falls back to is_default and records defaultOwnerAssignment
    const cbeDefault = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000123454623",
        account_holder_name: "Matusala Abrha",
        include_in_totals: false,
        is_dormant: false,
      }),
    );
    const cbeSecondary = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***9867",
        account_match_key: "1000999999867",
        account_holder_name: "Reserve Account",
      }),
    );

    // ADR 0007: Generic SMS omitting explicit account number is held locally as Unassigned (account_id: null)
    const genericCbeCredited =
      "Dear Customer, your Account has been credited with ETB 750.00 on 21/11/2026. Your Current Balance is ETB 3,500.00. Ref: CBE-DEF-1";
    const defaultFallbackTx = await processMessage(genericCbeCredited, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      messageDate: new Date("2026-11-21T10:00:00.000Z"),
      sourceSubscriptionId: 0,
      ports: {
        config: {
          getPatterns: async () => [
            {
              bankId: 1,
              senderId: "CBE",
              regex:
                "credited\\s+with\\s+ETB\\s*(?<amount>[\\d,.]+).*?Current\\s+Balance\\s+is\\s+ETB\\s*(?<balance>[\\d,.]+).*?Ref:\\s*(?<reference>[A-Za-z0-9-]+)",
              type: "CREDIT",
              description: "CBE generic credit",
              refRequired: true,
              hasAccount: false,
            },
          ],
        },
      },
    });
    expect(defaultFallbackTx?.account_id).toBeNull();
    expect(defaultFallbackTx?.owner_account_number).toBeNull();
    expect(defaultFallbackTx?.owner_assignment_source).toBeNull();
    expect(
      accountProvider$.byId[cbeDefault.id].peek()?.sms_subscription_id,
    ).toBeNull();

    // Masked suffix matching routes "1***9867" to cbeSecondary
    const cbeToSecondary =
      "Dear Customer You have received ETB 600.00 from account 1***8132 (Dawit) to your account 1***9867. Your current balance is ETB 1,600.00. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-SEC9867";
    const maskMatchTx = await processMessage(cbeToSecondary, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      messageDate: new Date("2026-11-21T11:00:00.000Z"),
    });
    expect(maskMatchTx?.account_id).toBe(cbeSecondary.id);
    expect(maskMatchTx?.owner_assignment_source).toBe(automaticOwnerAssignment);
  });

  it("updates Account balance from newer Bank SMS current_balance while ignoring older SMS and preserving flags", async () => {
    const cbeAcc = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000123454623",
        account_holder_name: "Matusala Abrha",
        balance: 1000,
        include_in_totals: false,
        is_dormant: true,
        sms_subscription_id: 1,
      }),
    );

    // Newer SMS sets balance = 2695.27
    await processMessage(sampleCbeCredit, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      messageDate: new Date("2026-11-21T12:00:00.000Z"),
    });

    const afterNewer = accountProvider$.byId[cbeAcc.id].peek()!;
    expect(afterNewer.balance).toBe(2695.27);
    expect(afterNewer.balance_updated_at).toBe("2026-11-21T12:00:00.000Z");
    expect(afterNewer.include_in_totals).toBe(false);
    expect(afterNewer.is_dormant).toBe(true);
    expect(afterNewer.is_default).toBe(true);
    expect(afterNewer.sms_subscription_id).toBe(1);

    // Older historical SMS (balance 41,472.68 on 2026-11-19) must NOT overwrite newer balance
    await processMessage(sampleCbeTransfer, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      messageDate: new Date("2026-11-19T12:00:00.000Z"),
    });

    const afterOlder = accountProvider$.byId[cbeAcc.id].peek()!;
    expect(afterOlder.balance).toBe(2695.27);
    expect(afterOlder.balance_updated_at).toBe("2026-11-21T12:00:00.000Z");
  });

  it("handles onBackgroundMessage SmsBackgroundTaskData with canonical SIM lookup, notification, and dedup on catch-up", async () => {
    const realBizId = "11111111-1111-4111-8111-111111111111";
    businessProvider$.businesses[realBizId].set(
      createBusiness({
        id: realBizId,
        name: "Test Biz",
        code: "TEST",
        created_by: "owner-1",
      }),
    );
    businessProvider$.activeBusinessId.set(realBizId);
    saveAccount(
      createAccount({
        business_id: realBizId,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 6,
        account_number_masked: "0911223344",
        account_match_key: "0911223344",
        account_holder_name: "Matusala",
        sms_subscription_id: 1,
        is_default: true,
      }),
    );
    saveAccount(
      createAccount({
        business_id: realBizId,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 6,
        account_number_masked: "0922334455",
        account_match_key: "0922334455",
        account_holder_name: "Store Wallet",
        sms_subscription_id: 2,
      }),
    );

    const notified: string[] = [];
    const timestamp = 1763647200000;

    const canonicalInboxCopy: SmsMessage = {
      id: "inbox-tb-77",
      originatingAddress: "127",
      body: sampleTelebirrCredit,
      timestamp,
      subscriptionId: 2,
    };

    await onBackgroundMessage(
      {
        originatingAddress: "Telebirr",
        body: sampleTelebirrCredit,
        timestamp,
      },
      {
        inboxReader: async () => [canonicalInboxCopy],
        notifier: {
          showTransactionNotification: ({ transaction }) => {
            notified.push(transaction.reference ?? "");
          },
        },
        sleep: async () => {},
      },
    );

    const allAfterBg = getAllTransactions(realBizId);
    expect(allAfterBg).toHaveLength(1);
    const saved = allAfterBg[0]!;
    expect(saved.source_message_id).toBe("inbox-tb-77");
    expect(saved.source_subscription_id).toBe(2);
    expect(saved.reference).toBe("TB100200__totals_tb_leg_credit");
    expect(notified).toEqual(["TB100200__totals_tb_leg_credit"]);

    // Subsequent foreground catch-up receives the same inbox copy -> deduplicates without creating a 2nd row
    const catchup = await processInboxMessages([canonicalInboxCopy], {
      ports: {
        sleep: async () => {},
      },
    });
    expect(catchup.duplicates).toBe(1);
    expect(catchup.added).toBe(0);
    expect(getAllTransactions(realBizId)).toHaveLength(1);
  });

  it("dispatches expo-notifications for regular Bank SMS and suppresses self-transfers between owned Accounts", async () => {
    const cbeAcc = saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000123454623",
        account_holder_name: "Matusala Abrha",
      }),
    );
    saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 6,
        account_number_masked: "0911223344",
        account_match_key: "0911223344",
        account_holder_name: "Matusala Abrha",
      }),
    );

    // 1. Regular customer transfer dispatches expo-notifications alert without current_balance
    const regularTx = await processMessage(sampleCbeCredit, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      notifyUser: true,
      messageDate: new Date("2026-11-21T09:00:00.000Z"),
    });
    expect(regularTx).toBeTruthy();
    expect(mockNotifications.__mockNotificationState.scheduled).toHaveLength(1);
    expect(mockNotifications.__mockNotificationState.scheduled[0]!.content.body).not.toContain(
      "2,695.27",
    );

    mockNotifications.__resetNotificationsMock();

    // 2. Self-transfer from owned CBE account to owned Telebirr account:
    //    CBE debit arrives first (notification shown), then matching Telebirr credit arrives 2 mins later -> suppressed & CBE notification dismissed
    const selfDebitSms =
      "Dear Matusala Abrha You have successfully transferred ETB1,500.00 from account 1***4623 to account 0911223344 (Telebirr Matusala Abrha). Service charge of ETB 0.00 and VAT(15%) of ETB0.00 and Disaster Recovery(5%) of 0.00 with total of ETB1500.00 .Your current balance is ETB10,000.00. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-SELFDEBIT1";
    const selfCreditSms =
      "Dear Matusala Abrha You have received ETB 1,500.00 from Commercial Bank Of Ethiopia (1000123454623) on 21/11/2026 10:02:00. Your transaction number is TB-SELF-1. Your current E-Money Account balance is ETB 5,500.00. Thank you for using telebirr.";

    const selfDebitTx = await processMessage(selfDebitSms, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      notifyUser: true,
      messageDate: new Date("2026-11-21T10:00:00.000Z"),
    });
    expect(selfDebitTx?.account_id).toBe(cbeAcc.id);
    expect(mockNotifications.__mockNotificationState.scheduled).toHaveLength(1);

    const selfCreditTx = await processMessage(selfCreditSms, "127", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      notifyUser: true,
      messageDate: new Date("2026-11-21T10:02:00.000Z"),
    });
    expect(selfCreditTx).toBeTruthy();
    // Telebirr self-transfer leg must NOT schedule a 2nd notification, and dismisses the CBE debit leg notification
    expect(mockNotifications.__mockNotificationState.scheduled).toHaveLength(1);
    expect(mockNotifications.__mockNotificationState.dismissed).toContain(
      "tx:v2-SELFDEBIT1",
    );
  });

  it("enforces 3-stage deduplication and preserves manual ownership", async () => {
    registerDefaultTestAccounts();

    const tx1 = await processMessage(sampleCbeCredit, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      sourceMessageId: "id-1",
    });
    expect(tx1).toBeTruthy();

    // Mark manual ownership on saved tx
    upsertTransaction({
      ...tx1!,
      owner_account_number: "1***4623",
      owner_assignment_source: manualOwnerAssignment,
    });

    // Stage 1 duplicate (same fingerprint)
    const txDup = await processMessage(sampleCbeCredit, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      sourceMessageId: "id-1",
    });
    expect(txDup).toBeNull();
    expect(getAllTransactions(DEFAULT_PREAUTH_BUSINESS_ID)).toHaveLength(1);
    expect(
      getTransactionByReference("v2-hfHCxzIrFFkAajkLwkVD")
        ?.owner_assignment_source,
    ).toBe(manualOwnerAssignment);

    // Stage 3 Dashen exact amount+balance duplicate with a different reference
    const d1 = await processMessage(sampleDashenTransfer, "DashenBank", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
    expect(d1).toBeTruthy();

    const dashenDupDifferentRef = sampleDashenTransfer.replace(
      /C12LTWI2620800WH/g,
      "C12LTWI2620800ZZ",
    );
    const d2 = await processMessage(dashenDupDifferentRef, "DashenBank", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
    expect(d2).toBeNull();
    expect(
      getAllTransactions(DEFAULT_PREAUTH_BUSINESS_ID).filter(
        (t) => t.bank_id === 4,
      ),
    ).toHaveLength(1);
  });

  it("creates balanced ATM Cash Wallet CREDIT counterpart linked to Cash account_id and avoids duplicates on repeat ingestion", async () => {
    registerDefaultTestAccounts();
    const cashAcc = ensureCashAccount();

    const atmCutoffNow = new Date("2026-11-20T08:00:00.000Z");
    const atmTime = new Date("2026-11-20T09:00:00.000Z");

    // Initialize cutoff before ATM withdrawal occurs
    await syncTodayBankSms({
      ports: {
        now: () => atmCutoffNow,
        inboxReader: async () => [],
      },
    });

    const atmSms =
      "Dear Customer, your Account 1****4623 has been debited with ETB 1,000.00 on ATM withdrawal. Your Current Balance is ETB 9,000.00.";
    const withdrawal = await processMessage(atmSms, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      messageDate: atmTime,
      sourceMessageId: "atm-msg-1",
      ports: { now: () => atmTime },
    });

    expect(withdrawal).toBeTruthy();
    const cashRef = buildAtmReference(withdrawal!.reference!);
    const cashLeg = getTransactionByReference(cashRef);
    expect(cashLeg).toBeTruthy();
    expect(cashLeg?.bank_id).toBe(CASH_CONSTANTS.BANK_ID);
    expect(cashLeg?.account_id).toBe(cashAcc.id);
    expect(cashLeg?.type).toBe("CREDIT");
    expect(cashLeg?.amount).toBe(1000);
    expect(cashLeg?.account_number).toBe(CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER);

    // Repeat ingestion with different messageId (same reference) must NOT duplicate cash_atm_ counterpart
    const repeat = await processMessage(atmSms, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      messageDate: atmTime,
      sourceMessageId: "atm-msg-2",
      ports: { now: () => atmTime },
    });
    expect(repeat).toBeNull();
    expect(
      getAllTransactions(DEFAULT_PREAUTH_BUSINESS_ID).filter(
        (t) => t.reference === cashRef,
      ),
    ).toHaveLength(1);
  });

  it("queries inbox via syncBankSmsRange and persists catch-up cursor only when error-free", async () => {
    registerDefaultTestAccounts();

    const queriedFilters: unknown[] = [];
    const start = new Date(1700000000000);
    const end = new Date(1700000100000);

    const syncResult = await syncBankSmsRange({
      start,
      includeStart: true,
      end,
      includeEnd: true,
      ports: {
        inboxReader: async (options) => {
          queriedFilters.push(options);
          return [
            {
              id: "10",
              originatingAddress: "CBE",
              body: sampleCbeCredit,
              timestamp: 1700000050000,
              subscriptionId: 1,
            },
          ];
        },
      },
    });

    expect(queriedFilters).toHaveLength(1);
    const q0 = queriedFilters[0] as {
      filter: SmsFilter;
      sortOrder: { value: string }[];
      limit?: number;
    };
    expect(q0.filter).toBeInstanceOf(SmsFilter);
    expect(q0.sortOrder[0]!.value).toBe("date DESC");
    expect(q0.limit).toBe(50);
    expect(syncResult.processed).toBe(1);
    expect(syncResult.added).toBe(1);

    // Failing catch-up run must NOT advance the persisted catch-up cursor
    const failingNow = new Date("2026-11-20T12:00:00.000Z");
    const failedCatchup = await syncMissedBankSmsSinceLastCatchup({
      ports: {
        platformOS: "android",
        now: () => failingNow,
        inboxReader: async () => {
          throw new Error("Cursor read failed");
        },
      },
    });
    expect(failedCatchup.errors).toBe(1);
    expect(await getLastSmsCatchupAt()).toBeNull();

    // Error-free catch-up advances the cursor in MMKV v4
    const successNow = new Date("2026-11-20T12:05:00.000Z");
    const okCatchup = await syncMissedBankSmsSinceLastCatchup({
      ports: {
        platformOS: "android",
        now: () => successNow,
        inboxReader: async () => [
          {
            id: "20",
            originatingAddress: "DashenBank",
            body: sampleDashenTransfer,
            timestamp: successNow.getTime() - 1000,
          },
        ],
      },
    });
    expect(okCatchup.errors).toBe(0);
    expect(okCatchup.added).toBe(1);
    expect((await getLastSmsCatchupAt())?.getTime()).toBe(successNow.getTime());

    // Rehydration check: reset Legend-State cache and confirm persisted state survives from MMKV backing
    mapPersistences.delete(ObservablePersistMMKVv4);
    expect(listTransactionSourceSms().length).toBeGreaterThanOrEqual(2);
    expect(await getLastSmsCatchupAt()).toEqual(successNow);
  });

  it("starts live ingestion with static listener port, wires AppState catch-up, and supports retryFailedParse", async () => {
    registerDefaultTestAccounts();

    let listenerCb:
      | ((msg: {
          originatingAddress: string;
          body: string;
          timestamp: number;
        }) => void)
      | null = null;
    let appStateCb: ((state: AppStateStatus) => void) | null = null;
    const removed = { sms: false, appState: false };
    let serviceStarted = false;

    const handle = await startSmsIngestion({
      ports: {
        platformOS: "android",
        smsListener: {
          checkPermission: async () => ({ granted: true }),
          startService: async () => {
            serviceStarted = true;
          },
          addListener: (cb) => {
            listenerCb = cb;
            return {
              remove: () => {
                removed.sms = true;
              },
            };
          },
        },
        inboxReader: async () => [
          {
            id: "catchup-1",
            originatingAddress: "DashenBank",
            body: sampleDashenTransfer,
            timestamp: Date.now() - 500,
          },
        ],
      },
      appState: {
        currentState: "background",
        addEventListener: (_type, cb) => {
          appStateCb = cb;
          return {
            remove: () => {
              removed.appState = true;
            },
          };
        },
      },
    });

    expect(handle.granted).toBe(true);
    expect(serviceStarted).toBe(true);
    expect(listenerCb).not.toBeNull();
    expect(appStateCb).not.toBeNull();

    // Deliver live SMS over foreground listener
    listenerCb!({
      originatingAddress: "CBE",
      body: sampleCbeCredit,
      timestamp: Date.now(),
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(getTransactionByReference("v2-hfHCxzIrFFkAajkLwkVD")).toBeTruthy();

    // Trigger background -> active transition to run syncMissedBankSmsSinceLastCatchup
    appStateCb!("active");
    await new Promise((r) => setTimeout(r, 50));
    expect(getTransactionByReference("C12LTWI2620800WH")).toBeTruthy();

    // retryFailedParse parses without throwing or notifying
    const retryRes = await retryFailedParse(sampleCbeTransfer, "CBE");
    expect(retryRes.isResolved).toBe(true);
    expect(retryRes.transaction?.reference).toBe("v2-hfHCxG64qtwCxNvE8Ppu");

    handle.stop();
    expect(removed.sms).toBe(true);
    expect(removed.appState).toBe(true);
  });

  it("persists unparseable financial Bank SMS to failedParseProvider$ when recordFailure is enabled", async () => {
    registerDefaultTestAccounts();
    const unparseableCbeBody =
      "Dear Matusala, your account 1***4623 was credited with ETB 999.00 via new format.";
    const receivedAt = new Date("2026-04-02T09:15:00.000Z");

    const retryResult = await processMessageInternal(unparseableCbeBody, "CBE", {
      messageDate: receivedAt,
      recordFailure: false,
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
    expect(retryResult.status).toBe(ParseStatus.noPattern);
    expect(Object.keys(failedParseProvider$.byId.peek())).toHaveLength(0);

    const liveResult = await processMessageInternal(unparseableCbeBody, "CBE", {
      messageDate: receivedAt,
      recordFailure: true,
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
    expect(liveResult.status).toBe(ParseStatus.noPattern);

    const stored = Object.values(failedParseProvider$.byId.peek());
    expect(stored).toHaveLength(1);
    expect(stored[0].client_id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(stored[0].sender).toBe("CBE");
    expect(stored[0].body).toBe(unparseableCbeBody);
    expect(stored[0].reason).toBe("No matching pattern found");
    expect(stored[0].received_at).toBe(receivedAt.toISOString());
  });

  it("does not start expo-sms-listener foreground service by default and invokes injected stopService on stop()", async () => {
    const startSpy = jest.spyOn(ExpoSmsListener, "startSmsListenerServiceAsync");
    let stopServiceCalled = false;

    const handle = await startSmsIngestion({
      subscribeAppState: false,
      ports: {
        smsListener: {
          checkPermission: async () => ({ granted: true }),
          addListener: () => ({ remove: () => {} }),
          stopService: async () => {
            stopServiceCalled = true;
          },
        },
      },
    });

    expect(handle.granted).toBe(true);
    expect(startSpy).not.toHaveBeenCalled();

    handle.stop();
    expect(stopServiceCalled).toBe(true);
    startSpy.mockRestore();
  });

  it("classifies native READ_SMS permission and cursor failures in syncBankSmsRange and startSmsIngestion", async () => {
    registerDefaultTestAccounts();

    const deniedSync = await syncBankSmsRange({
      start: new Date(1700000000000),
      includeStart: true,
      end: new Date(1700000100000),
      includeEnd: true,
      ports: {
        inboxReader: async () => {
          const err = new Error("READ_SMS permission not granted");
          (err as Error & { code?: string }).code = "ERR_SMS_PERMISSION_DENIED";
          throw err;
        },
      },
    });
    expect(deniedSync.permissionDenied).toBe(true);
    expect(deniedSync.errors).toBe(1);
    expect(deniedSync.errorCode).toBe("PERMISSION_DENIED");
    expect(deniedSync.errorMessage).toContain("SMS permission");

    const cursorSync = await syncBankSmsRange({
      start: new Date(1700000000000),
      includeStart: true,
      end: new Date(1700000100000),
      includeEnd: true,
      ports: {
        inboxReader: async () => {
          const err = new Error("SMS content resolver returned null cursor");
          (err as Error & { code?: string }).code = "ERR_SMS_CURSOR_NULL";
          throw err;
        },
      },
    });
    expect(cursorSync.permissionDenied).toBe(false);
    expect(cursorSync.errors).toBe(1);
    expect(cursorSync.errorCode).toBe("CURSOR_NULL");
    expect(cursorSync.errorMessage).toContain("null cursor");

    const failedStart = await startSmsIngestion({
      subscribeAppState: false,
      ports: {
        smsListener: {
          checkPermission: async () => {
            throw new Error("Permission service unavailable");
          },
        },
      },
    });
    expect(failedStart.granted).toBe(false);
    expect(failedStart.errorMessage).toContain("Permission service unavailable");
  });
});
