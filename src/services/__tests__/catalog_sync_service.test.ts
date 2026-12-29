import { mapPersistences } from "@legendapp/state/persist";
import { createAccount } from "../../models/account";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../../models/business";
import { ensureCashAccount, saveAccount } from "../../repositories/account_repository";
import { initializeDefaultBusinessContext } from "../../repositories/business_repository";
import { clearFailedParses } from "../../repositories/failed_parse_repository";
import { clearTransactions, getAllTransactions } from "../../repositories/transaction_repository";
import { reparseAccountTransactions } from "../account_transaction_reparse_service";
import { processMessage } from "../sms_service";
import {
  ObservablePersistMMKVv4,
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
} from "../../repositories/mmkv_persistence";
import {
  configureSupabaseRemoteClient,
  resetSupabaseRemoteClient,
  type SupabaseQueryResultLike,
  type SupabaseRemoteClientLike,
  type SupabaseSelectQueryLike,
} from "../../repositories/supabase_remote_plugin";
import { getBankShortLabel } from "../../utils/formatters";
import { catalogSyncStatus$ } from "../../providers/catalog_sync_provider";
import { getBanks, getCachedBanksRaw } from "../bank_config_service";
import {
  getCatalogSyncCursors,
  resetCatalogSyncStateForTests,
  syncCatalogs,
} from "../catalog_sync_service";
import {
  listDiagnostics,
  resetDiagnosticsForTests,
} from "../../utils/device_diagnostics";
import { getPatterns } from "../sms_config_services";

interface RecordedQuery {
  table: string;
  gtFilters: { column: string; value: unknown }[];
  orders: { column: string; ascending?: boolean }[];
}

function createCatalogTestClient(
  initialData: {
    banks?: Record<string, unknown>[];
    sms_patterns?: Record<string, unknown>[];
  } = {},
) {
  let banksRows = [...(initialData.banks ?? [])];
  let patternRows = [...(initialData.sms_patterns ?? [])];
  const queries: RecordedQuery[] = [];
  let delayMs = 0;

  const client: SupabaseRemoteClientLike = {
    from(table: string) {
      return {
        select() {
          const record: RecordedQuery = {
            table,
            gtFilters: [],
            orders: [],
          };
          queries.push(record);

          const query: SupabaseSelectQueryLike = {
            eq() {
              return query;
            },
            gt(column: string, value: unknown) {
              record.gtFilters.push({ column, value });
              return query;
            },
            order(column: string, options?: { ascending?: boolean }) {
              record.orders.push({ column, ascending: options?.ascending });
              return query;
            },
            then<TResult1 = SupabaseQueryResultLike<unknown[]>, TResult2 = never>(
              onfulfilled?:
                | ((
                    value: SupabaseQueryResultLike<unknown[]>,
                  ) => TResult1 | PromiseLike<TResult1>)
                | null,
              onrejected?:
                | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
                | null,
            ) {
              const run = async (): Promise<SupabaseQueryResultLike<unknown[]>> => {
                if (delayMs > 0) {
                  await new Promise((r) => setTimeout(r, delayMs));
                }
                const source = table === "banks" ? banksRows : patternRows;
                let filtered = [...source];
                for (const f of record.gtFilters) {
                  filtered = filtered.filter((row) => {
                    const val = row[f.column];
                    return typeof val === "string" && typeof f.value === "string"
                      ? val > f.value
                      : false;
                  });
                }
                return { data: filtered, error: null };
              };
              return run().then(onfulfilled, onrejected);
            },
          };
          return query;
        },
        upsert() {
          return Promise.resolve({ data: null, error: null });
        },
        delete() {
          const delQuery = {
            eq: () => delQuery,
            in: () => delQuery,
            then: <TResult1 = SupabaseQueryResultLike<unknown[]>>(
              onfulfilled?:
                | ((
                    value: SupabaseQueryResultLike<unknown[]>,
                  ) => TResult1 | PromiseLike<TResult1>)
                | null,
            ) => Promise.resolve({ data: null, error: null }).then(onfulfilled),
          };
          return delQuery;
        },
      };
    },
  };

  return {
    client,
    queries,
    setBanksRows(rows: Record<string, unknown>[]) {
      banksRows = [...rows];
    },
    setPatternRows(rows: Record<string, unknown>[]) {
      patternRows = [...rows];
    },
    setDelayMs(ms: number) {
      delayMs = ms;
    },
  };
}

