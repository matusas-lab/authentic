import type { AppStateStatus } from "react-native";
import { mapPersistences } from "@legendapp/state/persist";
import { CASH_CONSTANTS, buildAtmReference } from "../../constants/cash_constants";
import { createAutoCategoryRule } from "../../models/auto_category_rule";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../../models/business";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
import {
  manualOwnerAssignment,
  selectedCategoryIds,
} from "../../models/transaction";
import { autoCategoryRuleProvider$ } from "../../providers/auto_category_rule_provider";
import { businessProvider$ } from "../../providers/business_provider";
import { transactionProvider$ } from "../../providers/transaction_provider";
import { upsertAutoCategoryRule } from "../../repositories/auto_category_rule_repository";
import { initializeDefaultBusinessContext } from "../../repositories/business_repository";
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
import {
  getLastSmsCatchupAt,
  getRelevantBank,
  isRelevantMessage,
  looksLikeTransactionMessage,
  onBackgroundMessage,
  processInboxMessages,
  processMessage,
  resetSmsServiceStateForTests,
  retryFailedParse,
  startSmsIngestion,
  syncBankSmsRange,
  syncMissedBankSmsSinceLastCatchup,
  syncTodayBankSms,
} from "../sms_service";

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

  function resetProviders(): void {
    mapPersistences.delete(ObservablePersistMMKVv4);
    businessProvider$.set({
      businesses: {},
      branches: {},
      activeBusinessId: null,
      activeBranchId: null,
    });
    clearTransactions();
    autoCategoryRuleProvider$.byId.set({});
    clearTransactionSourceSms();
    initializeDefaultBusinessContext();
  }

  beforeEach(() => {
    backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);
    resetSmsServiceStateForTests();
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

  it("filters out non-ledger Telebirr notices (ATM codes & airtime receipts) without persisting", async () => {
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

  it("handles onBackgroundMessage SmsBackgroundTaskData with canonical SIM lookup, notification, and dedup on catch-up", async () => {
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

    const allAfterBg = getAllTransactions(DEFAULT_PREAUTH_BUSINESS_ID);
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
    expect(getAllTransactions(DEFAULT_PREAUTH_BUSINESS_ID)).toHaveLength(1);
  });

  it("enforces 3-stage deduplication and preserves manual ownership", async () => {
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
      getTransactionByReference("v2-hfHCxzIrFFkAajkLwkVD")?.owner_assignment_source,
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

  it("creates balanced ATM Cash Wallet CREDIT counterpart for post-cutoff ATM withdrawals", async () => {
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
      ports: { now: () => atmTime },
    });

    expect(withdrawal).toBeTruthy();
    const cashLeg = getTransactionByReference(
      buildAtmReference(withdrawal!.reference!),
    );
    expect(cashLeg).toBeTruthy();
    expect(cashLeg?.bank_id).toBe(CASH_CONSTANTS.BANK_ID);
    expect(cashLeg?.type).toBe("CREDIT");
    expect(cashLeg?.amount).toBe(1000);
    expect(cashLeg?.account_number).toBe(CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER);
  });

  it("queries inbox via syncBankSmsRange and persists catch-up cursor only when error-free", async () => {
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
    let listenerCb: ((msg: { originatingAddress: string; body: string; timestamp: number }) => void) | null = null;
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
});
