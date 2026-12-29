import { mapPersistences } from "@legendapp/state/persist";
import {
  createAutoCategoryRule,
  type AutoCategoryRule,
} from "../../models/auto_category_rule";
import {
  deleteAutoCategoryRule,
  upsertAutoCategoryRule,
} from "../../repositories/auto_category_rule_repository";
import {
  initializeDefaultBusinessContext,
  setActiveBusinessContext,
} from "../../repositories/business_repository";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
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
  AUTO_CATEGORY_RULE_STORAGE_KEY,
  autoCategoryRuleProvider$,
  setAutoCategorizationEnabled,
} from "../auto_category_rule_provider";

const TEST_AUTH_BUSINESS_ID = "99999999-9999-4999-8999-999999999999";

function createAutoCategoryRuleTransport(initialOnline = true) {
  let online = initialOnline;
  const remoteRows = new Map<string, AutoCategoryRule>();
  const selectCalls: { column: string; value: unknown }[][] = [];
  const upsertCalls: { rows: AutoCategoryRule[]; onConflict?: string }[] = [];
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
              selectCalls.push(filters);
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
          options?: { onConflict?: string },
        ) {
          const typed = values as AutoCategoryRule[];
          upsertCalls.push({ rows: typed, onConflict: options?.onConflict });
          if (!online) {
            return Promise.resolve({
              data: null,
              error: { message: "Offline" },
            });
          }
          for (const rule of typed) {
            remoteRows.set(rule.id, rule);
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

describe("autoCategoryRuleProvider$ offline-first Supabase sync", () => {
  beforeEach(() => {
    mapPersistences.delete(ObservablePersistMMKVv4);
    configureMmkvFactory(() => createInMemoryMmkvStorage());
    autoCategoryRuleProvider$.byId.set({});
    autoCategoryRuleProvider$.enabled.set(true);
    initializeDefaultBusinessContext();
    setActiveBusinessContext(
      TEST_AUTH_BUSINESS_ID,
      DEFAULT_PREAUTH_MAIN_BRANCH_ID,
    );
  });

  afterEach(() => {
    autoCategoryRuleProvider$.byId.set({});
    autoCategoryRuleProvider$.enabled.set(true);
    resetSupabaseRemoteClient();
    mapPersistences.delete(ObservablePersistMMKVv4);
    resetMmkvFactory();
  });

  it("queues offline rules, flushes idempotently on reconnect, keeps enabled toggle local-only, and propagates deletes", async () => {
    const transport = createAutoCategoryRuleTransport(false);
    configureSupabaseRemoteClient(transport.client);

    const rule = createAutoCategoryRule({
      id: "70000000-0000-4000-8000-000000000001",
      business_id: TEST_AUTH_BUSINESS_ID,
      category_id: "c0000000-0000-4000-8000-000000000004",
      counterparty: "Ethio Telecom",
      flow: "expense",
      is_primary: true,
    });

    upsertAutoCategoryRule(rule);
    await flushAsync();

    expect(transport.remoteRows.size).toBe(0);
    expect(autoCategoryRuleProvider$.byId[rule.id].peek()?.counterparty).toBe(
      "Ethio Telecom",
    );
    expect(
      Object.keys(
        getObservablePersistState(
          autoCategoryRuleProvider$,
        )?.getPendingChanges?.() ?? {},
      ),
    ).not.toHaveLength(0);

    // Reconnect and flush
    transport.setOnline(true);
    const flushed = await retryPendingRemoteSync(autoCategoryRuleProvider$);
    expect(flushed).toBe(true);
    expect(transport.upsertCalls.at(-1)?.onConflict).toBe("id");
    expect(transport.remoteRows.get(rule.id)?.normalized_counterparty).toBe(
      "ethio telecom",
    );
    expect(
      getObservablePersistState(
        autoCategoryRuleProvider$,
      )?.getPendingChanges?.(),
    ).toEqual({});
    expect(AUTO_CATEGORY_RULE_STORAGE_KEY).toBe(
      "authentic_auto_category_rules",
    );

    // Re-upserting the same ID updates idempotently without duplicating rows
    upsertAutoCategoryRule({
      ...rule,
      is_primary: false,
    });
    await flushAsync();
    expect(transport.remoteRows.size).toBe(1);
    expect(transport.remoteRows.get(rule.id)?.is_primary).toBe(false);

    // Local-only `enabled` preference never triggers remote upsert/delete
    const upsertsBeforeToggle = transport.upsertCalls.length;
    setAutoCategorizationEnabled(false);
    await flushAsync();
    expect(autoCategoryRuleProvider$.enabled.peek()).toBe(false);
    expect(transport.upsertCalls.length).toBe(upsertsBeforeToggle);

    // Delete propagates remotely
    deleteAutoCategoryRule(rule.id);
    await flushAsync();
    expect(transport.deleteCalls).toContainEqual({
      ids: [rule.id],
      businessId: TEST_AUTH_BUSINESS_ID,
    });
    expect(transport.remoteRows.size).toBe(0);
  });

  it("survives a simulated app restart and flushes queued offline rules on reboot", async () => {
    const sharedBacking = createInMemoryMmkvStorage();
    const transport = createAutoCategoryRuleTransport(false);
    let offlineRuleId = "";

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
      const ruleRepo = require("../../repositories/auto_category_rule_repository");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { createAutoCategoryRule: makeRule } = require("../../models/auto_category_rule");

      bizRepo.initializeDefaultBusinessContext();
      bizRepo.setActiveBusinessContext(
        TEST_AUTH_BUSINESS_ID,
        DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      );

      const rule = makeRule({
        id: "70000000-0000-4000-8000-000000000099",
        business_id: TEST_AUTH_BUSINESS_ID,
        category_id: "c0000000-0000-4000-8000-000000000001",
        counterparty: "Abyssinia Coffee",
        flow: "income",
      });
      offlineRuleId = rule.id;

      ruleRepo.upsertAutoCategoryRule(rule);
      await flushAsync();

      expect(transport.remoteRows.size).toBe(0);
      expect(sharedBacking.getString(AUTO_CATEGORY_RULE_STORAGE_KEY)).toContain(
        rule.id,
      );
      expect(
        sharedBacking.getString(`${AUTO_CATEGORY_RULE_STORAGE_KEY}__m`),
      ).toContain(rule.id);
    });

    // Simulate app restart with connectivity restored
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
      const bizRepo = require("../../repositories/business_repository");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ruleProvider = require("../auto_category_rule_provider");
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
        ruleProvider.autoCategoryRuleProvider$.byId[offlineRuleId].peek()
          ?.counterparty,
      ).toBe("Abyssinia Coffee");
      expect(
        pluginMod
          .getObservablePersistState(ruleProvider.autoCategoryRuleProvider$)
          ?.getPendingChanges?.(),
      ).toEqual({});
      expect(transport.remoteRows.size).toBe(1);
      expect(transport.remoteRows.get(offlineRuleId)?.counterparty).toBe(
        "Abyssinia Coffee",
      );
      expect(transport.selectCalls).toContainEqual([
        { column: "business_id", value: TEST_AUTH_BUSINESS_ID },
      ]);
    });
  });
});
