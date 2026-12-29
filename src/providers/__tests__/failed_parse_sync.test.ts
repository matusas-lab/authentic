import { mapPersistences } from "@legendapp/state/persist";
import { UUID_V4_REGEX } from "../../models/_id";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
import { createBusiness } from "../../models/business";
import { businessProvider$ } from "../business_provider";
import {
  createFailedParse,
  type FailedParse,
} from "../../models/failed_parse";
import {
  initializeDefaultBusinessContext,
  setActiveBusinessContext,
} from "../../repositories/business_repository";
import {
  addFailedParse,
  clearFailedParses,
  deleteFailedParse,
  deleteFailedParsesByIds,
} from "../../repositories/failed_parse_repository";
import {
  clearAccounts,
  saveAccount,
} from "../../repositories/account_repository";
import { clearTransactions } from "../../repositories/transaction_repository";
import { createAccount } from "../../models/account";
import { SAMPLE_SMS } from "../../data/sample-sms";
import {
  reparseFailedParses,
  retrySingleFailedParse,
} from "../../services/account_transaction_reparse_service";
import { flushPendingRemoteSync } from "../../services/remote_sync_service";
import {
  ObservablePersistMMKVv4,
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
} from "../../repositories/mmkv_persistence";
import {
  configureSupabaseRemoteClient,
  getObservablePersistState,
  resetSupabaseRemoteClient,
  retryPendingRemoteSync,
  type SupabaseRemoteClientLike,
} from "../../repositories/supabase_remote_plugin";
import {
  FAILED_PARSE_STORAGE_KEY,
  failedParseProvider$,
} from "../failed_parse_provider";

const TEST_AUTH_BUSINESS_ID = "99999999-9999-4999-8999-999999999999";

function createFailedParseTransport(initialOnline = true) {
  let online = initialOnline;
  const remoteRows = new Map<string, FailedParse>();
  const otherTables = new Map<string, Map<string, Record<string, unknown>>>();
  const selectCalls: { column: string; value: unknown }[][] = [];
  const upsertCalls: {
    rows: Record<string, unknown>[];
    onConflict?: string;
  }[] = [];
  const deleteCalls: { ids: string[]; businessId?: string }[] = [];

  const getStore = (table: string): Map<string, Record<string, unknown>> => {
    if (table === "failed_parses") {
      return remoteRows as unknown as Map<string, Record<string, unknown>>;
    }
    let store = otherTables.get(table);
    if (!store) {
      store = new Map();
      otherTables.set(table, store);
    }
    return store;
  };

  const client: SupabaseRemoteClientLike = {
    from(table: string) {
      const isFailedParses = table === "failed_parses";
      const store = getStore(table);
      return {
        select() {
          const filters: { column: string; value: unknown }[] = [];
          const query = {
            eq(column: string, value: unknown) {
              filters.push({ column, value });
              return query;
            },
            then<
              TResult1 = {
                data: unknown[] | null;
                error: { message: string } | null;
              },
            >(
              onfulfilled?: (value: {
                data: unknown[] | null;
                error: { message: string } | null;
              }) => TResult1 | PromiseLike<TResult1>,
            ) {
              if (isFailedParses) selectCalls.push(filters);
              if (!online) {
                return Promise.resolve({
                  data: null,
                  error: { message: "Offline" },
                }).then(onfulfilled);
              }
              const data = Array.from(store.values()).filter((row) =>
                filters.every((f) => row[f.column] === f.value),
              );
              return Promise.resolve({ data, error: null }).then(onfulfilled);
            },
          };
          return query;
        },
        upsert(
          values: Record<string, unknown>[],
          options?: { onConflict?: string },
        ) {
          if (isFailedParses) {
            upsertCalls.push({ rows: values, onConflict: options?.onConflict });
          }
          if (!online) {
            return Promise.resolve({
              data: null,
              error: { message: "Offline" },
            });
          }
          for (const row of values) {
            if (isFailedParses && "client_id" in row) {
              return Promise.resolve({
                data: null,
                error: {
                  code: "PGRST204",
                  message:
                    "Could not find the 'client_id' column of 'failed_parses' in the schema cache",
                },
              });
            }
            if (typeof row.id === "string") {
              store.set(row.id, row);
            }
          }
          return Promise.resolve({ data: values, error: null });
        },
        delete() {
          const filters: { businessId?: string; ids?: string[] } = {};
          const query = {
            eq(column: string, value: unknown) {
              if (column === "business_id") filters.businessId = String(value);
              return query;
            },
            in(column: string, values: unknown[]) {
              if (column === "id") filters.ids = values.map(String);
              return query;
            },
            then<
              TResult1 = {
                data: unknown[] | null;
                error: { message: string } | null;
              },
            >(
              onfulfilled?: (value: {
                data: unknown[] | null;
                error: { message: string } | null;
              }) => TResult1 | PromiseLike<TResult1>,
            ) {
              if (isFailedParses) {
                deleteCalls.push({
                  ids: filters.ids ?? [],
                  businessId: filters.businessId,
                });
              }
              if (!online) {
                return Promise.resolve({
                  data: null,
                  error: { message: "Offline" },
                }).then(onfulfilled);
              }
              for (const id of filters.ids ?? []) {
                store.delete(id);
              }
              return Promise.resolve({ data: null, error: null }).then(
                onfulfilled,
              );
            },
          };
          return query;
        },
      };
    },
  };

  return {
    client,
    remoteRows,
    selectCalls,
    upsertCalls,
    deleteCalls,
    setOnline(next: boolean) {
      online = next;
    },
  };
}

