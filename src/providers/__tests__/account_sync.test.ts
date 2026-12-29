import { mapPersistences } from "@legendapp/state/persist";
import { createAccount, type Account } from "../../models/account";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
import {
  clearAccounts,
  deleteAccount,
  saveAccount,
  updateAccountPreferences,
} from "../../repositories/account_repository";
import {
  initializeDefaultBusinessContext,
  setActiveBusinessContext,
} from "../../repositories/business_repository";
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
  ACCOUNT_STORAGE_KEY,
  accountProvider$,
} from "../account_provider";

const TEST_AUTH_BUSINESS_ID = "99999999-9999-4999-8999-999999999999";

function createAccountTransport(initialOnline = true) {
  let online = initialOnline;
  const remoteRows = new Map<string, Account>();
  const upsertCalls: { rows: Account[]; onConflict?: string }[] = [];
  const deleteCalls: { ids: string[]; businessId?: string }[] = [];

  const client: SupabaseRemoteClientLike = {
    from() {
      return {
        select() {
          const filters: { column: string; value: unknown }[] = [];
          const query = {
            eq(column: string, value: unknown) {
              filters.push({ column, value });
              return query;
            },
            then<TResult1 = { data: unknown[] | null; error: { message: string } | null }>(
              onfulfilled?: (value: { data: unknown[] | null; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>,
            ) {
              if (!online) {
                return Promise.resolve({
                  data: null,
                  error: { message: "Offline" },
                }).then(onfulfilled);
              }
              const data = Array.from(remoteRows.values()).filter((row) =>
                filters.every((f) => (row as Record<string, unknown>)[f.column] === f.value),
              );
              return Promise.resolve({ data, error: null }).then(onfulfilled);
            },
          };
          return query;
        },
        upsert(values: Record<string, unknown>[], options?: { onConflict?: string }) {
          const typed = values as Account[];
          upsertCalls.push({ rows: typed, onConflict: options?.onConflict });
          if (!online) {
            return Promise.resolve({ data: null, error: { message: "Offline" } });
          }
          for (const acc of typed) {
            if (options?.onConflict === "business_id,bank_id,account_match_key") {
              const dup = Array.from(remoteRows.values()).find(
                (r) =>
                  r.business_id === acc.business_id &&
                  r.bank_id === acc.bank_id &&
                  r.account_match_key === acc.account_match_key,
              );
              if (dup && dup.id !== acc.id) {
                remoteRows.delete(dup.id);
              }
            }
            remoteRows.set(acc.id, acc);
          }
          return Promise.resolve({ data: typed, error: null });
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
            then<TResult1 = { data: unknown[] | null; error: { message: string } | null }>(
              onfulfilled?: (value: { data: unknown[] | null; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>,
            ) {
              deleteCalls.push({ ids: filters.ids ?? [], businessId: filters.businessId });
              if (!online) {
                return Promise.resolve({
                  data: null,
                  error: { message: "Offline" },
                }).then(onfulfilled);
              }
              for (const id of filters.ids ?? []) {
                remoteRows.delete(id);
              }
              return Promise.resolve({ data: null, error: null }).then(onfulfilled);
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

describe("accountProvider$ offline-first Supabase sync", () => {
  beforeEach(() => {
    mapPersistences.delete(ObservablePersistMMKVv4);
    configureMmkvFactory(() => createInMemoryMmkvStorage());
    clearAccounts();
    initializeDefaultBusinessContext();
    setActiveBusinessContext(TEST_AUTH_BUSINESS_ID, DEFAULT_PREAUTH_MAIN_BRANCH_ID);
  });

  afterEach(() => {
    clearAccounts();
    resetSupabaseRemoteClient();
    mapPersistences.delete(ObservablePersistMMKVv4);
    resetMmkvFactory();
  });

  it("queues offline saveAccount and updateAccountPreferences, then flushes on reconnect with (business_id, bank_id, account_match_key)", async () => {
    const transport = createAccountTransport(false);
    configureSupabaseRemoteClient(transport.client);

    const account = createAccount({
      id: "40000000-0000-4000-8000-000000000001",
      business_id: TEST_AUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "****8888",
      account_match_key: "8888",
      account_holder_name: "Shop Owner",
      balance: 4500,
    });

    saveAccount(account);
    await flushAsync();

    // Offline: remote has not persisted yet, local state & pending queue exist
    expect(transport.remoteRows.size).toBe(0);
    expect(accountProvider$.byId[account.id].peek()?.balance).toBe(4500);
    expect(
      Object.keys(getObservablePersistState(accountProvider$)?.getPendingChanges?.() ?? {}),
    ).not.toHaveLength(0);

    updateAccountPreferences({
      accountId: account.id,
      bankId: 1,
      includeInTotals: false,
      isDormant: true,
    });
    await flushAsync();

    expect(accountProvider$.byId[account.id].peek()?.include_in_totals).toBe(false);
    expect(accountProvider$.byId[account.id].peek()?.is_dormant).toBe(true);

    // Reconnect and flush
    transport.setOnline(true);
    const flushed = await retryPendingRemoteSync(accountProvider$);
    expect(flushed).toBe(true);

    expect(transport.upsertCalls.at(-1)?.onConflict).toBe(
      "business_id,bank_id,account_match_key",
    );
    const synced = transport.remoteRows.get(account.id);
    expect(synced?.balance).toBe(4500);
    expect(synced?.include_in_totals).toBe(false);
    expect(synced?.is_dormant).toBe(true);
    expect(getObservablePersistState(accountProvider$)?.getPendingChanges?.()).toEqual({});

    // Ensure storage key constant matches
    expect(ACCOUNT_STORAGE_KEY).toBe("authentic_accounts");

    // Colliding (business_id, bank_id, account_match_key) upserts idempotently
    const colliding = createAccount({
      id: "40000000-0000-4000-8000-000000000099",
      business_id: TEST_AUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      bank_id: 1,
      account_number_masked: "****8888",
      account_match_key: "8888",
      account_holder_name: "Shop Owner Updated",
      balance: 6000,
    });
    accountProvider$.byId[colliding.id].set(colliding);
    await flushAsync();
    expect(transport.remoteRows.size).toBe(1);
    expect(transport.remoteRows.get(colliding.id)?.balance).toBe(6000);

    // Delete propagates remotely when online
    deleteAccount({ accountId: colliding.id, bankId: 1 });
    await flushAsync();
    expect(transport.deleteCalls).toContainEqual({
      ids: [colliding.id],
      businessId: TEST_AUTH_BUSINESS_ID,
    });
    expect(transport.remoteRows.size).toBe(0);
  });

  it("survives a simulated app restart on accountProvider$ and flushes queued offline accounts on reboot", async () => {
    const sharedBacking = createInMemoryMmkvStorage();
    const transport = createAccountTransport(false);

    let offlineAccountId = "";

    await jest.isolateModulesAsync(async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { mapPersistences: isolatedMapPersistences } = require("@legendapp/state/persist");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mmkvMod = require("../../repositories/mmkv_persistence");
      isolatedMapPersistences.delete(mmkvMod.ObservablePersistMMKVv4);
      mmkvMod.configureMmkvFactory(() => sharedBacking);

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const pluginMod = require("../../repositories/supabase_remote_plugin");
      pluginMod.configureSupabaseRemoteClient(transport.client);

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const bizRepo = require("../../repositories/business_repository");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const accRepo = require("../../repositories/account_repository");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { createAccount: makeAccount } = require("../../models/account");

      bizRepo.initializeDefaultBusinessContext();
      bizRepo.setActiveBusinessContext(
        TEST_AUTH_BUSINESS_ID,
        DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      );

      const acc = makeAccount({
        id: "50000000-0000-4000-8000-000000000001",
        business_id: TEST_AUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        bank_id: 1,
        account_number_masked: "****7777",
        account_match_key: "7777",
        account_holder_name: "Restart Owner",
        balance: 9100,
      });
      offlineAccountId = acc.id;

      accRepo.saveAccount(acc);
      await flushAsync();

      expect(transport.remoteRows.size).toBe(0);
      expect(transport.upsertCalls.length).toBeGreaterThanOrEqual(1);
      expect(sharedBacking.getString(ACCOUNT_STORAGE_KEY)).toContain(acc.id);
      expect(sharedBacking.getString(`${ACCOUNT_STORAGE_KEY}__m`)).toContain(acc.id);
    });

    // Simulate app restart while connectivity is restored
    transport.setOnline(true);

    await jest.isolateModulesAsync(async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { mapPersistences: isolatedMapPersistences } = require("@legendapp/state/persist");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mmkvMod = require("../../repositories/mmkv_persistence");
      isolatedMapPersistences.delete(mmkvMod.ObservablePersistMMKVv4);
      mmkvMod.configureMmkvFactory(() => sharedBacking);

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const pluginMod = require("../../repositories/supabase_remote_plugin");
      pluginMod.configureSupabaseRemoteClient(transport.client);

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const accProvider = require("../account_provider");
      await flushAsync();
      await new Promise((r) => setTimeout(r, 50));

      expect(
        accProvider.accountProvider$.byId[offlineAccountId].peek()?.balance,
      ).toBe(9100);
      expect(sharedBacking.getAllKeys()).toContain("authentic_business_context");
      const restartedMeta = JSON.parse(
        sharedBacking.getString(`${ACCOUNT_STORAGE_KEY}__m`) ?? "{}",
      ) as { pending?: Record<string, unknown> };
      expect(restartedMeta.pending ?? {}).toEqual({});
      expect(transport.deleteCalls).toEqual([]);
      expect(transport.remoteRows.size).toBe(1);
      expect(transport.remoteRows.get(offlineAccountId)?.balance).toBe(9100);
    });
  });
});
