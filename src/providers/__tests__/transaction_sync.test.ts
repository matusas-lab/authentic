import { mapPersistences } from "@legendapp/state/persist";
import { createTransaction, type Transaction } from "../../models/transaction";
import { createTransactionSourceSmsRecord } from "../../models/transaction_source_sms";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
import { clearAccounts } from "../../repositories/account_repository";
import {
  initializeDefaultBusinessContext,
  setActiveBusinessContext,
} from "../../repositories/business_repository";
import { recordCashWalletTransaction } from "../../services/cash_wallet_service";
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
  clearTransactions,
  deleteTransaction,
  updateTransactionNote,
  upsertTransaction,
} from "../../repositories/transaction_repository";
import {
  clearTransactionSourceSms,
  getTransactionSourceSmsByReference,
} from "../../repositories/transaction_source_sms_repository";
import {
  TRANSACTION_STORAGE_KEY,
  transactionProvider$,
} from "../transaction_provider";

const TEST_AUTH_BUSINESS_ID = "99999999-9999-4999-8999-999999999999";

function createTransactionTransport(options?: {
  initialOnline?: boolean;
  initialRows?: Transaction[];
}) {
  let online = options?.initialOnline ?? true;
  const remoteRows = new Map<string, Transaction>();
  for (const row of options?.initialRows ?? []) {
    remoteRows.set(row.id, row);
  }
  const tablesAccessed: string[] = [];
  const upsertCalls: {
    table: string;
    rows: Transaction[];
    onConflict?: string;
  }[] = [];
  const deleteCalls: {
    table: string;
    ids: string[];
    businessId?: string;
  }[] = [];

  const client: SupabaseRemoteClientLike = {
    from(table: string) {
      tablesAccessed.push(table);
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
              if (!online) {
                return Promise.resolve({
                  data: null,
                  error: { message: "Offline" },
                }).then(onfulfilled);
              }
              const data = Array.from(remoteRows.values()).filter((row) =>
                filters.every(
                  (f) => (row as Record<string, unknown>)[f.column] === f.value,
                ),
              );
              return Promise.resolve({ data, error: null }).then(onfulfilled);
            },
          };
          return query;
        },
        upsert(
          values: Record<string, unknown>[],
          upsertOpts?: { onConflict?: string },
        ) {
          const typed = values as Transaction[];
          upsertCalls.push({
            table,
            rows: typed,
            onConflict: upsertOpts?.onConflict,
          });
          if (!online) {
            return Promise.resolve({
              data: null,
              error: { message: "Offline" },
            });
          }

          for (const tx of typed) {
            if (upsertOpts?.onConflict === "business_id,source_fingerprint") {
              const dupFp = Array.from(remoteRows.values()).find(
                (r) =>
                  r.business_id === tx.business_id &&
                  r.source_fingerprint === tx.source_fingerprint,
              );
              if (dupFp && dupFp.id !== tx.id) {
                remoteRows.delete(dupFp.id);
              }
            }

            if (tx.reference != null) {
              const dupRef = Array.from(remoteRows.values()).find(
                (r) =>
                  r.id !== tx.id &&
                  r.business_id === tx.business_id &&
                  r.reference === tx.reference,
              );
              if (dupRef) {
                return Promise.resolve({
                  data: null,
                  error: {
                    code: "23505",
                    message:
                      'duplicate key value violates unique constraint "idx_transactions_business_reference"',
                  },
                });
              }
            }

            remoteRows.set(tx.id, tx);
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
                table,
                ids: filters.ids ?? [],
                businessId: filters.businessId,
              });
              if (!online) {
                return Promise.resolve({
                  data: null,
                  error: { message: "Offline" },
                }).then(onfulfilled);
              }
              for (const id of filters.ids ?? []) {
                remoteRows.delete(id);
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
    tablesAccessed,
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

async function runInIsolatedSyncContext(
  sharedBacking: ReturnType<typeof createInMemoryMmkvStorage>,
  client: SupabaseRemoteClientLike,
  fn: () => Promise<void>,
): Promise<void> {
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

    await fn();
  });
}

