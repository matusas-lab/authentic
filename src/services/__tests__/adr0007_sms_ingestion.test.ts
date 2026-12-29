import { runHeadlessSmsBackgroundTask } from "../../bootstrap/headless_sms_task";
import { createAccount } from "../../models/account";
import { createBranch } from "../../models/branch";
import {
  createBusiness,
  DEFAULT_PREAUTH_BUSINESS_ID,
} from "../../models/business";
import { manualOwnerAssignment } from "../../models/transaction";
import { accountProvider$ } from "../../providers/account_provider";
import { businessProvider$ } from "../../providers/business_provider";
import {
  transactionList$,
  transactionProvider$,
  unassignedTransactions$,
} from "../../providers/transaction_provider";
import {
  accountsOverviewSummary$,
  bankSummaries$,
} from "../../providers/transaction_selectors";
import { clearAccounts, saveAccount } from "../../repositories/account_repository";
import {
  clearBusinessContext,
  setActiveBusinessContext,
} from "../../repositories/business_repository";
import { clearTransactions } from "../../repositories/transaction_repository";
import {
  clearTransactionSourceSms,
  isSmsFingerprintDismissed,
} from "../../repositories/transaction_source_sms_repository";
import {
  type SmsIngestionPorts,
  assignUnassignedTransaction,
  dismissUnassignedTransaction,
  getLastSmsCatchupAt,
  getSmsRecoverySince,
  handleForegroundMessage,
  onBackgroundMessage,
  processMessage,
  recordSmsRecoverySinceOnSignOut,
  startSmsIngestion,
  syncMissedBankSmsSinceLastCatchup,
  syncTodayBankSms,
} from "../sms_service";
import {
  clearBusinessContextOnSignOut,
  restoreActiveBusinessContext,
  setActiveBusinessContextFromAuth,
} from "../business_context_bridge";
import {
  configureSupabaseRemoteClient,
  resetSupabaseRemoteClient,
  type SupabaseRemoteClientLike,
} from "../../repositories/supabase_remote_plugin";

const BIZ_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BRANCH_A = "11111111-1111-4111-8111-111111111111";
const BRANCH_B = "22222222-2222-4222-8222-222222222222";

const CBE_TEST_PORTS: SmsIngestionPorts = {
  config: {
    getPatterns: async () => [
      {
        bankId: 1,
        senderId: "CBE",
        regex:
          "Account\\s+(?<account>[\\d*]+)\\s+has\\s+been\\s+credited\\s+with\\s+ETB\\s*(?<amount>[\\d,.]+).*?Current\\s+Balance\\s+is\\s+ETB\\s*(?<balance>[\\d,.]+).*?Ref:\\s*(?<reference>[A-Za-z0-9-]+)",
        type: "CREDIT",
        description: "CBE account credit",
        refRequired: true,
        hasAccount: true,
      },
      {
        bankId: 1,
        senderId: "CBE",
        regex:
          "Account\\s+has\\s+been\\s+credited\\s+with\\s+ETB\\s*(?<amount>[\\d,.]+).*?Current\\s+Balance\\s+is\\s+ETB\\s*(?<balance>[\\d,.]+).*?Ref:\\s*(?<reference>[A-Za-z0-9-]+)",
        type: "CREDIT",
        description: "CBE generic credit",
        refRequired: true,
        hasAccount: false,
      },
      {
        bankId: 1,
        senderId: "CBE",
        regex:
          "Account\\s+has\\s+been\\s+debited\\s+with\\s+ETB\\s*(?<amount>[\\d,.]+).*?Current\\s+Balance\\s+is\\s+ETB\\s*(?<balance>[\\d,.]+).*?Ref:\\s*(?<reference>[A-Za-z0-9-]+)",
        type: "DEBIT",
        description: "CBE generic debit",
        refRequired: true,
        hasAccount: false,
      },
    ],
  },
};

