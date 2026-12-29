import { mapPersistences } from "@legendapp/state/persist";
import { type SmsMessage } from "../../../modules/sms-reader";
import {
  CASH_CONSTANTS,
  buildAtmReference,
} from "../../constants/cash_constants";
import { createAccount } from "../../models/account";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../../models/business";
import type { SmsPattern } from "../../models/sms_pattern";
import { createTransaction } from "../../models/transaction";
import { autoCategoryRuleProvider$ } from "../../providers/auto_category_rule_provider";
import { businessProvider$ } from "../../providers/business_provider";
import { failedParseProvider$ } from "../../providers/failed_parse_provider";
import {
  clearAccounts,
  ensureCashAccount,
  getAccountsForBank,
  saveAccount,
} from "../../repositories/account_repository";
import { initializeDefaultBusinessContext } from "../../repositories/business_repository";
import {
  clearFailedParses,
  getAllFailedParses,
} from "../../repositories/failed_parse_repository";
import {
  ObservablePersistMMKVv4,
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
  type MmkvStorageLike,
} from "../../repositories/mmkv_persistence";
import {
  clearTransactions,
  getAllTransactions,
  getTransactionByReference,
  upsertTransaction,
} from "../../repositories/transaction_repository";
import { clearTransactionSourceSms } from "../../repositories/transaction_source_sms_repository";
import {
  executeAccountReparseSelection,
  reparseAccountTransactions,
  reparseFailedParses,
} from "../account_transaction_reparse_service";
import { getPatterns } from "../sms_config_services";
import {
  ParseStatus,
  processMessageInternal,
  resetSmsServiceStateForTests,
} from "../sms_service";