describe("transactionProvider$ offline-first Supabase sync", () => {
  beforeEach(() => {
    mapPersistences.delete(ObservablePersistMMKVv4);
    configureMmkvFactory(() => createInMemoryMmkvStorage());
    clearAccounts();
    clearTransactions();
    clearTransactionSourceSms();
    const txPending = getObservablePersistState(transactionProvider$)?.getPendingChanges?.();
    if (txPending) {
      for (const key of Object.keys(txPending)) {
        delete txPending[key];
      }
    }
    initializeDefaultBusinessContext();
    setActiveBusinessContext(
      TEST_AUTH_BUSINESS_ID,
      DEFAULT_PREAUTH_MAIN_BRANCH_ID,
    );
  });

  afterEach(() => {
    clearAccounts();
    clearTransactions();
    clearTransactionSourceSms();
    resetSupabaseRemoteClient();
    mapPersistences.delete(ObservablePersistMMKVv4);
    resetMmkvFactory();
  });

  it("queues offline upsertTransaction and updateTransactionNote, then flushes on reconnect with (business_id, source_fingerprint)", async () => {
    const transport = createTransactionTransport({ initialOnline: false });
    configureSupabaseRemoteClient(transport.client);

    const tx = createTransaction({
      id: "60000000-0000-4000-8000-000000000001",
      business_id: TEST_AUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: "11111111-1111-4111-8111-111111111111",
      bank_id: 1,
      amount: 1250,
      type: "CREDIT",
      reference: "FT26001SYNC1",
      source_fingerprint: "fp-sync-1",
      note: "Initial note",
    });

    upsertTransaction(tx);
    await flushAsync();

    expect(transport.remoteRows.size).toBe(0);
    expect(transactionProvider$.byId[tx.id].peek()?.amount).toBe(1250);
    expect(
      Object.keys(
        getObservablePersistState(transactionProvider$)?.getPendingChanges?.() ??
          {},
      ),
    ).not.toHaveLength(0);

    updateTransactionNote({
      transactionId: tx.id,
      note: "Updated offline note",
    });
    await flushAsync();

    expect(transactionProvider$.byId[tx.id].peek()?.note).toBe(
      "Updated offline note",
    );

    transport.setOnline(true);
    const flushed = await retryPendingRemoteSync(transactionProvider$);
    expect(flushed).toBe(true);

    expect(transport.upsertCalls.at(-1)?.onConflict).toBe(
      "business_id,source_fingerprint",
    );
    const synced = transport.remoteRows.get(tx.id);
    expect(synced?.amount).toBe(1250);
    expect(synced?.note).toBe("Updated offline note");
    expect(
      getObservablePersistState(transactionProvider$)?.getPendingChanges?.(),
    ).toEqual({});
    expect(TRANSACTION_STORAGE_KEY).toBe("authentic_transactions");

    // Colliding (business_id, source_fingerprint) upserts idempotently
    const collidingFp = createTransaction({
      id: "60000000-0000-4000-8000-000000000099",
      business_id: TEST_AUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: "11111111-1111-4111-8111-111111111111",
      bank_id: 1,
      amount: 1500,
      type: "CREDIT",
      reference: "FT26001SYNC1",
      source_fingerprint: "fp-sync-1",
    });
    upsertTransaction(collidingFp);
    await flushAsync();
    expect(transport.remoteRows.size).toBe(1);
    expect(transport.remoteRows.get(collidingFp.id)?.amount).toBe(1500);

    // Delete propagates remotely when online
    deleteTransaction(collidingFp.id);
    await flushAsync();
    expect(transport.deleteCalls).toContainEqual({
      table: "transactions",
      ids: [collidingFp.id],
      businessId: TEST_AUTH_BUSINESS_ID,
    });
    expect(transport.remoteRows.size).toBe(0);
  });

  it("survives a simulated app restart on transactionProvider$ and flushes queued offline transactions on reboot", async () => {
    const sharedBacking = createInMemoryMmkvStorage();
    const transport = createTransactionTransport({ initialOnline: false });

    let offlineTxId = "";

    await runInIsolatedSyncContext(sharedBacking, transport.client, async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const bizRepo = require("../../repositories/business_repository");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const txRepo = require("../../repositories/transaction_repository");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { createTransaction: makeTx } = require("../../models/transaction");

      bizRepo.initializeDefaultBusinessContext();
      bizRepo.setActiveBusinessContext(
        TEST_AUTH_BUSINESS_ID,
        DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      );

      const tx = makeTx({
        id: "70000000-0000-4000-8000-000000000001",
        business_id: TEST_AUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        account_id: "11111111-1111-4111-8111-111111111111",
        bank_id: 1,
        amount: 3300,
        type: "DEBIT",
        reference: "FT26001RESTART",
        source_fingerprint: "fp-restart-1",
      });
      offlineTxId = tx.id;

      txRepo.upsertTransaction(tx);
      await flushAsync();

      expect(transport.remoteRows.size).toBe(0);
      expect(sharedBacking.getString(TRANSACTION_STORAGE_KEY)).toContain(tx.id);
      expect(sharedBacking.getString(`${TRANSACTION_STORAGE_KEY}__m`)).toContain(
        tx.id,
      );
    });

    // Simulate app restart while connectivity is restored
    transport.setOnline(true);

    await runInIsolatedSyncContext(sharedBacking, transport.client, async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const txProvider = require("../transaction_provider");
      await flushAsync();
      await new Promise((r) => setTimeout(r, 50));

      expect(
        txProvider.transactionProvider$.byId[offlineTxId].peek()?.amount,
      ).toBe(3300);
      expect(transport.remoteRows.get(offlineTxId)?.amount).toBe(3300);
    });
  });

  it("resolves idx_transactions_business_reference collisions idempotently when source_fingerprint differs", async () => {
    const existingRemote = createTransaction({
      id: "80000000-0000-4000-8000-000000000001",
      business_id: TEST_AUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: "11111111-1111-4111-8111-111111111111",
      bank_id: 1,
      amount: 500,
      type: "CREDIT",
      reference: "FT26001DUPREF",
      source_fingerprint: "fp-original-1",
      note: "Original",
    });

    const transport = createTransactionTransport({
      initialOnline: true,
      initialRows: [existingRemote],
    });
    configureSupabaseRemoteClient(transport.client);

    // Same (business_id, reference) but different id & source_fingerprint
    const duplicateRefTx = createTransaction({
      id: "80000000-0000-4000-8000-000000000002",
      business_id: TEST_AUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: "11111111-1111-4111-8111-111111111111",
      bank_id: 1,
      amount: 500,
      type: "CREDIT",
      reference: "FT26001DUPREF",
      source_fingerprint: "fp-reparsed-2",
      note: "Reparsed note",
    });

    upsertTransaction(duplicateRefTx);
    await flushAsync();

    // Should have resolved idempotently without leaving pending errors or duplicating rows
    expect(transport.remoteRows.size).toBe(1);
    const stored = Array.from(transport.remoteRows.values())[0];
    expect(stored?.id).toBe(existingRemote.id);
    expect(stored?.reference).toBe("FT26001DUPREF");
    expect(stored?.note).toBe("Reparsed note");
    const localRows = Object.values(transactionProvider$.byId.peek());
    expect(localRows).toHaveLength(1);
    expect(localRows[0]?.id).toBe(existingRemote.id);
    expect(localRows[0]?.note).toBe("Reparsed note");
    expect(transport.deleteCalls).toHaveLength(0);
    expect(
      getObservablePersistState(transactionProvider$)?.error.peek(),
    ).toBeUndefined();
    expect(transport.upsertCalls.length).toBeGreaterThanOrEqual(1);
  });

  it("still flushes transactionProvider$ even if accountProvider$ flush fails in flushPendingRemoteSync", async () => {
    const baseTransport = createTransactionTransport({ initialOnline: false });
    const failingAccountClient: SupabaseRemoteClientLike = {
      from(table: string) {
        const inner = baseTransport.client.from(table);
        if (table !== "accounts") return inner;
        return {
          ...inner,
          upsert() {
            return Promise.resolve({
              data: null,
              error: { message: "Account sync temporary error" },
            });
          },
        };
      },
    };
    configureSupabaseRemoteClient(failingAccountClient);

    recordCashWalletTransaction({
      type: "DEBIT",
      amount: 200,
      note: "Resilient tx",
    });
    await flushAsync();
    expect(baseTransport.remoteRows.size).toBe(0);

    baseTransport.setOnline(true);
    await flushPendingRemoteSync();
    await flushAsync();

    expect(
      baseTransport.upsertCalls.some((c) => c.table === "transactions"),
    ).toBe(true);
    expect(Array.from(baseTransport.remoteRows.values())).toHaveLength(1);
  });

  it("flushes Cash Wallet (bank_id = 100) account before Cash Wallet transaction on reconnect via flushPendingRemoteSync", async () => {
    const transport = createTransactionTransport({ initialOnline: false });
    configureSupabaseRemoteClient(transport.client);

    const cashTx = recordCashWalletTransaction({
      type: "DEBIT",
      amount: 150,
      note: "Supplies",
    });
    await flushAsync();

    expect(cashTx.bank_id).toBe(100);
    expect(transport.remoteRows.size).toBe(0);

    transport.setOnline(true);
    await flushPendingRemoteSync();
    await flushAsync();

    const accountUpsertIdx = transport.upsertCalls.findIndex(
      (c) => c.table === "accounts",
    );
    const txUpsertIdx = transport.upsertCalls.findIndex(
      (c) => c.table === "transactions",
    );
    expect(accountUpsertIdx).toBeGreaterThanOrEqual(0);
    expect(txUpsertIdx).toBeGreaterThan(accountUpsertIdx);
    expect(transport.remoteRows.get(cashTx.id)?.bank_id).toBe(100);
    expect(transport.remoteRows.get(cashTx.id)?.amount).toBe(150);
  });

  it("keeps transaction_source_sms strictly local-only in MMKV v4 and never triggers Supabase network writes", async () => {
    const sharedBacking = createInMemoryMmkvStorage();
    const transport = createTransactionTransport({ initialOnline: true });
    const rawSmsBody = "Dear Customer, your Account 1****4623 has been credited with ETB 2,500.00. Ref: FT26001PRIV";

    await runInIsolatedSyncContext(sharedBacking, transport.client, async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const bizRepo = require("../../repositories/business_repository");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const txRepo = require("../../repositories/transaction_repository");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const smsRepo = require("../../repositories/transaction_source_sms_repository");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const syncSvc = require("../../services/remote_sync_service");

      bizRepo.initializeDefaultBusinessContext();
      bizRepo.setActiveBusinessContext(
        TEST_AUTH_BUSINESS_ID,
        DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      );

      const tx = createTransaction({
        id: "90000000-0000-4000-8000-000000000001",
        business_id: TEST_AUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        account_id: "11111111-1111-4111-8111-111111111111",
        bank_id: 1,
        amount: 2500,
        type: "CREDIT",
        reference: "FT26001PRIV",
        source_fingerprint: "fp-privacy-1",
      });

      txRepo.upsertTransaction(tx);
      smsRepo.saveTransactionSourceSms(
        createTransactionSourceSmsRecord({
          transaction_reference: "FT26001PRIV",
          body: rawSmsBody,
          sender_address: "CBE",
          received_at: "2026-12-19T12:00:00.000Z",
          message_id: "sms-priv-1",
        }),
      );

      await flushAsync();
      await syncSvc.flushPendingRemoteSync();

      expect(transport.remoteRows.get(tx.id)?.reference).toBe("FT26001PRIV");
      expect(transport.tablesAccessed).not.toContain("transaction_source_sms");
      expect(JSON.stringify(transport.upsertCalls)).not.toContain(rawSmsBody);
      expect(
        smsRepo.getTransactionSourceSmsByReference("FT26001PRIV")?.body,
      ).toBe(rawSmsBody);
    });

    // Verify local-only SMS survives restart and still makes zero remote calls
    const accessesBeforeRestart = transport.tablesAccessed.length;
    await runInIsolatedSyncContext(sharedBacking, transport.client, async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const smsRepo = require("../../repositories/transaction_source_sms_repository");
      await flushAsync();

      expect(
        smsRepo.getTransactionSourceSmsByReference("FT26001PRIV")?.body,
      ).toBe(rawSmsBody);
    });

    expect(transport.tablesAccessed.length).toBe(accessesBeforeRestart);
    expect(transport.tablesAccessed).not.toContain("transaction_source_sms");
    expect(getTransactionSourceSmsByReference("FT26001PRIV")).toBeNull();
  });

  it("blocks account_id == null unassigned transactions from remote upload in set() and reconcileMissing() until assigned (ADR 0007)", async () => {
    const sharedBacking = createInMemoryMmkvStorage();
    const transport = createTransactionTransport({ initialOnline: true });

    await runInIsolatedSyncContext(sharedBacking, transport.client, async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const bizRepo = require("../../repositories/business_repository");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const txRepo = require("../../repositories/transaction_repository");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const syncSvc = require("../../services/remote_sync_service");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const txProvider = require("../transaction_provider");

      bizRepo.initializeDefaultBusinessContext();
      bizRepo.setActiveBusinessContext(
        TEST_AUTH_BUSINESS_ID,
        DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      );

      const unassignedTx = createTransaction({
        id: "91000000-0000-4000-8000-000000000001",
        business_id: TEST_AUTH_BUSINESS_ID,
        branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        account_id: null,
        bank_id: 1,
        amount: 750,
        type: "CREDIT",
        reference: "FT-UNASSIGNED-1",
        source_fingerprint: "fp-unassigned-sync-1",
      });

      txRepo.upsertTransaction(unassignedTx);
      await flushAsync();
      await syncSvc.flushPendingRemoteSync();

      expect(transport.remoteRows.has(unassignedTx.id)).toBe(false);
      expect(
        txProvider.transactionProvider$.byId[unassignedTx.id].peek()?.id,
      ).toBe(unassignedTx.id);

      // Once assigned an account_id, it uploads normally
      txRepo.upsertTransaction({
        ...unassignedTx,
        account_id: "11111111-1111-4111-8111-111111111111",
        owner_assignment_source: "manual",
      });
      await flushAsync();
      await syncSvc.flushPendingRemoteSync();

      expect(transport.remoteRows.get(unassignedTx.id)?.account_id).toBe(
        "11111111-1111-4111-8111-111111111111",
      );
    });
  });

  it("prevents get() from retaining cached rows from other business_ids (ADR 0007)", async () => {
    const sharedBacking = createInMemoryMmkvStorage();
    const OTHER_BIZ_ID = "88888888-8888-4888-8888-888888888888";
    const foreignTx = createTransaction({
      id: "92000000-0000-4000-8000-000000000002",
      business_id: OTHER_BIZ_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: "22222222-2222-4222-8222-222222222222",
      bank_id: 1,
      amount: 999,
      type: "DEBIT",
      reference: "FT-FOREIGN-BIZ-B",
      source_fingerprint: "fp-foreign-b",
    });
    const offlineTransport = createTransactionTransport({ initialOnline: false });

    // 1. Seed foreignTx into MMKV under OTHER_BIZ_ID
    await runInIsolatedSyncContext(
      sharedBacking,
      offlineTransport.client,
      async () => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const bizRepo = require("../../repositories/business_repository");
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const txRepo = require("../../repositories/transaction_repository");
        bizRepo.initializeDefaultBusinessContext();
        bizRepo.setActiveBusinessContext(
          OTHER_BIZ_ID,
          DEFAULT_PREAUTH_MAIN_BRANCH_ID,
        );
        txRepo.upsertTransaction(foreignTx);
        await flushAsync();
      },
    );

    // 2. Restart under TEST_AUTH_BUSINESS_ID and hydrate via get()
    const remoteTx = createTransaction({
      id: "92000000-0000-4000-8000-000000000001",
      business_id: TEST_AUTH_BUSINESS_ID,
      branch_id: DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      account_id: "11111111-1111-4111-8111-111111111111",
      bank_id: 1,
      amount: 1200,
      type: "CREDIT",
      reference: "FT-REMOTE-BIZ-A",
      source_fingerprint: "fp-remote-a",
    });
    const transport = createTransactionTransport({
      initialOnline: true,
      initialRows: [remoteTx],
    });

    await runInIsolatedSyncContext(sharedBacking, transport.client, async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { businessProvider$ } = require("../business_provider");
      businessProvider$.activeBusinessId.set(TEST_AUTH_BUSINESS_ID);
      businessProvider$.activeBranchId.set(DEFAULT_PREAUTH_MAIN_BRANCH_ID);
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const txProvider = require("../transaction_provider");
      await flushAsync();

      expect(txProvider.transactionProvider$.byId[remoteTx.id].peek()?.id).toBe(
        remoteTx.id,
      );
      expect(
        txProvider.transactionProvider$.byId[foreignTx.id].peek(),
      ).toBeUndefined();
    });
  });
});
