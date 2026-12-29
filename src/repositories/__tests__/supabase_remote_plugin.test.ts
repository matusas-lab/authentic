import { observable } from "@legendapp/state";
import { mapPersistences, persistObservable } from "@legendapp/state/persist";
import type { Account } from "../../models/account";
import { createAccount } from "../../models/account";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../../models/business";
import {
  listDiagnostics,
  resetDiagnosticsForTests,
} from "../../utils/device_diagnostics";
import {
  ObservablePersistMMKVv4,
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
} from "../mmkv_persistence";
import {
  createSupabaseRemotePlugin,
  getObservablePersistState,
  remoteSyncStatus$,
  retryPendingRemoteSync,
  type SupabaseRemoteClientLike,
} from "../supabase_remote_plugin";

const TEST_AUTH_BUSINESS_ID = "99999999-9999-4999-8999-999999999999";

interface TestAccountState {
  byId: Record<string, Account>;
}

function createMockSupabaseTransport(options?: {
  initialRows?: Account[];
  online?: boolean;
}) {
  let online = options?.online ?? true;
  const rowsById = new Map<string, Account>();
  for (const row of options?.initialRows ?? []) {
    rowsById.set(row.id, row);
  }

  const selectFilters: { column: string; value: unknown }[] = [];
  const upsertCalls: {
    rows: Record<string, unknown>[];
    onConflict?: string;
  }[] = [];
  const deleteCalls: { ids: string[]; businessId?: string }[] = [];

  const client: SupabaseRemoteClientLike = {
    from(_table: string) {
      return {
        select(_columns?: string) {
          const filters: { column: string; value: unknown }[] = [];
          const query = {
            eq(column: string, value: unknown) {
              filters.push({ column, value });
              selectFilters.push({ column, value });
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
              const outcome = (() => {
                if (!online) {
                  return {
                    data: null,
                    error: { message: "Network request failed" },
                  };
                }
                const filtered = Array.from(rowsById.values()).filter((row) =>
                  filters.every(
                    (f) =>
                      (row as Record<string, unknown>)[f.column] === f.value,
                  ),
                );
                return { data: filtered, error: null };
              })();
              return Promise.resolve(outcome).then(onfulfilled);
            },
          };
          return query;
        },
        upsert(
          values: Record<string, unknown>[],
          upsertOpts?: { onConflict?: string },
        ) {
          upsertCalls.push({
            rows: values,
            onConflict: upsertOpts?.onConflict,
          });
          if (!online) {
            return Promise.resolve({
              data: null,
              error: { message: "Network request failed" },
            });
          }
          for (const incoming of values) {
            const acc = incoming as Account;
            if (
              upsertOpts?.onConflict === "business_id,bank_id,account_match_key"
            ) {
              const existing = Array.from(rowsById.values()).find(
                (r) =>
                  r.business_id === acc.business_id &&
                  r.bank_id === acc.bank_id &&
                  r.account_match_key === acc.account_match_key,
              );
              if (existing && existing.id !== acc.id) {
                rowsById.delete(existing.id);
              }
            }
            rowsById.set(acc.id, acc);
          }
          return Promise.resolve({ data: values, error: null });
        },
        delete() {
          const filters: { businessId?: string; ids?: string[] } = {};
          const query = {
            eq(column: string, value: unknown) {
              if (column === "business_id") {
                filters.businessId = String(value);
              }
              return query;
            },
            in(column: string, values: unknown[]) {
              if (column === "id") {
                filters.ids = values.map(String);
              }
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
              deleteCalls.push({
                ids: filters.ids ?? [],
                businessId: filters.businessId,
              });
              if (!online) {
                return Promise.resolve({
                  data: null,
                  error: { message: "Network request failed" },
                }).then(onfulfilled);
              }
              for (const id of filters.ids ?? []) {
                const row = rowsById.get(id);
                if (
                  row &&
                  (!filters.businessId ||
                    row.business_id === filters.businessId)
                ) {
                  rowsById.delete(id);
                }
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
    rowsById,
    selectFilters,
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
  await new Promise((r) => setTimeout(r, 15));
};

describe("createSupabaseRemotePlugin", () => {
  beforeEach(() => {
    mapPersistences.delete(ObservablePersistMMKVv4);
  });

  afterEach(() => {
    mapPersistences.delete(ObservablePersistMMKVv4);
    resetMmkvFactory();
    resetDiagnosticsForTests();
  });

  it("fetches remote rows scoped to Active Business Context and preserves local state when offline", async () => {
    const backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);

    const activeAccount = createAccount({
      id: "10000000-0000-4000-8000-000000000001",
      business_id: TEST_AUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "****1234",
      account_match_key: "1234",
      account_holder_name: "Owner",
      balance: 2500,
    });
    const otherBusinessAccount = createAccount({
      id: "10000000-0000-4000-8000-000000000002",
      business_id: "99999999-9999-4000-8000-000000000099",
      branch_id: null,
      bank_id: 1,
      account_number_masked: "****9999",
      account_match_key: "9999",
      account_holder_name: "Other",
      balance: 9000,
    });

    const transport = createMockSupabaseTransport({
      initialRows: [activeAccount, otherBusinessAccount],
      online: true,
    });

    const plugin = createSupabaseRemotePlugin<"accounts", TestAccountState>({
      table: "accounts",
      onConflict: "business_id,bank_id,account_match_key",
      client: transport.client,
      getContext: () => ({
        businessId: TEST_AUTH_BUSINESS_ID,
        branchId: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      }),
    });

    const accounts$ = observable<TestAccountState>({ byId: {} });
    persistObservable(accounts$, {
      local: "test_accounts_get",
      pluginLocal: ObservablePersistMMKVv4,
      pluginRemote: plugin,
      remote: {
        offlineBehavior: "retry",
        allowSetIfError: true,
      },
    });

    await flushAsync();

    expect(transport.selectFilters).toContainEqual({
      column: "business_id",
      value: TEST_AUTH_BUSINESS_ID,
    });
    expect(accounts$.byId[activeAccount.id].peek()?.balance).toBe(2500);
    expect(accounts$.byId[otherBusinessAccount.id].peek()).toBeUndefined();
    expect(backing.getString("test_accounts_get")).toContain(activeAccount.id);

    // Simulate restart while offline: local MMKV state must survive
    mapPersistences.delete(ObservablePersistMMKVv4);
    transport.setOnline(false);

    const offlineAccounts$ = observable<TestAccountState>({ byId: {} });
    persistObservable(offlineAccounts$, {
      local: "test_accounts_get",
      pluginLocal: ObservablePersistMMKVv4,
      pluginRemote: plugin,
      remote: {
        offlineBehavior: "retry",
        allowSetIfError: true,
      },
    });

    await flushAsync();

    expect(offlineAccounts$.byId[activeAccount.id].peek()?.balance).toBe(2500);
  });

  it("queues offline creations and updates in MMKV v4, survives simulated restart, and flushes on reconnect", async () => {
    const backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);

    const transport = createMockSupabaseTransport({ online: false });
    const plugin = createSupabaseRemotePlugin<"accounts", TestAccountState>({
      table: "accounts",
      onConflict: "business_id,bank_id,account_match_key",
      client: transport.client,
      getContext: () => ({
        businessId: TEST_AUTH_BUSINESS_ID,
        branchId: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      }),
    });

    const accounts$ = observable<TestAccountState>({ byId: {} });
    persistObservable(accounts$, {
      local: "test_accounts_offline_restart",
      pluginLocal: ObservablePersistMMKVv4,
      pluginRemote: plugin,
      remote: {
        offlineBehavior: "retry",
        allowSetIfError: true,
      },
    });

    await flushAsync();

    const offlineAcc = createAccount({
      id: "20000000-0000-4000-8000-000000000001",
      business_id: TEST_AUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "****5678",
      account_match_key: "5678",
      account_holder_name: "Offline Owner",
      balance: 1000,
    });

    accounts$.byId[offlineAcc.id].set(offlineAcc);
    await flushAsync();

    // Local MMKV persisted the account and kept pending metadata because remote failed
    expect(backing.getString("test_accounts_offline_restart")).toContain(
      offlineAcc.id,
    );
    expect(backing.getString("test_accounts_offline_restart__m")).toContain(
      offlineAcc.id,
    );
    expect(transport.rowsById.size).toBe(0);

    // Update balance while still offline
    accounts$.byId[offlineAcc.id].balance.set(1750);
    await flushAsync();

    // Simulate app restart while coming back online
    mapPersistences.delete(ObservablePersistMMKVv4);
    transport.setOnline(true);

    const restartedAccounts$ = observable<TestAccountState>({ byId: {} });
    persistObservable(restartedAccounts$, {
      local: "test_accounts_offline_restart",
      pluginLocal: ObservablePersistMMKVv4,
      pluginRemote: plugin,
      remote: {
        offlineBehavior: "retry",
        allowSetIfError: true,
      },
    });

    await flushAsync();
    // Wait past Legend-State's 30ms metadata debounce
    await new Promise((r) => setTimeout(r, 50));

    expect(transport.rowsById.get(offlineAcc.id)?.balance).toBe(1750);
    expect(restartedAccounts$.byId[offlineAcc.id].peek()?.balance).toBe(1750);
    const restartedMeta = JSON.parse(
      backing.getString("test_accounts_offline_restart__m") ?? "{}",
    ) as { pending?: Record<string, unknown> };
    expect(restartedMeta.pending ?? {}).toEqual({});
  });

  it("retries pending mutations in-session on reconnect and upserts idempotently on (business_id, bank_id, account_match_key)", async () => {
    const backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);

    const existingRemote = createAccount({
      id: "30000000-0000-4000-8000-000000000001",
      business_id: TEST_AUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 2,
      account_number_masked: "****4321",
      account_match_key: "4321",
      account_holder_name: "Initial",
      balance: 500,
    });

    const transport = createMockSupabaseTransport({
      initialRows: [existingRemote],
      online: false,
    });
    const plugin = createSupabaseRemotePlugin<"accounts", TestAccountState>({
      table: "accounts",
      onConflict: "business_id,bank_id,account_match_key",
      client: transport.client,
      getContext: () => ({
        businessId: TEST_AUTH_BUSINESS_ID,
        branchId: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      }),
    });

    const accounts$ = observable<TestAccountState>({ byId: {} });
    persistObservable(accounts$, {
      local: "test_accounts_retry_insession",
      pluginLocal: ObservablePersistMMKVv4,
      pluginRemote: plugin,
      remote: {
        offlineBehavior: "retry",
        allowSetIfError: true,
      },
    });

    await flushAsync();

    // Create a local account with the same (business_id, bank_id, account_match_key) but a new client UUID
    const duplicateKeyLocal = createAccount({
      id: "30000000-0000-4000-8000-000000000099",
      business_id: TEST_AUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 2,
      account_number_masked: "****4321",
      account_match_key: "4321",
      account_holder_name: "Updated Offline",
      balance: 3200,
    });

    accounts$.byId[duplicateKeyLocal.id].set(duplicateKeyLocal);
    await flushAsync();

    expect(transport.rowsById.get(existingRemote.id)?.balance).toBe(500);

    // Reconnect in the same session and trigger retry
    transport.setOnline(true);
    const didTrigger = await retryPendingRemoteSync(
      accounts$,
      plugin,
      "test_accounts_retry_insession",
    );
    expect(didTrigger).toBe(true);

    await flushAsync();
    await new Promise((r) => setTimeout(r, 50));

    expect(transport.upsertCalls.at(-1)?.onConflict).toBe(
      "business_id,bank_id,account_match_key",
    );
    expect(transport.rowsById.size).toBe(1);
    expect(transport.rowsById.get(duplicateKeyLocal.id)?.balance).toBe(3200);
    expect(getObservablePersistState(accounts$)?.getPendingChanges?.()).toEqual(
      {},
    );

    // Delete propagates remotely
    accounts$.byId[duplicateKeyLocal.id].delete();
    await flushAsync();
    expect(transport.deleteCalls).toContainEqual({
      ids: [duplicateKeyLocal.id],
      businessId: TEST_AUTH_BUSINESS_ID,
    });
    expect(transport.rowsById.size).toBe(0);
  });

  it("prevents offline-deleted rows from resurrecting on restart and records syncState.error when retry fails", async () => {
    const backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);

    const existingRemote = createAccount({
      id: "60000000-0000-4000-8000-000000000001",
      business_id: TEST_AUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "****6666",
      account_match_key: "6666",
      account_holder_name: "To Delete Offline",
      balance: 800,
    });

    const transport = createMockSupabaseTransport({
      initialRows: [existingRemote],
      online: true,
    });
    const plugin = createSupabaseRemotePlugin<"accounts", TestAccountState>({
      table: "accounts",
      onConflict: "business_id,bank_id,account_match_key",
      client: transport.client,
      getContext: () => ({
        businessId: TEST_AUTH_BUSINESS_ID,
        branchId: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      }),
    });

    const accounts$ = observable<TestAccountState>({ byId: {} });
    persistObservable(accounts$, {
      local: "test_accounts_offline_delete",
      pluginLocal: ObservablePersistMMKVv4,
      pluginRemote: plugin,
      remote: {
        offlineBehavior: "retry",
        allowSetIfError: true,
      },
    });
    await flushAsync();

    // Go offline and delete locally
    transport.setOnline(false);
    accounts$.byId[existingRemote.id].delete();
    await flushAsync();

    // Retry while still offline sets syncState.error and retains pending delete
    await expect(
      retryPendingRemoteSync(accounts$, plugin, "test_accounts_offline_delete"),
    ).rejects.toThrow("Network request failed");
    expect(getObservablePersistState(accounts$)?.error.peek()?.message).toBe(
      "Network request failed",
    );
    expect(
      Object.keys(
        getObservablePersistState(accounts$)?.getPendingChanges?.() ?? {},
      ),
    ).toContain(`byId/${existingRemote.id}`);

    // Restart while online: deleted row must not reappear locally and must delete remotely
    mapPersistences.delete(ObservablePersistMMKVv4);
    transport.setOnline(true);

    const restarted$ = observable<TestAccountState>({ byId: {} });
    persistObservable(restarted$, {
      local: "test_accounts_offline_delete",
      pluginLocal: ObservablePersistMMKVv4,
      pluginRemote: plugin,
      remote: {
        offlineBehavior: "retry",
        allowSetIfError: true,
      },
    });

    await flushAsync();
    await new Promise((r) => setTimeout(r, 50));

    expect(restarted$.byId[existingRemote.id].peek()).toBeUndefined();
    expect(Object.values(restarted$.byId.peek())).toEqual([]);
    expect(transport.rowsById.size).toBe(0);
  });

  it("skips invalid remote rows in get(), retains pending changes on business_id mismatch, and updates remoteSyncStatus$", async () => {
    const backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);

    const validAccount = createAccount({
      id: "70000000-0000-4000-8000-000000000001",
      business_id: TEST_AUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "****1111",
      account_match_key: "1111",
      account_holder_name: "Valid",
      balance: 100,
    });
    const corruptAccount = createAccount({
      id: "70000000-0000-4000-8000-000000000002",
      business_id: TEST_AUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "****2222",
      account_match_key: "2222",
      account_holder_name: "Corrupt",
      balance: 200,
    });

    const transport = createMockSupabaseTransport({
      initialRows: [validAccount, corruptAccount],
      online: true,
    });

    const plugin = createSupabaseRemotePlugin<"accounts", TestAccountState>({
      table: "accounts",
      onConflict: "business_id,bank_id,account_match_key",
      client: transport.client,
      getContext: () => ({
        businessId: TEST_AUTH_BUSINESS_ID,
        branchId: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      }),
      fromRemoteRow: (row) => {
        if (row.id === corruptAccount.id) {
          throw new Error("Malformed remote account");
        }
        return row;
      },
    });

    const accounts$ = observable<TestAccountState>({ byId: {} });
    persistObservable(accounts$, {
      local: "test_accounts_resilience",
      pluginLocal: ObservablePersistMMKVv4,
      pluginRemote: plugin,
      remote: {
        offlineBehavior: "retry",
        allowSetIfError: true,
      },
    });

    await flushAsync();

    // Valid row hydrated despite corrupt sibling row
    expect(accounts$.byId[validAccount.id].peek()?.balance).toBe(100);
    expect(accounts$.byId[corruptAccount.id].peek()).toBeUndefined();
    expect(
      listDiagnostics().some((d) => d.code === "SYNC_GET_ROW_INVALID"),
    ).toBe(true);

    // Mutate a row belonging to a different business_id -> must throw & keep pending instead of silently dropping
    const otherBusinessRow = createAccount({
      id: "70000000-0000-4000-8000-000000000099",
      business_id: "99999999-9999-4000-8000-000000000099",
      branch_id: null,
      bank_id: 1,
      account_number_masked: "****9999",
      account_match_key: "9999",
      account_holder_name: "Other Biz",
      balance: 999,
    });
    accounts$.byId[otherBusinessRow.id].set(otherBusinessRow);
    await flushAsync();

    expect(remoteSyncStatus$.status.peek()).toBe("error");
    expect(remoteSyncStatus$.errorByTable.peek().accounts).toContain(
      "business_id",
    );
    expect(
      Object.keys(
        getObservablePersistState(accounts$)?.getPendingChanges?.() ?? {},
      ),
    ).toContain(`byId/${otherBusinessRow.id}`);
  });

  it("pauses get and set when activeBusinessId is null or DEFAULT_PREAUTH_BUSINESS_ID (M4T4)", async () => {
    remoteSyncStatus$.set({
      status: "idle",
      lastSyncedAt: null,
      lastError: null,
      errorByTable: {},
    });
    const backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);

    const preauthAccount = createAccount({
      id: "80000000-0000-4000-8000-000000000001",
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "****1111",
      account_match_key: "1111",
      account_holder_name: "Preauth Owner",
      balance: 500,
    });
    const transport = createMockSupabaseTransport({
      initialRows: [preauthAccount],
    });

    let activeBiz: string | null = null;
    const plugin = createSupabaseRemotePlugin<"accounts", TestAccountState>({
      table: "accounts",
      onConflict: "business_id,bank_id,account_match_key",
      client: transport.client,
      getContext: () => ({
        businessId: activeBiz,
        branchId: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      }),
    });

    const accounts$ = observable<TestAccountState>({ byId: {} });
    persistObservable(accounts$, {
      local: "test_accounts_m4t4_gate",
      pluginLocal: ObservablePersistMMKVv4,
      pluginRemote: plugin,
      remote: {
        offlineBehavior: "retry",
        allowSetIfError: true,
      },
    });

    await flushAsync();
    expect(transport.selectFilters).toHaveLength(0);

    // Setting local record while activeBiz is null must NOT upsert to Supabase
    // and must retain pendingChanges so it can flush once authenticated context is restored
    accounts$.byId[preauthAccount.id].set(preauthAccount);
    await flushAsync();
    expect(transport.upsertCalls).toHaveLength(0);
    expect(
      Object.keys(
        getObservablePersistState(accounts$)?.getPendingChanges?.() ?? {},
      ),
    ).toContain(`byId/${preauthAccount.id}`);

    // Setting activeBiz to DEFAULT_PREAUTH_BUSINESS_ID must still pause remote sync
    activeBiz = DEFAULT_PREAUTH_BUSINESS_ID;
    const preauthAccount2 = createAccount({
      id: "80000000-0000-4000-8000-000000000002",
      business_id: DEFAULT_PREAUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "****2222",
      account_match_key: "2222",
      account_holder_name: "Preauth Owner 2",
      balance: 600,
    });
    accounts$.byId[preauthAccount2.id].set(preauthAccount2);
    await flushAsync();
    expect(transport.upsertCalls).toHaveLength(0);
    expect(remoteSyncStatus$.status.peek()).toBe("idle");
  });
});