describe("catalog_sync_service", () => {
  beforeEach(() => {
    mapPersistences.delete(ObservablePersistMMKVv4);
    configureMmkvFactory(() => createInMemoryMmkvStorage());
    resetCatalogSyncStateForTests();
  });

  afterEach(() => {
    resetCatalogSyncStateForTests();
    resetSupabaseRemoteClient();
    mapPersistences.delete(ObservablePersistMMKVv4);
    resetMmkvFactory();
    resetDiagnosticsForTests();
  });

  it("fetches banks and sms_patterns incrementally via updated_at > last_synced_at and deduplicates concurrent syncs", async () => {
    const remote = createCatalogTestClient({
      banks: [
        {
          id: 1,
          code: "CBE",
          name: "Commercial Bank Of Ethiopia",
          short_name: "CBE",
          sender_ids: '["CBE"]',
          logo_url: "assets/images/cbe.png",
          mask_pattern: 3,
          uniform_masking: true,
          sim_based: false,
          colors: '["#1b0b2e","#3a0f5c"]',
          is_active: true,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-04-01T10:00:00.000Z",
        },
      ],
      sms_patterns: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          bank_id: 1,
          sender_id: "CBE",
          regex: "Credited with ETB (?<amount>[\\d,.]+)",
          type: "CREDIT",
          description: "CBE Credit Remote v1",
          ref_required: false,
          has_account: false,
          has_fees: false,
          mapping: { amount: 1 },
          is_active: true,
          version: 1,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-04-01T10:05:00.000Z",
        },
      ],
    });

    configureSupabaseRemoteClient(remote.client);
    remote.setDelayMs(20);

    // Concurrent calls should deduplicate into a single query per table
    const [r1, r2] = await Promise.all([syncCatalogs(), syncCatalogs()]);
    expect(r1.banksUpdated).toBe(1);
    expect(r2).toEqual(r1);
    expect(remote.queries.filter((q) => q.table === "banks")).toHaveLength(1);
    expect(
      remote.queries.filter((q) => q.table === "sms_patterns"),
    ).toHaveLength(1);
    expect(remote.queries[0]?.gtFilters).toEqual([]);

    expect(getCatalogSyncCursors()).toEqual({
      banksLastSyncedAt: "2026-04-01T10:00:00.000Z",
      patternsLastSyncedAt: "2026-04-01T10:05:00.000Z",
    });

    // Add a newer pattern & bank update; second sync must pass updated_at > last_synced_at
    remote.setDelayMs(0);
    remote.setBanksRows([
      {
        id: 1,
        code: "CBE",
        name: "Commercial Bank Of Ethiopia",
        short_name: "CBE",
        sender_ids: '["CBE"]',
        logo_url: "assets/images/cbe.png",
        mask_pattern: 3,
        uniform_masking: true,
        sim_based: false,
        colors: '["#1b0b2e","#3a0f5c"]',
        is_active: true,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-04-01T10:00:00.000Z",
      },
      {
        id: 99,
        code: "NEWBANK",
        name: "New Synced Bank",
        short_name: "NEW",
        sender_ids: '["NEWBANK"]',
        logo_url: null,
        mask_pattern: 0,
        uniform_masking: false,
        sim_based: false,
        colors: '["#112233"]',
        is_active: true,
        created_at: "2026-04-02T08:00:00.000Z",
        updated_at: "2026-04-02T08:00:00.000Z",
      },
    ]);
    remote.setPatternRows([
      {
        id: "22222222-2222-4222-8222-222222222222",
        bank_id: 99,
        sender_id: "NEWBANK",
        regex: "Paid ETB (?<amount>[\\d,.]+)",
        type: "DEBIT",
        description: "NewBank Debit",
        ref_required: false,
        has_account: false,
        has_fees: false,
        mapping: { amount: 1 },
        is_active: true,
        version: 1,
        created_at: "2026-04-02T08:01:00.000Z",
        updated_at: "2026-04-02T08:01:00.000Z",
      },
    ]);

    const r3 = await syncCatalogs();
    expect(r3.banksUpdated).toBe(1);
    expect(r3.patternsUpdated).toBe(1);

    const secondBanksQuery = remote.queries
      .filter((q) => q.table === "banks")
      .at(1);
    const secondPatternsQuery = remote.queries
      .filter((q) => q.table === "sms_patterns")
      .at(1);

    expect(secondBanksQuery?.gtFilters).toEqual([
      { column: "updated_at", value: "2026-04-01T10:00:00.000Z" },
    ]);
    expect(secondPatternsQuery?.gtFilters).toEqual([
      { column: "updated_at", value: "2026-04-01T10:05:00.000Z" },
    ]);

    const banks = await getBanks({ allowRemoteFetch: false });
    expect(banks.some((b) => b.id === 99 && b.short_name === "NEW")).toBe(true);
    expect(banks.some((b) => b.id === 1)).toBe(true);

    const patterns = await getPatterns(false);
    expect(
      patterns.some((p) => p.description === "CBE Credit Remote v1"),
    ).toBe(true);
    expect(patterns.some((p) => p.description === "NewBank Debit")).toBe(true);
  });

  it("skips and logs malformed rows (Zod + new RegExp) without crashing or wiping valid MMKV cache", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    const remote = createCatalogTestClient({
      banks: [
        {
          id: 1,
          code: "CBE",
          name: "Commercial Bank Of Ethiopia",
          short_name: "CBE",
          sender_ids: '["CBE"]',
          logo_url: "assets/images/cbe.png",
          mask_pattern: 3,
          uniform_masking: true,
          sim_based: false,
          colors: '["#1b0b2e"]',
          is_active: true,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-04-01T10:00:00.000Z",
        },
      ],
      sms_patterns: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          bank_id: 1,
          sender_id: "CBE",
          regex: "Valid (?<amount>[\\d,.]+)",
          type: "CREDIT",
          description: "Valid Baseline Pattern",
          is_active: true,
          version: 1,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-04-01T10:00:00.000Z",
        },
      ],
    });
    configureSupabaseRemoteClient(remote.client);
    await syncCatalogs();

    // Now return one malformed bank (id=999), one malformed update to id=1, one valid bank (id=3),
    // one invalid regex pattern, and one invalid type pattern
    remote.setBanksRows([
      {
        id: 999,
        code: "",
        name: "",
        short_name: "",
        sender_ids: "[]",
        is_active: "not-a-boolean",
        updated_at: "2026-04-02T10:00:00.000Z",
      },
      {
        id: 1,
        code: "",
        name: "",
        short_name: "",
        sender_ids: "[]",
        is_active: true,
        updated_at: "2026-04-02T10:05:00.000Z",
      },
      {
        name: "Missing ID and Code",
        short_name: "BAD",
        sender_ids: '["BAD"]',
        is_active: true,
        updated_at: "2026-04-02T10:10:00.000Z",
      },
      {
        id: 3,
        code: "BOA",
        name: "Bank Of Abyssinia",
        short_name: "BOA",
        sender_ids: '["BOA"]',
        logo_url: "assets/images/boa.png",
        mask_pattern: 0,
        uniform_masking: false,
        sim_based: false,
        colors: '["#f59e0b"]',
        is_active: true,
        created_at: "2026-04-02T09:00:00.000Z",
        updated_at: "2026-04-02T09:00:00.000Z",
      },
    ]);
    remote.setPatternRows([
      {
        id: "bad-regex-id",
        bank_id: 1,
        sender_id: "CBE",
        regex: "[unclosed-group",
        type: "CREDIT",
        description: "Broken Regex",
        is_active: true,
        updated_at: "2026-04-02T11:00:00.000Z",
      },
      {
        id: "bad-type-id",
        bank_id: 1,
        sender_id: "CBE",
        regex: "Paid (?<amount>[\\d]+)",
        type: "TRANSFER",
        description: "Invalid Type",
        is_active: true,
        updated_at: "2026-04-02T11:05:00.000Z",
      },
    ]);

    const res = await syncCatalogs();
    expect(res.banksUpdated).toBe(1);
    expect(res.banksSkipped).toBe(3);
    expect(res.patternsUpdated).toBe(0);
    expect(res.patternsSkipped).toBe(2);
    expect(warnSpy).toHaveBeenCalled();

    // Valid cached banks and patterns are preserved (and id=1 was not overwritten)
    const banks = await getBanks({ allowRemoteFetch: false });
    expect(
      banks.find((b) => b.id === 1)?.name,
    ).toBe("Commercial Bank Of Ethiopia");
    expect(banks.some((b) => b.id === 3)).toBe(true);
    expect(banks.some((b) => b.id === 999)).toBe(false);

    const patterns = await getPatterns(false);
    expect(
      patterns.some((p) => p.description === "Valid Baseline Pattern"),
    ).toBe(true);
    expect(patterns.some((p) => p.description === "Broken Regex")).toBe(false);

    // Pattern cursor must not advance past the valid baseline when all incoming rows were malformed
    expect(getCatalogSyncCursors().patternsLastSyncedAt).toBe(
      "2026-04-01T10:00:00.000Z",
    );

    warnSpy.mockRestore();
  });

  it("excludes is_active = false rows from active matching, preserves bank_id = 100, and falls back to bundled assets offline", async () => {
    // 1. Offline / unconfigured fallback to bundled JSON assets
    resetSupabaseRemoteClient();
    const offlineResult = await syncCatalogs();
    expect(offlineResult.skippedOfflineOrUnconfigured).toBe(true);

    const bundledBanks = await getBanks({ allowRemoteFetch: false });
    expect(bundledBanks.length).toBeGreaterThan(0);
    const bundledPatterns = await getPatterns(false);
    expect(bundledPatterns.length).toBeGreaterThan(0);

    // 2. Soft-deactivation via remote sync
    const remote = createCatalogTestClient({
      banks: [
        {
          id: 2,
          code: "AWASH",
          name: "Awash Bank",
          short_name: "Awash",
          sender_ids: '["Awash Bank"]',
          logo_url: "assets/images/awash.png",
          mask_pattern: 0,
          uniform_masking: false,
          sim_based: false,
          colors: '["#d97706"]',
          is_active: false,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-04-03T10:00:00.000Z",
        },
        {
          id: 100,
          code: "CASH",
          name: "Cash",
          short_name: "Cash",
          sender_ids: "[]",
          logo_url: "assets/images/cash.png",
          mask_pattern: 0,
          uniform_masking: false,
          sim_based: false,
          colors: '["#0f766e"]',
          is_active: false,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-04-03T10:00:00.000Z",
        },
      ],
      sms_patterns: [
        {
          id: "deactivated-pattern-1",
          bank_id: 1,
          sender_id: "CBE",
          regex: "Deactivated (?<amount>[\\d,.]+)",
          type: "CREDIT",
          description: "Deactivated CBE Pattern",
          is_active: false,
          version: 2,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-04-03T10:00:00.000Z",
        },
      ],
    });
    configureSupabaseRemoteClient(remote.client);
    await syncCatalogs();

    const activeBanks = await getBanks({ allowRemoteFetch: false });
    expect(activeBanks.some((b) => b.id === 2)).toBe(false);
    // Cash Wallet bank_id = 100 stays excluded from bank registration/SMS matching list
    expect(activeBanks.some((b) => b.id === 100)).toBe(false);

    // Cash Wallet account & label remain preserved
    const cashAccount = ensureCashAccount();
    expect(cashAccount.bank_id).toBe(100);
    expect(getBankShortLabel(100)).toBe("Cash");

    const activePatterns = await getPatterns(false);
    expect(
      activePatterns.some((p) => p.description === "Deactivated CBE Pattern"),
    ).toBe(false);

    // 3. Soft-deactivating an existing bundled pattern replaces it without leaving a duplicate active copy
    const bundledSample = bundledPatterns[0]!;
    remote.setPatternRows([
      {
        id: "bundled-override-uuid",
        bank_id: bundledSample.bankId,
        sender_id: bundledSample.senderId,
        regex: bundledSample.regex,
        type: bundledSample.type,
        description: bundledSample.description,
        is_active: false,
        version: 2,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-04-03T11:00:00.000Z",
      },
    ]);
    await syncCatalogs();

    const afterBundledDeactivate = await getPatterns(false);
    expect(
      afterBundledDeactivate.some(
        (p) =>
          p.bankId === bundledSample.bankId &&
          p.senderId === bundledSample.senderId &&
          p.regex === bundledSample.regex,
      ),
    ).toBe(false);
  });

  it("applies newly synced SMS patterns to incoming Bank SMS and manual reparses, and stops matching when deactivated", async () => {
    initializeDefaultBusinessContext();
    clearTransactions();
    clearFailedParses();
    const account = createAccount({
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000123454623",
      account_holder_name: "Test User",
    });
    saveAccount(account);

    const smsBody1 =
      "Dear Customer, your CBE account 1***4623 promo bonus of ETB 250.00 was credited ref PROMO1001 bal 5,250.00";
    const smsBody2 =
      "Dear Customer, your CBE account 1***4623 promo bonus of ETB 300.00 was credited ref PROMO1002 bal 5,550.00";

    // 1. Before sync, incoming SMS fails to parse
    const beforeSyncTx = await processMessage(smsBody1, "CBE", {
      messageDate: new Date("2026-04-04T09:00:00.000Z"),
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
    expect(beforeSyncTx).toBeNull();

    // 2. Sync a new remote pattern for CBE promo bonus
    const remote = createCatalogTestClient({
      sms_patterns: [
        {
          id: "promo-pattern-1",
          bank_id: 1,
          sender_id: "CBE",
          regex:
            "CBE account (?<account>[\\d*]+) promo bonus of ETB (?<amount>[\\d,.]+) was credited ref (?<reference>[A-Z0-9]+) bal (?<balance>[\\d,.]+)",
          type: "CREDIT",
          description: "CBE Promo Bonus",
          ref_required: true,
          has_account: true,
          has_fees: false,
          mapping: { account: 1, amount: 2, reference: 3, balance: 4 },
          is_active: true,
          version: 1,
          created_at: "2026-04-04T09:30:00.000Z",
          updated_at: "2026-04-04T09:30:00.000Z",
        },
      ],
    });
    configureSupabaseRemoteClient(remote.client);
    await syncCatalogs();

    // 3. Incoming SMS now matches the newly synced pattern
    const afterSyncTx = await processMessage(smsBody2, "CBE", {
      messageDate: new Date("2026-04-04T10:00:00.000Z"),
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
    expect(afterSyncTx).not.toBeNull();
    expect(afterSyncTx?.reference).toBe("PROMO1002");
    expect(afterSyncTx?.amount).toBe(300);

    // 4. Manual reparse recovers the earlier failed SMS using the newly synced pattern
    const reparseResult = await reparseAccountTransactions({
      accountNumber: account.account_match_key,
      bankId: 1,
      transactions: getAllTransactions(),
      startDate: new Date("2026-04-04T00:00:00.000Z"),
      ports: {
        inboxReader: async () => [
          {
            id: "msg-1",
            originatingAddress: "CBE",
            body: smsBody1,
            timestamp: new Date("2026-04-04T09:00:00.000Z").getTime(),
            dateSent: new Date("2026-04-04T09:00:00.000Z").getTime(),
            subscriptionId: 1,
            read: true,
            type: 1,
          },
        ],
      },
    });
    expect(reparseResult.importedTransactions).toBe(1);
    expect(
      getAllTransactions().some((t) => t.reference === "PROMO1001"),
    ).toBe(true);

    // 5. Soft-deactivate the pattern and verify incoming SMS no longer matches
    remote.setPatternRows([
      {
        id: "promo-pattern-1",
        bank_id: 1,
        sender_id: "CBE",
        regex:
          "CBE account (?<account>[\\d*]+) promo bonus of ETB (?<amount>[\\d,.]+) was credited ref (?<reference>[A-Z0-9]+) bal (?<balance>[\\d,.]+)",
        type: "CREDIT",
        description: "CBE Promo Bonus",
        ref_required: true,
        has_account: true,
        has_fees: false,
        mapping: { account: 1, amount: 2, reference: 3, balance: 4 },
        is_active: false,
        version: 2,
        created_at: "2026-04-04T09:30:00.000Z",
        updated_at: "2026-04-04T11:00:00.000Z",
      },
    ]);
    await syncCatalogs();

    const afterDeactivateTx = await processMessage(
      "Dear Customer, your CBE account 1***4623 promo bonus of ETB 400.00 was credited ref PROMO1003 bal 5,950.00",
      "CBE",
      {
        messageDate: new Date("2026-04-04T12:00:00.000Z"),
        allowRemoteBankFetch: false,
        allowRemotePatternFetch: false,
      },
    );
    expect(afterDeactivateTx).toBeNull();
  });

  it("reports explicit fetch errors, updates catalogSyncStatus$, and releases in-flight latch on timeout", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    // 1. Hung fetch times out cleanly and does not permanently latch _catalogSyncInFlight
    const hungClient: SupabaseRemoteClientLike = {
      from() {
        return {
          select() {
            const q: SupabaseSelectQueryLike = {
              eq: () => q,
              gt: () => q,
              order: () => q,
              then: () => new Promise(() => {}),
            };
            return q;
          },
          upsert: () => Promise.resolve({ data: null, error: null }),
          delete: () => {
            const d = {
              eq: () => d,
              in: () => d,
              then: <TResult1 = SupabaseQueryResultLike<unknown[]>>(
                onfulfilled?:
                  | ((
                      value: SupabaseQueryResultLike<unknown[]>,
                    ) => TResult1 | PromiseLike<TResult1>)
                  | null,
              ) => Promise.resolve({ data: null, error: null }).then(onfulfilled),
            };
            return d;
          },
        };
      },
    };

    const timedOut = await syncCatalogs({ client: hungClient, timeoutMs: 25 });
    expect(timedOut.hasError).toBe(true);
    expect(timedOut.banksError).toContain("timed out");
    expect(timedOut.patternsError).toContain("timed out");
    expect(catalogSyncStatus$.status.peek()).toBe("error");
    expect(
      listDiagnostics().some((d) => d.code === "CATALOG_FETCH_FAILED"),
    ).toBe(true);

    // 2. Subsequent sync runs immediately (latch was released) and clears error status on success
    const healthy = createCatalogTestClient({ banks: [], sms_patterns: [] });
    const recovered = await syncCatalogs({ client: healthy.client });
    expect(recovered.hasError).toBe(false);
    expect(recovered.banksError).toBeNull();
    expect(recovered.patternsError).toBeNull();
    expect(catalogSyncStatus$.status.peek()).toBe("idle");

    warnSpy.mockRestore();
  });

  it("skips cleanly when connectivity check reports offline and aborts query signal on timeout", async () => {
    const testHarness = createCatalogTestClient({ banks: [], sms_patterns: [] });
    const offlineResult = await syncCatalogs({
      client: testHarness.client,
      checkConnectivity: async () => false,
    });
    expect(offlineResult.skippedOfflineOrUnconfigured).toBe(true);
    expect(offlineResult.hasError).toBe(false);
    expect(testHarness.queries).toHaveLength(0);

    const abortedSignals: boolean[] = [];
    const abortableHungClient: SupabaseRemoteClientLike = {
      from() {
        return {
          select() {
            const q: SupabaseSelectQueryLike = {
              eq: () => q,
              gt: () => q,
              order: () => q,
              abortSignal: (signal: AbortSignal) => {
                signal.addEventListener("abort", () => {
                  abortedSignals.push(true);
                });
                return q;
              },
              then: (onfulfilled, onrejected) =>
                new Promise<SupabaseQueryResultLike<unknown[]>>(() => {}).then(
                  onfulfilled,
                  onrejected,
                ),
            };
            return q;
          },
          upsert: () => Promise.resolve({ data: null, error: null }),
          delete: () => {
            const d = {
              eq: () => d,
              in: () => d,
              then: <TResult1 = SupabaseQueryResultLike<unknown[]>>(
                onfulfilled?:
                  | ((
                      value: SupabaseQueryResultLike<unknown[]>,
                    ) => TResult1 | PromiseLike<TResult1>)
                  | null,
              ) => Promise.resolve({ data: null, error: null }).then(onfulfilled),
            };
            return d;
          },
        };
      },
    };

    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const res = await syncCatalogs({
      client: abortableHungClient,
      timeoutMs: 20,
      checkConnectivity: async () => true,
    });
    expect(res.hasError).toBe(true);
    expect(abortedSignals).toHaveLength(2);
    warnSpy.mockRestore();
  });

  it("allows remote deactivation of BUNDLED_PATTERN_OVERRIDES, preserves bank_id = 100 in MMKV across getBanks(), and orders mixed ISO timestamps", async () => {
    const remote = createCatalogTestClient({
      banks: [
        {
          id: 100,
          code: "CASH",
          name: "Cash",
          short_name: "Cash",
          sender_ids: "[]",
          logo_url: "assets/images/cash.png",
          mask_pattern: 0,
          uniform_masking: false,
          sim_based: false,
          colors: '["#0f766e"]',
          is_active: true,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-04-01T10:00:00Z",
        },
        {
          id: 1,
          code: "CBE",
          name: "Commercial Bank Of Ethiopia",
          short_name: "CBE",
          sender_ids: '["CBE"]',
          logo_url: "assets/images/cbe.png",
          mask_pattern: 3,
          uniform_masking: true,
          sim_based: false,
          colors: '["#1b0b2e"]',
          is_active: true,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-04-01T10:00:00.500+00:00",
        },
      ],
      sms_patterns: [
        {
          id: "override-dashen-telebirr-credit",
          bank_id: 4,
          sender_id: "Dashen",
          regex: "edited-or-deactivated-regex",
          type: "CREDIT",
          description: "Dashen Telebirr Credit",
          is_active: false,
          version: 2,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-04-01T10:00:00.500+00:00",
        },
      ],
    });

    await syncCatalogs({ client: remote.client });

    // Mixed Z vs +00:00 cursor picks the later instant (.500+00:00)
    expect(getCatalogSyncCursors().banksLastSyncedAt).toBe(
      "2026-04-01T10:00:00.500+00:00",
    );

    // Calling getBanks() must NOT strip bank_id = 100 from raw MMKV cache
    const activeBanks = await getBanks({ allowRemoteFetch: false });
    expect(activeBanks.some((b) => b.id === 100)).toBe(false);
    expect(getCachedBanksRaw().some((b) => b.id === 100)).toBe(true);

    // Remote is_active = false on BUNDLED_PATTERN_OVERRIDES must NOT be resurrected
    const activePatterns = await getPatterns(false);
    expect(
      activePatterns.some(
        (p) =>
          p.bankId === 4 &&
          p.description.toLowerCase() === "dashen telebirr credit",
      ),
    ).toBe(false);
  });

  it("parses exact Supabase row for CBE Received Credit (no owner account number) after syncCatalogs", async () => {
    saveAccount(
      createAccount({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        branch_id: "branch-1",
        bank_id: 1,
        account_number_masked: "1***624",
        account_match_key: "1000181714624",
        account_holder_name: "Matusala",
        is_default: true,
      }),
    );

    const remote = createCatalogTestClient({
      sms_patterns: [
        {
          id: "a9e708d3-e659-4957-9f94-c4decc5fbe03",
          bank_id: 1,
          sender_id: "CBE",
          regex:
            "You\\s+have\\s+received(?:\\(Test\\))?\\s+ETB\\s*(?<amount>[\\d,]+(?:\\.\\d+)?)\\s+from\\s+account\\s+(?<creditorAccount>[\\dXx*]+)\\s*\\((?<creditor>[^)]+)\\)\\s+to\\s+your\\s+account\\.[\\s\\S]*?Your\\s+current\\s+balance\\s+is\\s+ETB\\s*(?<balance>[\\d,]+(?:\\.\\d+)?)[\\s\\S]*?https?:\\/\\/[^\\s\\/]+\\/(?<reference>[\\w\\-]+)",
          type: "CREDIT",
          description: "CBE Received Credit (no owner account number)",
          ref_required: true,
          has_account: false,
          has_fees: null,
          mapping: {
            amount: 1,
            balance: 4,
            creditor: 3,
            reference: 5,
            creditorAccount: 2,
          },
          version: 1,
          is_active: true,
          created_at: "2026-12-28T04:59:17.535108+00:00",
          updated_at: "2026-12-28T05:00:58.277+00:00",
        },
      ],
    });

    const syncRes = await syncCatalogs({ client: remote.client });
    expect(syncRes.patternsUpdated).toBe(1);
    expect(syncRes.patternsSkipped).toBe(0);

    const msgResult = await processMessage(
      "Dear Carter Abrha Alemayoh You have received(Test) ETB 2,500.00 from account 1***8132 (Petros Abrha Alemayoh) to your account. Your current balance is ETB2,695.27. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxzIrFFkAajkLwhw23",
      "CBE",
      { allowRemotePatternFetch: false },
    );
    expect(msgResult?.status).toBe("CLEARED");
  });
});