const flushAsync = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 20));
};

const runIsolatedFailedParseSession = async (
  sharedBacking: ReturnType<typeof createInMemoryMmkvStorage>,
  client: SupabaseRemoteClientLike,
  fn: (
    pluginMod: typeof import("../../repositories/supabase_remote_plugin"),
  ) => Promise<void>,
) => {
  await jest.isolateModulesAsync(async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { mapPersistences: isolatedMapPersistences } = require("@legendapp/state/persist");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mmkvMod = require("../../repositories/mmkv_persistence");
    isolatedMapPersistences.delete(mmkvMod.ObservablePersistMMKVv4);
    mmkvMod.configureMmkvFactory(() => sharedBacking);

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pluginMod = require("../../repositories/supabase_remote_plugin");
    pluginMod.configureSupabaseRemoteClient(client);

    await fn(pluginMod);
  });
};

describe("failedParseProvider$ offline-first Supabase sync", () => {
  beforeEach(() => {
    mapPersistences.delete(ObservablePersistMMKVv4);
    configureMmkvFactory(() => createInMemoryMmkvStorage());
    clearFailedParses();
    clearTransactions();
    clearAccounts();
    initializeDefaultBusinessContext();
    businessProvider$.businesses[TEST_AUTH_BUSINESS_ID].set(
      createBusiness({
        id: TEST_AUTH_BUSINESS_ID,
        name: "Test Business",
      }),
    );
    setActiveBusinessContext(
      TEST_AUTH_BUSINESS_ID,
      DEFAULT_PREAUTH_MAIN_BRANCH_ID,
    );
  });

  afterEach(() => {
    clearFailedParses();
    clearTransactions();
    clearAccounts();
    resetSupabaseRemoteClient();
    mapPersistences.delete(ObservablePersistMMKVv4);
    resetMmkvFactory();
  });

  it("captures failed parses offline with client-minted UUIDs and flushes on reconnect without sending client_id", async () => {
    const transport = createFailedParseTransport(false);
    configureSupabaseRemoteClient(transport.client);

    const entry = addFailedParse(
      createFailedParse({
        business_id: TEST_AUTH_BUSINESS_ID,
        sender: "CBE",
        body: "Unrecognized CBE SMS payload",
        reason: "No matching pattern found",
        parser_version: "1.0.0",
        received_at: "2026-04-01T08:00:00.000Z",
      }),
    );
    await flushAsync();

    expect(entry.id).toMatch(UUID_V4_REGEX);
    expect(entry.client_id).toBe(entry.id);
    expect(transport.remoteRows.size).toBe(0);
    expect(
      Object.keys(
        getObservablePersistState(failedParseProvider$)?.getPendingChanges?.() ??
          {},
      ),
    ).not.toHaveLength(0);

    // Reconnect and flush queued mutations
    transport.setOnline(true);
    const flushed = await retryPendingRemoteSync(failedParseProvider$);
    expect(flushed).toBe(true);
    expect(transport.upsertCalls.at(-1)?.onConflict).toBe("id");

    const synced = transport.remoteRows.get(entry.id);
    expect(synced).toBeDefined();
    expect(synced?.body).toBe("Unrecognized CBE SMS payload");
    expect(synced && "client_id" in synced).toBe(false);
    expect(
      getObservablePersistState(failedParseProvider$)?.getPendingChanges?.(),
    ).toEqual({});
    expect(FAILED_PARSE_STORAGE_KEY).toBe("authentic_failed_parses");
  });

  it("survives a simulated app restart, flushes queued failed parses, and hydrates remote rows with client_id", async () => {
    const sharedBacking = createInMemoryMmkvStorage();
    const transport = createFailedParseTransport(false);
    let offlineId = "";

    const preExistingRemote: FailedParse = {
      id: "70000000-0000-4000-8000-000000000099",
      business_id: TEST_AUTH_BUSINESS_ID,
      source_device_id: null,
      sender: "Telebirr",
      body: "Remote failed parse from another session",
      reason: "No matching pattern found",
      parser_version: "1.0.0",
      received_at: "2026-04-01T07:00:00.000Z",
    };
    transport.remoteRows.set(preExistingRemote.id, preExistingRemote);

    await runIsolatedFailedParseSession(
      sharedBacking,
      transport.client,
      async () => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const bizRepo = require("../../repositories/business_repository");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fpRepo = require("../../repositories/failed_parse_repository");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { createFailedParse: makeFailedParse } = require("../../models/failed_parse");

        bizRepo.initializeDefaultBusinessContext();
        bizRepo.setActiveBusinessContext(
          TEST_AUTH_BUSINESS_ID,
          DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        );

        const fp = fpRepo.addFailedParse(
          makeFailedParse({
            id: "70000000-0000-4000-8000-000000000001",
            business_id: TEST_AUTH_BUSINESS_ID,
            sender: "CBE",
            body: "Offline failed parse before restart",
            reason: "No matching pattern found",
            received_at: "2026-04-01T09:00:00.000Z",
          }),
        );
        offlineId = fp.id;
        await flushAsync();

        expect(transport.remoteRows.has(offlineId)).toBe(false);
        expect(sharedBacking.getString(FAILED_PARSE_STORAGE_KEY)).toContain(fp.id);
        expect(sharedBacking.getString(`${FAILED_PARSE_STORAGE_KEY}__m`)).toContain(
          fp.id,
        );
      },
    );

    // Simulate app restart with connectivity restored
    transport.setOnline(true);

    await runIsolatedFailedParseSession(
      sharedBacking,
      transport.client,
      async (pluginMod) => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const bizRepo = require("../../repositories/business_repository");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fpProvider = require("../failed_parse_provider");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { flushPendingRemoteSync: flushSync } = require("../../services/remote_sync_service");
        bizRepo.setActiveBusinessContext(
          TEST_AUTH_BUSINESS_ID,
          DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        );
        await flushSync();
        await flushAsync();
        await new Promise((r) => setTimeout(r, 50));

        expect(
          fpProvider.failedParseProvider$.byId[offlineId].peek()?.body,
        ).toBe("Offline failed parse before restart");
        expect(
          fpProvider.failedParseProvider$.byId[preExistingRemote.id].peek()
            ?.client_id,
        ).toBe(preExistingRemote.id);
        expect(
          pluginMod
            .getObservablePersistState(fpProvider.failedParseProvider$)
            ?.getPendingChanges?.(),
        ).toEqual({});
        expect(transport.remoteRows.get(offlineId)?.body).toBe(
          "Offline failed parse before restart",
        );
        expect(transport.selectCalls).toContainEqual([
          { column: "business_id", value: TEST_AUTH_BUSINESS_ID },
        ]);
      },
    );
  });

  it("syncs failed parse removals after clearing and reparsing (including offline delete queued until reconnect)", async () => {
    const transport = createFailedParseTransport(true);
    configureSupabaseRemoteClient(transport.client);

    saveAccount(
      createAccount({
        business_id: TEST_AUTH_BUSINESS_ID,
        bank_id: 1,
        account_match_key: "1000181714623",
        account_number_masked: "1***4623",
        account_holder_name: "Matusala",
        balance: 0,
        is_default: true,
      }),
    );

    const parseableSample = SAMPLE_SMS.find((s) => s.bank === "CBE");
    expect(parseableSample).toBeDefined();

    const fpRetrySingle = addFailedParse(
      createFailedParse({
        business_id: TEST_AUTH_BUSINESS_ID,
        sender: "CBE",
        body: parseableSample!.rawSms,
        reason: "Unrecognized during earlier version",
        received_at: "2026-04-01T10:00:00.000Z",
      }),
    );
    const fpClearOffline = addFailedParse(
      createFailedParse({
        business_id: TEST_AUTH_BUSINESS_ID,
        sender: "CBE",
        body: "Garbage message 1",
        reason: "No matching pattern found",
        received_at: "2026-04-01T10:05:00.000Z",
      }),
    );
    const fpBatchClearOffline = addFailedParse(
      createFailedParse({
        business_id: TEST_AUTH_BUSINESS_ID,
        sender: "Telebirr",
        body: "Garbage message 2",
        reason: "No matching pattern found",
        received_at: "2026-04-01T10:10:00.000Z",
      }),
    );
    await flushAsync();

    expect(transport.remoteRows.size).toBe(3);

    // 1. Reparse single failed parse online -> removes locally and deletes remotely
    const singleResult = await retrySingleFailedParse(fpRetrySingle);
    expect(singleResult.resolved).toBe(true);
    await flushPendingRemoteSync();
    await flushAsync();

    expect(transport.remoteRows.has(fpRetrySingle.id)).toBe(false);
    expect(transport.deleteCalls).toContainEqual({
      ids: [fpRetrySingle.id],
      businessId: TEST_AUTH_BUSINESS_ID,
    });

    // 2. Go offline, clear one and batch-clear another, then flush on reconnect via flushPendingRemoteSync
    transport.setOnline(false);
    deleteFailedParse(fpClearOffline.client_id);
    deleteFailedParsesByIds([fpBatchClearOffline.client_id]);
    await flushAsync();

    expect(transport.remoteRows.has(fpClearOffline.id)).toBe(true);
    expect(transport.remoteRows.has(fpBatchClearOffline.id)).toBe(true);

    transport.setOnline(true);
    await flushPendingRemoteSync();

    expect(transport.remoteRows.has(fpClearOffline.id)).toBe(false);
    expect(transport.remoteRows.has(fpBatchClearOffline.id)).toBe(false);
    expect(
      getObservablePersistState(failedParseProvider$)?.getPendingChanges?.(),
    ).toEqual({});
  });

  it("syncs removal when reparseFailedParses resolves multiple failed parses", async () => {
    const transport = createFailedParseTransport(true);
    configureSupabaseRemoteClient(transport.client);

    saveAccount(
      createAccount({
        business_id: TEST_AUTH_BUSINESS_ID,
        bank_id: 1,
        account_match_key: "1000181714623",
        account_number_masked: "1***4623",
        account_holder_name: "Matusala",
        balance: 0,
        is_default: true,
      }),
    );

    const parseableSample = SAMPLE_SMS.find((s) => s.bank === "CBE");
    expect(parseableSample).toBeDefined();

    const fpResolved = addFailedParse(
      createFailedParse({
        business_id: TEST_AUTH_BUSINESS_ID,
        sender: "CBE",
        body: parseableSample!.rawSms,
        reason: "Old parser version",
        received_at: "2026-04-01T11:00:00.000Z",
      }),
    );
    const fpUnresolved = addFailedParse(
      createFailedParse({
        business_id: TEST_AUTH_BUSINESS_ID,
        sender: "CBE",
        body: "Still unparseable text",
        reason: "No matching pattern found",
        received_at: "2026-04-01T11:05:00.000Z",
      }),
    );
    await flushAsync();
    expect(transport.remoteRows.size).toBe(2);

    const summary = await reparseFailedParses({
      businessId: TEST_AUTH_BUSINESS_ID,
    });
    await flushAsync();

    expect(summary.resolvedFailedParses).toBe(1);
    expect(summary.remainingFailedParses).toBe(1);
    expect(transport.remoteRows.has(fpResolved.id)).toBe(false);
    expect(transport.remoteRows.has(fpUnresolved.id)).toBe(true);
  });
});