function setupRealBusinessContext() {
  const business = createBusiness({
    id: BIZ_ID,
    name: "Abyssinia Coffee",
    code: "ABYSSINIA",
    created_by: "owner-1",
  });
  const branchA = createBranch({
    id: BRANCH_A,
    business_id: BIZ_ID,
    name: "Main Branch",
    code: "MAIN",
    is_main: true,
    is_active: true,
  });
  const branchB = createBranch({
    id: BRANCH_B,
    business_id: BIZ_ID,
    name: "Bole Branch",
    code: "BOLE",
    is_main: false,
    is_active: true,
  });
  businessProvider$.businesses.set({ [business.id]: business });
  businessProvider$.branches.set({
    [branchA.id]: branchA,
    [branchB.id]: branchB,
  });
  setActiveBusinessContext(BIZ_ID, BRANCH_A);
}

describe("ADR 0007 SMS ingestion, two-way split, and fail-closed headless task", () => {
  beforeEach(() => {
    clearBusinessContext();
    clearAccounts();
    clearTransactions();
    clearTransactionSourceSms();
  });

  it("drops Bank SMS with an explicit non-matching account number instead of saving locally", async () => {
    setupRealBusinessContext();
    const registered = createAccount({
      business_id: BIZ_ID,
      branch_id: BRANCH_A,
      bank_id: 1,
      account_number_masked: "1****4623",
      account_match_key: "1000181714623",
      account_holder_name: "Abyssinia Coffee",
      is_default: true,
    });
    saveAccount(registered);

    const tx = await processMessage(
      "Dear Customer, your Account 1****9999 has been credited with ETB 5,000.00 on 21/11/2026. Your Current Balance is ETB 15,000.00. Ref: FT26999DROP",
      "CBE",
      {
        allowRemoteBankFetch: false,
        allowRemotePatternFetch: false,
        messageDate: new Date("2026-12-27T10:00:00.000Z"),
        sourceMessageId: "msg-drop-1",
        ports: CBE_TEST_PORTS,
      },
    );

    expect(tx).toBeNull();
    expect(Object.values(transactionProvider$.byId.peek())).toHaveLength(0);
    expect(transactionList$.get()).toHaveLength(0);
    expect(unassignedTransactions$.get()).toHaveLength(0);
  });

  it("drops CBE SMS for 1***623 when registered account is 1****624 even if account_holder_name matches the greeting", async () => {
    setupRealBusinessContext();
    saveAccount(
      createAccount({
        business_id: BIZ_ID,
        branch_id: BRANCH_A,
        bank_id: 1,
        account_number_masked: "1****624",
        account_match_key: "1000181714624",
        account_holder_name: "Matusala Abrha Alemayoh",
        is_default: true,
      }),
    );

    const tx = await processMessage(
      "Dear Matusala Abrha Alemayoh A debit transaction of ETB 500.00 has occurred on your account 1***623. Service charge of ETB 10.00 and VAT(15%) of ETB 1.50 and Disaster Recovery(5%) of 0.50 with total of ETB 512.00. Your current balance is ETB 10,081.92. Ref: FT26623BUG",
      "CBE",
      {
        allowRemoteBankFetch: false,
        allowRemotePatternFetch: false,
        messageDate: new Date("2026-12-27T10:00:00.000Z"),
        sourceMessageId: "msg-623-repro",
        ports: {
          config: {
            getPatterns: async () => [
              {
                bankId: 1,
                senderId: "CBE",
                regex:
                  "occurred\\s+on\\s+your\\s+account\\s+(?<account>[\\d*]+).*?ETB\\s*(?<amount>[\\d,.]+).*?current\\s+balance\\s+is\\s+ETB\\s*(?<balance>[\\d,.]+).*?Ref:\\s*(?<reference>[A-Za-z0-9-]+)",
                type: "DEBIT",
                description: "CBE 623 repro",
                refRequired: true,
                hasAccount: true,
              },
            ],
          },
        },
      },
    );

    expect(tx).toBeNull();
    expect(Object.values(transactionProvider$.byId.peek())).toHaveLength(0);
  });

  it("holds Bank SMS without an account number locally as Unassigned (account_id: null) and supports assign + dismiss with fingerprint retention", async () => {
    setupRealBusinessContext();
    const registered = createAccount({
      business_id: BIZ_ID,
      branch_id: BRANCH_A,
      bank_id: 1,
      account_number_masked: "1****4623",
      account_match_key: "1000181714623",
      account_holder_name: "Abyssinia Coffee",
      is_default: true,
    });
    saveAccount(registered);

    // 1. Generic SMS without account number -> held as Unassigned
    const body1 =
      "Dear Customer, your Account has been credited with ETB 1,200.00 on 21/11/2026. Your Current Balance is ETB 4,700.00. Ref: FT26100UNASSIGNED";
    const tx1 = await processMessage(body1, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      messageDate: new Date("2026-12-27T10:05:00.000Z"),
      sourceMessageId: "msg-unassigned-1",
      ports: CBE_TEST_PORTS,
    });

    expect(tx1).not.toBeNull();
    expect(tx1?.account_id).toBeNull();
    expect(transactionList$.get()).toHaveLength(0);
    expect(unassignedTransactions$.get()).toHaveLength(1);

    // 2. Owner confirms assignment: rejects account from a different bank_id
    const otherBankAccount = createAccount({
      business_id: BIZ_ID,
      branch_id: BRANCH_A,
      bank_id: 6,
      account_number_masked: "0911223344",
      account_match_key: "0911223344",
      account_holder_name: "Abyssinia Telebirr",
    });
    saveAccount(otherBankAccount);
    expect(
      assignUnassignedTransaction({
        transactionId: tx1!.id,
        accountId: otherBankAccount.id,
      }),
    ).toBeNull();
    expect(unassignedTransactions$.get()).toHaveLength(1);

    // Owner confirms assignment to registered account of same bank -> moves to transactionList$ with manual source
    const assigned = assignUnassignedTransaction({
      transactionId: tx1!.id,
      accountId: registered.id,
    });
    expect(assigned?.account_id).toBe(registered.id);
    expect(assigned?.owner_assignment_source).toBe(manualOwnerAssignment);
    expect(unassignedTransactions$.get()).toHaveLength(0);
    expect(transactionList$.get()).toHaveLength(1);

    // 3. Second unassigned SMS -> Owner dismisses -> fingerprint retained so catchup never re-prompts
    const body2 =
      "Dear Customer, your Account has been debited with ETB 350.00 on 21/11/2026. Your Current Balance is ETB 4,350.00. Ref: FT26100DISMISS";
    const tx2 = await processMessage(body2, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      messageDate: new Date("2026-12-27T10:10:00.000Z"),
      sourceMessageId: "msg-unassigned-2",
      ports: CBE_TEST_PORTS,
    });
    expect(tx2).not.toBeNull();
    const fp2 = tx2!.source_fingerprint;
    expect(unassignedTransactions$.get()).toHaveLength(1);

    dismissUnassignedTransaction(tx2!.id);
    expect(unassignedTransactions$.get()).toHaveLength(0);
    expect(isSmsFingerprintDismissed(fp2)).toBe(true);

    // Re-processing the dismissed SMS (e.g. inbox catch-up) is skipped
    const replay = await processMessage(body2, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      messageDate: new Date("2026-12-27T10:10:00.000Z"),
      sourceMessageId: "msg-unassigned-2",
      ports: CBE_TEST_PORTS,
    });
    expect(replay).toBeNull();
    expect(unassignedTransactions$.get()).toHaveLength(0);
  });

  it("updates account balance, bank summary totalBalance, and grand total when assigning an unassigned transaction with current_balance", async () => {
    setupRealBusinessContext();
    const acc1 = createAccount({
      business_id: BIZ_ID,
      branch_id: BRANCH_A,
      bank_id: 1,
      account_match_key: "1000111111111",
      account_number_masked: "1***1111",
      account_holder_name: "Account One",
      balance: 1000,
      balance_updated_at: "2026-12-27T09:00:00.000Z",
    });
    const acc2 = createAccount({
      business_id: BIZ_ID,
      branch_id: BRANCH_A,
      bank_id: 1,
      account_match_key: "1000222222222",
      account_number_masked: "1***2222",
      account_holder_name: "Account Two",
      balance: 500,
      balance_updated_at: "2026-12-27T09:00:00.000Z",
    });
    saveAccount(acc1);
    saveAccount(acc2);

    expect(accountsOverviewSummary$.get().totalBalance).toBe(1500);

    const body =
      "Dear Customer, your Account has been credited with ETB 2,000.00 on 21/11/2026. Your Current Balance is ETB 2,500.00. Ref: FT26ASSIGNBAL1";
    const unassigned = await processMessage(body, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      messageDate: new Date("2026-12-27T10:00:00.000Z"),
      sourceMessageId: "msg-assign-bal-1",
      ports: CBE_TEST_PORTS,
    });
    expect(unassigned).not.toBeNull();
    expect(unassigned!.account_id).toBeNull();

    const assigned = assignUnassignedTransaction({
      transactionId: unassigned!.id,
      accountId: acc2.id,
    });
    expect(assigned?.account_id).toBe(acc2.id);

    expect(accountProvider$.byId[acc2.id].get()?.balance).toBe(2500);
    const cbeSummary = bankSummaries$.get().find((b) => b.bankId === 1);
    expect(cbeSummary?.totalBalance).toBe(3500);
    expect(accountsOverviewSummary$.get().totalBalance).toBe(3500);
  });

  it("matches across all active Business accounts and attributes Account.branch_id even when activeBranchId is another branch", async () => {
    setupRealBusinessContext();
    const branchBAccount = createAccount({
      business_id: BIZ_ID,
      branch_id: BRANCH_B,
      bank_id: 1,
      account_number_masked: "1****8888",
      account_match_key: "1000181718888",
      account_holder_name: "Bole Branch Account",
      is_active: true,
    });
    saveAccount(branchBAccount);

    const tx = await processMessage(
      "Dear Customer, your Account 1****8888 has been credited with ETB 2,400.00 on 21/11/2026. Your Current Balance is ETB 8,400.00. Ref: FT26888BOLE",
      "CBE",
      {
        allowRemoteBankFetch: false,
        allowRemotePatternFetch: false,
        messageDate: new Date("2026-12-27T11:00:00.000Z"),
        sourceMessageId: "msg-bole-1",
        ports: CBE_TEST_PORTS,
      },
    );

    expect(tx).not.toBeNull();
    expect(tx?.account_id).toBe(branchBAccount.id);
    expect(tx?.branch_id).toBe(BRANCH_B);
  });

  it("fails closed in onBackgroundMessage and runHeadlessSmsBackgroundTask when no real Business is active", async () => {
    // 1. activeBusinessId is null
    const nullResult = await onBackgroundMessage({
      originatingAddress: "CBE",
      body: "Dear Customer, your Account 1****4623 has been credited with ETB 900.00. Ref: FT26HEADLESS1",
      timestamp: Date.now(),
    });
    expect(nullResult).toBeNull();
    expect(businessProvider$.activeBusinessId.peek()).toBeNull();

    // 2. activeBusinessId is DEFAULT_PREAUTH_BUSINESS_ID
    setActiveBusinessContext(DEFAULT_PREAUTH_BUSINESS_ID, null);
    const preauthResult = await onBackgroundMessage({
      originatingAddress: "CBE",
      body: "Dear Customer, your Account 1****4623 has been credited with ETB 900.00. Ref: FT26HEADLESS2",
      timestamp: Date.now(),
    });
    expect(preauthResult).toBeNull();

    // 3. runHeadlessSmsBackgroundTask does not seed pre-auth business when unauthenticated
    clearBusinessContext();
    const ok = await runHeadlessSmsBackgroundTask(
      {
        originatingAddress: "CBE",
        body: "Dear Customer, your Account 1****4623 has been credited with ETB 900.00. Ref: FT26HEADLESS3",
        timestamp: Date.now(),
      },
      {
        initStorage: () => {},
        flushSync: async () => {},
      },
    );
    expect(ok).toBe(false);
    expect(businessProvider$.activeBusinessId.peek()).toBeNull();
    expect(Object.values(transactionProvider$.byId.peek())).toHaveLength(0);
  });

  it("re-ingests offline-parsed inbox SMS after sign-out and re-sign-in without manual reparse", async () => {
    setupRealBusinessContext();
    const account = createAccount({
      business_id: BIZ_ID,
      branch_id: BRANCH_A,
      bank_id: 1,
      account_number_masked: "1****4623",
      account_match_key: "1000181714623",
      account_holder_name: "Abyssinia Coffee",
      is_default: true,
    });
    saveAccount(account);

    const smsAt = new Date("2026-12-27T10:00:00.000Z");
    const offlineSyncAt = new Date("2026-12-27T10:05:00.000Z");
    const reloginSyncAt = new Date("2026-12-27T10:10:00.000Z");
    const inboxMessage = {
      id: "inbox-offline-1",
      originatingAddress: "CBE",
      body: "Dear Customer, your Account 1****4623 has been credited with ETB 3,200.00 on 21/11/2026. Your Current Balance is ETB 13,200.00. Ref: FT26OFFLINE1",
      timestamp: smsAt.getTime(),
      subscriptionId: 1,
    };

    const dateFilteredReader = async () => {
      // Simulate real Android inbox query respecting lastSmsCatchupAt cursor
      const cursor: Date | null = await getLastSmsCatchupAt();
      return [inboxMessage].filter((msg) =>
        cursor ? msg.timestamp >= cursor.getTime() : true,
      );
    };

    // 1. Offline parse advances lastSmsCatchupAt
    await syncTodayBankSms({
      checkSmsPermission: async () => true,
      ports: {
        ...CBE_TEST_PORTS,
        platformOS: "android",
        now: () => offlineSyncAt,
        inboxReader: dateFilteredReader,
      },
    });
    expect(transactionList$.get()).toHaveLength(1);

    // 2. User signs out (wiping local MMKV stores before offline tx reached Supabase)
    await clearBusinessContextOnSignOut({
      signOutFn: async () => ({ ok: true, errorMessage: null }),
    });
    expect(transactionList$.get()).toHaveLength(0);

    // 3. User signs back in online and startSmsIngestion runs
    setupRealBusinessContext();
    saveAccount(account);
    const handle = await startSmsIngestion({
      requestPermission: false,
      subscribeAppState: false,
      ports: {
        ...CBE_TEST_PORTS,
        platformOS: "android",
        now: () => reloginSyncAt,
        smsListener: {
          checkPermission: async () => ({ granted: true }),
          requestPermission: async () => ({ granted: true }),
          addListener: () => ({ remove: () => {} }),
        },
        inboxReader: dateFilteredReader,
      },
    });
    handle.stop();

    expect(transactionList$.get()).toHaveLength(1);
    expect(transactionList$.get()[0]?.reference).toBe("FT26OFFLINE1");
  });

  it("re-ingests and automatically uploads to Supabase when signing in across midnight or online", async () => {
    const remoteRows = new Map<string, Record<string, unknown>>();
    const mockClient = {
      from(table: string) {
        return {
          select: () => {
            const q = {
              eq: () => q,
              then: <T>(
                cb?: ((v: { data: unknown[]; error: null }) => T) | null,
              ) =>
                Promise.resolve({
                  data:
                    table === "transactions"
                      ? Array.from(remoteRows.values())
                      : [],
                  error: null,
                }).then(cb),
            };
            return q;
          },
          upsert: async (rows: Record<string, unknown>[]) => {
            if (table === "transactions") {
              for (const r of rows) {
                remoteRows.set(String(r.id), r);
              }
            }
            return { data: rows, error: null };
          },
          delete: () => ({
            eq: () => ({
              in: async () => ({ data: [], error: null }),
            }),
          }),
        };
      },
    } as unknown as SupabaseRemoteClientLike;

    setupRealBusinessContext();
    const account = createAccount({
      business_id: BIZ_ID,
      branch_id: BRANCH_A,
      bank_id: 1,
      account_number_masked: "1****4623",
      account_match_key: "1000181714623",
      account_holder_name: "Abyssinia Coffee",
      is_default: true,
    });
    saveAccount(account);

    // SMS received at 23:00+03:00 yesterday (20:00Z) while offline
    const smsAt = new Date("2026-12-27T20:00:00.000Z");
    const reloginAt = new Date("2026-12-28T03:00:00.000Z");
    const inboxMessage = {
      id: "inbox-midnight-1",
      originatingAddress: "CBE",
      body: "Dear Customer, your Account 1****4623 has been credited with ETB 4,500.00 on 21/11/2026. Your Current Balance is ETB 14,500.00. Ref: FT26MIDNIGHT",
      timestamp: smsAt.getTime(),
      subscriptionId: 1,
    };

    const dateFilteredReader = async () => [inboxMessage];

    // Sign out
    await clearBusinessContextOnSignOut({
      signOutFn: async () => ({ ok: true, errorMessage: null }),
    });

    // Sign back in online after midnight
    configureSupabaseRemoteClient(mockClient);
    try {
      setupRealBusinessContext();
      saveAccount(account);
      await setActiveBusinessContextFromAuth(BIZ_ID, BRANCH_A, {
        flushSync: async () => {},
      });

      const handle = await startSmsIngestion({
        requestPermission: false,
        subscribeAppState: false,
        ports: {
          ...CBE_TEST_PORTS,
          platformOS: "android",
          now: () => reloginAt,
          smsListener: {
            checkPermission: async () => ({ granted: true }),
            requestPermission: async () => ({ granted: true }),
            addListener: () => ({ remove: () => {} }),
          },
          inboxReader: async (opts) => {
            // Respect the filter bounds passed by syncBankSmsRange
            const rawFilter = JSON.stringify(opts.filter ?? {});
            const minDateMatch = /"(\d{10,13})"/.exec(rawFilter);
            const minTs = minDateMatch ? Number(minDateMatch[1]) : 0;
            return (await dateFilteredReader()).filter(
              (m) => m.timestamp >= minTs,
            );
          },
        },
      });
      handle.stop();
      await new Promise((r) => setTimeout(r, 30));

      expect(transactionList$.get()).toHaveLength(1);
      expect(remoteRows.size).toBe(1);
    } finally {
      resetSupabaseRemoteClient();
    }
  });

  it("recovers SMS received more than 24h after sign-out and clears recovery cursor", async () => {
    const remoteRows = new Map<string, Record<string, unknown>>();
    const mockClient = {
      from(table: string) {
        return {
          select: () => {
            const q = {
              eq: () => q,
              then: <T>(
                cb?: ((v: { data: unknown[]; error: null }) => T) | null,
              ) =>
                Promise.resolve({
                  data:
                    table === "transactions"
                      ? Array.from(remoteRows.values())
                      : [],
                  error: null,
                }).then(cb),
            };
            return q;
          },
          upsert: async (rows: Record<string, unknown>[]) => {
            if (table === "transactions") {
              for (const r of rows) {
                remoteRows.set(String(r.id), r);
              }
            }
            return { data: rows, error: null };
          },
          delete: () => ({
            eq: () => ({
              in: async () => ({ data: [], error: null }),
            }),
          }),
        };
      },
    } as unknown as SupabaseRemoteClientLike;

    const signOutAt = new Date("2026-12-25T12:00:00.000Z");
    const smsWhileSignedOutAt = new Date("2026-12-25T18:00:00.000Z");
    const reloginAt = new Date("2026-12-28T03:00:00.000Z");

    const account = createAccount({
      business_id: BIZ_ID,
      branch_id: BRANCH_A,
      bank_id: 1,
      account_number_masked: "1****4623",
      account_match_key: "1000181714623",
      account_holder_name: "Abyssinia Coffee",
      is_default: true,
    });

    const inboxMessage = {
      id: "inbox-multiday-1",
      originatingAddress: "CBE",
      body: "Dear Customer, your Account 1****4623 has been credited with ETB 6,100.00 on 25/12/2026. Your Current Balance is ETB 20,600.00. Ref: FT26MULTIDAY",
      timestamp: smsWhileSignedOutAt.getTime(),
      subscriptionId: 1,
    };

    recordSmsRecoverySinceOnSignOut(BIZ_ID, signOutAt);
    expect(getSmsRecoverySince(BIZ_ID)?.getTime()).toBe(signOutAt.getTime());

    configureSupabaseRemoteClient(mockClient);
    try {
      setupRealBusinessContext();
      saveAccount(account);
      await setActiveBusinessContextFromAuth(BIZ_ID, BRANCH_A, {
        flushSync: async () => {},
      });

      const handle = await startSmsIngestion({
        requestPermission: false,
        subscribeAppState: false,
        ports: {
          ...CBE_TEST_PORTS,
          platformOS: "android",
          now: () => reloginAt,
          smsListener: {
            checkPermission: async () => ({ granted: true }),
            requestPermission: async () => ({ granted: true }),
            addListener: () => ({ remove: () => {} }),
          },
          inboxReader: async (opts) => {
            const rawFilter = JSON.stringify(opts.filter ?? {});
            const minDateMatch = /"(\d{10,13})"/.exec(rawFilter);
            const minTs = minDateMatch ? Number(minDateMatch[1]) : 0;
            return [inboxMessage].filter((m) => m.timestamp >= minTs);
          },
        },
      });
      handle.stop();
      await new Promise((r) => setTimeout(r, 30));

      expect(transactionList$.get()).toHaveLength(1);
      expect(transactionList$.get()[0]?.reference).toBe("FT26MULTIDAY");
      expect(remoteRows.size).toBe(1);
      expect(getSmsRecoverySince(BIZ_ID)).toBeNull();
    } finally {
      resetSupabaseRemoteClient();
    }
  });

  it("does not lose sign-out SMS recovery when HomeDashboard catch-up runs before accounts finish hydrating", async () => {
    const signOutAt = new Date("2026-12-27T10:00:00.000Z");
    const smsAt = new Date("2026-12-27T10:05:00.000Z");
    const reloginAt = new Date("2026-12-28T03:00:00.000Z");

    const biz = createBusiness({
      id: BIZ_ID,
      name: "Abyssinia Coffee",
    });
    const branch = createBranch({
      id: BRANCH_A,
      business_id: BIZ_ID,
      name: "Main Branch",
      is_main: true,
    });
    const account = createAccount({
      business_id: BIZ_ID,
      branch_id: BRANCH_A,
      bank_id: 1,
      account_number_masked: "1****4623",
      account_match_key: "1000181714623",
      account_holder_name: "Abyssinia Coffee",
      is_default: true,
    });
    const inboxMessage = {
      id: "inbox-race-1",
      originatingAddress: "CBE",
      body: "Dear Customer, your Account 1****4623 has been credited with ETB 7,200.00 on 27/12/2026. Your Current Balance is ETB 27,800.00. Ref: FT26RACE1",
      timestamp: smsAt.getTime(),
      subscriptionId: 1,
    };

    recordSmsRecoverySinceOnSignOut(BIZ_ID, signOutAt);

    let resolveFetchAccounts!: (res: { data: typeof account[]; error: null }) => void;
    const fetchAccountsPromise = new Promise<{
      data: typeof account[];
      error: null;
    }>((resolve) => {
      resolveFetchAccounts = resolve;
    });

    const restorePromise = restoreActiveBusinessContext({
      flushSync: async () => {},
      client: {
        getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }),
        fetchBusinesses: async () => ({ data: [biz], error: null }),
        fetchBranches: async () => ({ data: [branch], error: null }),
        fetchBranchMemberships: async () => ({ data: [], error: null }),
        fetchAccounts: () => fetchAccountsPromise,
      },
    });

    // Wait until activateBusinessContext has set activeBusinessId, while fetchAccounts is still pending
    await new Promise((r) => setTimeout(r, 20));
    expect(businessProvider$.activeBusinessId.peek()).toBe(BIZ_ID);

    const inboxReader: NonNullable<SmsIngestionPorts["inboxReader"]> = async (
      opts,
    ) => {
      const rawFilter = JSON.stringify(opts.filter ?? {});
      const minDateMatch = /"(\d{10,13})"/.exec(rawFilter);
      const minTs = minDateMatch ? Number(minDateMatch[1]) : 0;
      return [inboxMessage].filter((m) => m.timestamp >= minTs);
    };

    // Simulate HomeDashboard mounting as soon as activeBusinessId is set, before accounts hydrate
    await syncMissedBankSmsSinceLastCatchup({
      checkSmsPermission: async () => true,
      ports: {
        ...CBE_TEST_PORTS,
        platformOS: "android",
        now: () => reloginAt,
        inboxReader,
      },
    });

    // Now accounts finish hydrating and restoreActiveBusinessContext completes
    resolveFetchAccounts({ data: [account], error: null });
    await restorePromise;

    // Now _layout.tsx starts SMS ingestion once bridgeStatus leaves "restoring"
    const handle = await startSmsIngestion({
      requestPermission: false,
      subscribeAppState: false,
      ports: {
        ...CBE_TEST_PORTS,
        platformOS: "android",
        now: () => reloginAt,
        smsListener: {
          checkPermission: async () => ({ granted: true }),
          requestPermission: async () => ({ granted: true }),
          addListener: () => ({ remove: () => {} }),
        },
        inboxReader,
      },
    });
    handle.stop();

    expect(transactionList$.get()).toHaveLength(1);
    expect(transactionList$.get()[0]?.reference).toBe("FT26RACE1");
  });

  it("skips sign-in catch-up when only Cash Wallet exists and handles foreground SMS", async () => {
    const biz = createBusiness({
      id: BIZ_ID,
      name: "Cash Only Biz",
      created_by: "owner-1",
    });
    const branch = createBranch({
      business_id: BIZ_ID,
      name: "Main Branch",
      is_main: true,
    });
    businessProvider$.businesses[BIZ_ID].set(biz);
    businessProvider$.branches[branch.id].set(branch);
    setActiveBusinessContext(BIZ_ID, branch.id);

    // Seed Cash Wallet (bank_id = 100) only — zero registered bank accounts
    saveAccount(
      createAccount({
        business_id: BIZ_ID,
        branch_id: branch.id,
        bank_id: 100,
        account_number_masked: "CASH",
        account_match_key: "CASH",
        account_holder_name: "Cash Wallet",
      }),
    );

    const inboxReader = jest.fn(async () => []);
    const catchupRes = await syncMissedBankSmsSinceLastCatchup({
      checkSmsPermission: async () => true,
      ports: {
        ...CBE_TEST_PORTS,
        platformOS: "android",
        inboxReader,
      },
    });
    expect(inboxReader).not.toHaveBeenCalled();
    expect(catchupRes.processed).toBe(0);

    // Unregistered bank foreground SMS returns null and does not fire onTransactionSaved
    const onTransactionSaved = jest.fn();
    const unregTx = await handleForegroundMessage(
      {
        originatingAddress: "CBE",
        body: "Dear Customer, your Account 1***4623 has been credited with ETB 1,000.00. Your Current Balance is ETB 1,000.00. Ref: FT26FG0",
        timestamp: Date.now(),
      },
      {
        onTransactionSaved,
        ports: CBE_TEST_PORTS,
      },
    );
    expect(unregTx).toBeNull();
    expect(onTransactionSaved).not.toHaveBeenCalled();

    // Register CBE account -> foreground SMS returns Transaction and fires onTransactionSaved(tx)
    const cbeAccount = createAccount({
      business_id: BIZ_ID,
      branch_id: branch.id,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000181714623",
      account_holder_name: "Matusala",
    });
    saveAccount(cbeAccount);

    const savedTx = await handleForegroundMessage(
      {
        originatingAddress: "CBE",
        body: "Dear Customer, your Account 1***4623 has been credited with ETB 1,000.00. Your Current Balance is ETB 1,000.00. Ref: FT26FG1",
        timestamp: Date.now(),
      },
      {
        onTransactionSaved,
        ports: CBE_TEST_PORTS,
      },
    );
    expect(savedTx).not.toBeNull();
    expect(savedTx?.reference).toBe("FT26FG1");
    expect(onTransactionSaved).toHaveBeenCalledWith(
      expect.objectContaining({ reference: "FT26FG1" }),
    );
  });
});