describe("account_transaction_reparse_service", () => {
  let backing: MmkvStorageLike;

  const sampleCbeCredit =
    "Dear Matusala Abrha Alemayoh You have received ETB 2,500.00 from account 1***8132 (Abubeker Demissise Shewanega) to your account 1***4623. Your current balance is ETB2,695.27. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxzIrFFkAajkLwkVD";

  const customCbeBody =
    "Dear Matusala, your account 1***4623 was credited with ETB 999.00 by Selamawit Tesfaye ref CUSTOM999. Current balance ETB 3,694.27.";

  const stillUnparseableBody =
    "Dear Matusala, your account 1***4623 was debited via an unknown alert format.";

  const updatedCustomCbePattern: SmsPattern = {
    bankId: 1,
    senderId: "CBE",
    regex:
      "account (?<account>\\S+) was credited with ETB (?<amount>[\\d.,]+) by (?<creditor>.+?) ref (?<reference>\\w+)\\. Current balance ETB (?<balance>[\\d.,]+)",
    type: "CREDIT",
    description: "Custom CBE credit pattern",
  };

  function registerCbeAccount(): void {
    saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000123454623",
        account_holder_name: "Matusala Abrha",
        balance: 0,
        is_default: true,
      }),
    );
  }

  beforeEach(() => {
    backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);
    mapPersistences.delete(ObservablePersistMMKVv4);
    resetSmsServiceStateForTests();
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
  });

  afterEach(() => {
    resetSmsServiceStateForTests();
    resetMmkvFactory();
  });

  it("reprocesses stored failed_parses with updated patterns and clears only resolved entries", async () => {
    registerCbeAccount();

    const fail1 = await processMessageInternal(customCbeBody, "CBE", {
      messageDate: new Date("2026-04-02T09:00:00.000Z"),
      recordFailure: true,
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
    const fail2 = await processMessageInternal(stillUnparseableBody, "CBE", {
      messageDate: new Date("2026-04-02T09:05:00.000Z"),
      recordFailure: true,
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });

    expect(fail1.status).toBe(ParseStatus.noPattern);
    expect(fail2.status).toBe(ParseStatus.noPattern);
    expect(getAllFailedParses()).toHaveLength(2);

    const summary = await reparseFailedParses({
      ports: {
        config: {
          getPatterns: async () => [updatedCustomCbePattern],
        },
      },
    });

    expect(summary.resolvedFailedParses).toBe(1);
    expect(summary.importedTransactions).toBe(1);
    expect(getTransactionByReference("CUSTOM999")?.amount).toBe(999);
    expect(getAccountsForBank(1)[0]?.balance).toBe(3694.27);

    const remainingFailed = getAllFailedParses();
    expect(remainingFailed).toHaveLength(1);
    expect(remainingFailed[0].body).toBe(stillUnparseableBody);
    expect(Object.keys(failedParseProvider$.byId.peek())).toHaveLength(1);
  });

  it("reparseAccountTransactions scans historical getInboxSms batches, imports missed transactions, and returns audit counts", async () => {
    registerCbeAccount();

    const inboxMessages: SmsMessage[] = [
      {
        id: "sms-101",
        originatingAddress: "CBE",
        body: sampleCbeCredit,
        timestamp: new Date("2026-04-01T10:00:00.000Z").getTime(),
        dateSent: new Date("2026-04-01T10:00:00.000Z").getTime(),
        subscriptionId: 1,
        read: true,
        type: 1,
      },
      {
        id: "sms-102",
        originatingAddress: "CBE",
        body: customCbeBody,
        timestamp: new Date("2026-04-02T09:00:00.000Z").getTime(),
        dateSent: new Date("2026-04-02T09:00:00.000Z").getTime(),
        subscriptionId: 1,
        read: true,
        type: 1,
      },
    ];

    const outcome = await reparseAccountTransactions({
      bankId: 1,
      accountNumber: "1***4623",
      transactions: getAllTransactions(),
      ports: {
        inboxReader: async () => inboxMessages,
        config: {
          getPatterns: async () => [
            ...(await getPatterns(false)),
            updatedCustomCbePattern,
          ],
        },
      },
    });

    expect(outcome.scannedMessages).toBe(2);
    expect(outcome.parsedMessages).toBe(2);
    expect(outcome.importedTransactions).toBe(2);
    expect(getAllTransactions()).toHaveLength(2);
    expect(getAccountsForBank(1)[0]?.balance).toBe(3694.27);
  });

  it("prunes unconfirmed duplicates within 2-minute (120_000 ms) anchored window while preserving distinct transactions", async () => {
    registerCbeAccount();
    const smsTime = new Date("2026-04-01T10:00:00.000Z");

    // Unconfirmed synthetic duplicate 90s after SMS (inside 120,000 ms window)
    upsertTransaction(
      createTransaction({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        bank_id: 1,
        reference: "FALLBACK_170000",
        source_fingerprint: "synth-fallback-170000",
        amount: 2500,
        type: "CREDIT",
        current_balance: 2695.27,
        account_number: "1***4623",
        captured_at: new Date(smsTime.getTime() + 90_000).toISOString(),
      }),
    );

    // Distinct legitimate transaction 5 minutes after SMS (outside 120,000 ms window)
    upsertTransaction(
      createTransaction({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        bank_id: 1,
        reference: "LEGIT_OUTSIDE_WINDOW",
        source_fingerprint: "legit-outside-window",
        amount: 2500,
        type: "CREDIT",
        current_balance: 2695.27,
        account_number: "1***4623",
        owner_account_number: "1***4623",
        captured_at: new Date(smsTime.getTime() + 300_000).toISOString(),
      }),
    );

    const inboxMessages: SmsMessage[] = [
      {
        id: "sms-201",
        originatingAddress: "CBE",
        body: sampleCbeCredit,
        timestamp: smsTime.getTime(),
        dateSent: smsTime.getTime(),
        subscriptionId: 1,
        read: true,
        type: 1,
      },
    ];

    const outcome = await reparseAccountTransactions({
      bankId: 1,
      accountNumber: "1***4623",
      ports: {
        inboxReader: async () => inboxMessages,
      },
    });

    expect(outcome.removedDuplicateTransactions).toBe(1);
    expect(getTransactionByReference("FALLBACK_170000")).toBeNull();
    expect(getTransactionByReference("v2-hfHCxzIrFFkAajkLwkVD")).toBeTruthy();
    expect(getTransactionByReference("LEGIT_OUTSIDE_WINDOW")).toBeTruthy();
  });

  it("guards ATM Cash Wallet counterparts against double creation during repeat reparse", async () => {
    registerCbeAccount();
    ensureCashAccount();

    const atmSmsBody =
      "Dear Matusala Abrha Alemayoh, You have withdrawn ETB 1,000.00 from your account 1***4623 via ATM on 2026-04-03. Your current balance is ETB 1,695.27. Ref ATMREF123";
    const atmPattern: SmsPattern = {
      bankId: 1,
      senderId: "CBE",
      regex:
        "withdrawn ETB (?<amount>[\\d.,]+) from your account (?<account>\\S+) via ATM on .+\\. Your current balance is ETB (?<balance>[\\d.,]+)\\. Ref (?<reference>\\w+)",
      type: "DEBIT",
      description: "ATM withdrawal",
    };

    const atmTime = new Date("2026-04-03T12:00:00.000Z");
    const inboxMessages: SmsMessage[] = [
      {
        id: "sms-atm-1",
        originatingAddress: "CBE",
        body: atmSmsBody,
        timestamp: atmTime.getTime(),
        dateSent: atmTime.getTime(),
        subscriptionId: 1,
        read: true,
        type: 1,
      },
    ];

    const ports = {
      now: () => new Date("2026-04-03T11:00:00.000Z"),
      inboxReader: async () => inboxMessages,
      config: {
        getPatterns: async () => [...(await getPatterns(false)), atmPattern],
      },
    };

    await reparseAccountTransactions({
      bankId: 1,
      accountNumber: "1***4623",
      ports,
    });
    await reparseAccountTransactions({
      bankId: 1,
      accountNumber: "1***4623",
      ports,
    });

    const cashRef = buildAtmReference("ATMREF123");
    const cashTxs = getAllTransactions().filter(
      (tx) => tx.bank_id === CASH_CONSTANTS.BANK_ID && tx.reference === cashRef,
    );
    expect(cashTxs).toHaveLength(1);
    expect(cashTxs[0].amount).toBe(1000);
    expect(cashTxs[0].type).toBe("CREDIT");
  });

  it("reconciles chronological running balances across transactions and updates Account balance", async () => {
    registerCbeAccount();

    upsertTransaction(
      createTransaction({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        bank_id: 1,
        reference: "TX_CHRONO_1",
        source_fingerprint: "tx-chrono-1",
        amount: 1000,
        type: "CREDIT",
        current_balance: 1000,
        account_number: "1***4623",
        owner_account_number: "1***4623",
        captured_at: "2026-04-01T08:00:00.000Z",
      }),
    );

    upsertTransaction(
      createTransaction({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        bank_id: 1,
        reference: "TX_CHRONO_2",
        source_fingerprint: "tx-chrono-2",
        amount: 500,
        type: "CREDIT",
        current_balance: null,
        account_number: "1***4623",
        owner_account_number: "1***4623",
        captured_at: "2026-04-01T09:00:00.000Z",
      }),
    );

    const inboxMessages: SmsMessage[] = [
      {
        id: "sms-301",
        originatingAddress: "CBE",
        body: sampleCbeCredit,
        timestamp: new Date("2026-04-01T10:00:00.000Z").getTime(),
        dateSent: new Date("2026-04-01T10:00:00.000Z").getTime(),
        subscriptionId: 1,
        read: true,
        type: 1,
      },
    ];

    const outcome = await reparseAccountTransactions({
      bankId: 1,
      accountNumber: "1***4623",
      ports: {
        inboxReader: async () => inboxMessages,
      },
    });

    expect(getTransactionByReference("TX_CHRONO_2")?.current_balance).toBe(
      1500,
    );
    expect(outcome.updatedTransactions).toBeGreaterThanOrEqual(1);
    expect(getAccountsForBank(1)[0]?.balance).toBe(2695.27);
  });

  it("returns permissionDenied and errorMessage cleanly when inboxReader fails instead of rejecting, and preserves all ports in executeAccountReparseSelection", async () => {
    registerCbeAccount();
    const account = getAccountsForBank(1)[0]!;

    const denied = await reparseAccountTransactions({
      bankId: 1,
      accountNumber: "1***4623",
      ports: {
        inboxReader: async () => {
          const err = new Error("READ_SMS permission not granted");
          (err as Error & { code?: string }).code = "ERR_SMS_PERMISSION_DENIED";
          throw err;
        },
      },
    });
    expect(denied.permissionDenied).toBe(true);
    expect(denied.errorMessage).toContain("SMS permission");

    const queryFailed = await reparseAccountTransactions({
      bankId: 1,
      accountNumber: "1***4623",
      ports: {
        inboxReader: async () => {
          const err = new Error("CursorWindowAllocationException");
          (err as Error & { code?: string }).code =
            "ERR_SMS_CURSOR_READ_FAILED";
          throw err;
        },
      },
    });
    expect(queryFailed.permissionDenied).toBe(false);
    expect(queryFailed.errorMessage).toContain(
      "CursorWindowAllocationException",
    );

    const customGetPatterns = jest.fn(async () => await getPatterns(false));
    const selectionResult = await executeAccountReparseSelection({
      bankId: 1,
      accounts: [account],
      values: {
        selectedAccountKeys: [account.id],
        startDatePreset: "all",
        customStartDate: "",
        refreshExistingTransactions: true,
        importMissedTransactions: true,
        applyAutoCategorization: false,
      },
      ports: {
        inboxReader: async () => [],
        config: { getPatterns: customGetPatterns },
      },
    });

    expect(selectionResult).not.toBeNull();
    expect(customGetPatterns).toHaveBeenCalled();
  });
});
