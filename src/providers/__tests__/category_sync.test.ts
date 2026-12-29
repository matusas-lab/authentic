import { mapPersistences } from "@legendapp/state/persist";
import {
  BUILTIN_CATEGORY_SEEDS,
  createCategory,
  type Category,
} from "../../models/category";
import {
  initializeDefaultBusinessContext,
  setActiveBusinessContext,
} from "../../repositories/business_repository";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
import {
  clearCategories,
  deactivateCategory,
  ensureDefaultCategories,
  saveCategoryFromForm,
  upsertCategory,
} from "../../repositories/category_repository";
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
  CATEGORY_STORAGE_KEY,
  categoryProvider$,
} from "../category_provider";

const TEST_AUTH_BUSINESS_ID = "99999999-9999-4999-8999-999999999999";

function createCategoryTransport(initialOnline = true) {
  let online = initialOnline;
  const remoteRows = new Map<string, Category>();
  const selectCalls: { column: string; value: unknown }[][] = [];
  const upsertCalls: { rows: Category[]; onConflict?: string }[] = [];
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
          const typed = values as Category[];
          upsertCalls.push({ rows: typed, onConflict: options?.onConflict });
          if (!online) {
            return Promise.resolve({
              data: null,
              error: { message: "Offline" },
            });
          }
          for (const cat of typed) {
            const dup = Array.from(remoteRows.values()).find(
              (r) =>
                r.id !== cat.id &&
                r.business_id === cat.business_id &&
                r.name === cat.name &&
                r.flow === cat.flow,
            );
            if (dup && options?.onConflict === "id") {
              return Promise.resolve({
                data: null,
                error: {
                  code: "23505",
                  message:
                    'duplicate key value violates unique constraint "uq_categories_business_name_flow"',
                },
              });
            }
            remoteRows.set(cat.id, cat);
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

describe("categoryProvider$ offline-first Supabase sync", () => {
  beforeEach(() => {
    mapPersistences.delete(ObservablePersistMMKVv4);
    configureMmkvFactory(() => createInMemoryMmkvStorage());
    clearCategories();
    initializeDefaultBusinessContext();
    setActiveBusinessContext(
      TEST_AUTH_BUSINESS_ID,
      DEFAULT_PREAUTH_MAIN_BRANCH_ID,
    );
  });

  afterEach(() => {
    clearCategories();
    resetSupabaseRemoteClient();
    mapPersistences.delete(ObservablePersistMMKVv4);
    resetMmkvFactory();
  });

  it("queues offline category create/update/deactivate, flushes on reconnect, and resolves (business_id, name, flow) collisions idempotently", async () => {
    const transport = createCategoryTransport(false);
    configureSupabaseRemoteClient(transport.client);

    const created = saveCategoryFromForm({
      businessId: TEST_AUTH_BUSINESS_ID,
      values: {
        name: "Packaging",
        flow: "expense",
        type: "essential",
        recurring: false,
        is_cogs: true,
        is_tax_deductible: true,
        description: "Boxes and tape",
        icon_key: "box",
        color_key: "blue",
      },
    });
    await flushAsync();

    expect(transport.remoteRows.size).toBe(0);
    expect(categoryProvider$.byId[created.id].peek()?.name).toBe("Packaging");
    expect(
      Object.keys(
        getObservablePersistState(categoryProvider$)?.getPendingChanges?.() ??
          {},
      ),
    ).not.toHaveLength(0);

    // Rename offline while keeping the same ID
    saveCategoryFromForm({
      existing: created,
      businessId: TEST_AUTH_BUSINESS_ID,
      values: {
        name: "Shipping & Packaging",
        flow: "expense",
        type: "essential",
        recurring: false,
        is_cogs: true,
        is_tax_deductible: true,
        description: "Boxes, tape, and courier fees",
        icon_key: "box",
        color_key: "blue",
      },
    });
    deactivateCategory(created.id);
    await flushAsync();

    // Reconnect and flush queued mutations
    transport.setOnline(true);
    const flushed = await retryPendingRemoteSync(categoryProvider$);
    expect(flushed).toBe(true);
    expect(transport.upsertCalls.at(-1)?.onConflict).toBe("id");

    const synced = transport.remoteRows.get(created.id);
    expect(synced?.name).toBe("Shipping & Packaging");
    expect(synced?.is_active).toBe(false);
    expect(
      getObservablePersistState(categoryProvider$)?.getPendingChanges?.(),
    ).toEqual({});
    expect(CATEGORY_STORAGE_KEY).toBe("authentic_categories");

    // Re-upserting the same ID online updates idempotently without duplicating rows
    upsertCategory({
      ...synced!,
      description: "Updated online",
    });
    await flushAsync();
    expect(transport.remoteRows.get(created.id)?.description).toBe(
      "Updated online",
    );
    expect(transport.remoteRows.size).toBe(1);

    // Pre-existing remote row with colliding (business_id, name, flow) and different ID
    const remoteExisting = createCategory({
      id: "00000000-0000-0000-0000-000000000012",
      business_id: TEST_AUTH_BUSINESS_ID,
      name: "Other Income",
      flow: "income",
      is_builtin: true,
      builtin_key: "income_other",
    });
    transport.remoteRows.set(remoteExisting.id, remoteExisting);

    const localCollision = createCategory({
      id: "c0000000-0000-4000-8000-000000000003",
      business_id: TEST_AUTH_BUSINESS_ID,
      name: "Other Income",
      flow: "income",
      is_builtin: true,
      builtin_key: "other_income",
    });
    upsertCategory(localCollision);
    await flushAsync();
    await new Promise((r) => setTimeout(r, 30));

    // Secondary conflict fallback reuses remote ID without duplicating rows
    expect(
      Array.from(transport.remoteRows.values()).filter(
        (r) => r.name === "Other Income" && r.flow === "income",
      ),
    ).toHaveLength(1);
    expect(transport.remoteRows.get(remoteExisting.id)?.builtin_key).toBe(
      "other_income",
    );
    expect(categoryProvider$.byId[remoteExisting.id].peek()?.id).toBe(
      remoteExisting.id,
    );
    expect(categoryProvider$.byId[localCollision.id].peek()).toBeUndefined();
  });

  it("survives a simulated app restart and flushes queued offline categories on reboot", async () => {
    const sharedBacking = createInMemoryMmkvStorage();
    const transport = createCategoryTransport(false);
    let offlineCategoryId = "";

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
      const catRepo = require("../../repositories/category_repository");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { createCategory: makeCategory } = require("../../models/category");

      bizRepo.initializeDefaultBusinessContext();
      bizRepo.setActiveBusinessContext(
        TEST_AUTH_BUSINESS_ID,
        DEFAULT_PREAUTH_MAIN_BRANCH_ID,
      );

      const cat = makeCategory({
        id: "60000000-0000-4000-8000-000000000001",
        business_id: TEST_AUTH_BUSINESS_ID,
        name: "Offline Fuel",
        flow: "expense",
        essential: true,
      });
      offlineCategoryId = cat.id;

      catRepo.upsertCategory(cat);
      await flushAsync();

      expect(transport.remoteRows.size).toBe(0);
      expect(sharedBacking.getString(CATEGORY_STORAGE_KEY)).toContain(cat.id);
      expect(sharedBacking.getString(`${CATEGORY_STORAGE_KEY}__m`)).toContain(
        cat.id,
      );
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
      const catProvider = require("../category_provider");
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
        catProvider.categoryProvider$.byId[offlineCategoryId].peek()?.name,
      ).toBe("Offline Fuel");
      expect(
        pluginMod
          .getObservablePersistState(catProvider.categoryProvider$)
          ?.getPendingChanges?.(),
      ).toEqual({});
      expect(transport.remoteRows.size).toBe(1);
      expect(transport.remoteRows.get(offlineCategoryId)?.name).toBe(
        "Offline Fuel",
      );
      expect(transport.selectCalls).toContainEqual([
        { column: "business_id", value: TEST_AUTH_BUSINESS_ID },
      ]);
    });
  });

  it("queues and syncs built-in categories seeded by ensureDefaultCategories on a fresh install", async () => {
    const transport = createCategoryTransport(false);
    configureSupabaseRemoteClient(transport.client);

    ensureDefaultCategories(TEST_AUTH_BUSINESS_ID);
    await flushAsync();

    expect(transport.remoteRows.size).toBe(0);

    transport.setOnline(true);
    await retryPendingRemoteSync(categoryProvider$);

    expect(transport.remoteRows.size).toBe(BUILTIN_CATEGORY_SEEDS.length);
    expect(transport.remoteRows.get(BUILTIN_CATEGORY_SEEDS[0]!.id)?.name).toBe(
      BUILTIN_CATEGORY_SEEDS[0]!.name,
    );
  });

  it("syncs built-in categories to Supabase when bootstrapApp runs before startRemoteSyncListener on fresh MMKV", async () => {
    const sharedBacking = createInMemoryMmkvStorage();
    const transport = createCategoryTransport(true);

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

      // Import bootstrapApp first (mirrors src/app/_layout.tsx), which initializes categoryProvider$ BEFORE business context
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const bizRepo = require("../../repositories/business_repository");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { bootstrapApp } = require("../../bootstrap/app_bootstrap");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { flushPendingRemoteSync } = require("../../services/remote_sync_service");

      await bootstrapApp({
        onPhaseChanged: () => {},
        initAuth: () => {
          bizRepo.setActiveBusinessContext(
            TEST_AUTH_BUSINESS_ID,
            DEFAULT_PREAUTH_MAIN_BRANCH_ID,
          );
          return "authenticated";
        },
      });
      await flushPendingRemoteSync();
      await flushAsync();
    });

    expect(transport.remoteRows.size).toBe(BUILTIN_CATEGORY_SEEDS.length);
  });

  it("reconciles pre-existing local MMKV categories to Supabase when remote categories table is empty", async () => {
    const sharedBacking = createInMemoryMmkvStorage();
    const seededById: Record<string, Category> = {};
    for (const seed of BUILTIN_CATEGORY_SEEDS) {
      seededById[seed.id] = createCategory({
        id: seed.id,
        business_id: TEST_AUTH_BUSINESS_ID,
        name: seed.name,
        flow: seed.flow,
        essential: seed.essential,
        is_builtin: true,
        builtin_key: seed.builtin_key,
        is_cogs: seed.is_cogs ?? false,
        recurring: seed.recurring ?? false,
      });
    }
    sharedBacking.set(
      CATEGORY_STORAGE_KEY,
      JSON.stringify({ byId: seededById }),
    );
    sharedBacking.set(`${CATEGORY_STORAGE_KEY}__m`, JSON.stringify({}));

    const transport = createCategoryTransport(true);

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
      const { bootstrapApp } = require("../../bootstrap/app_bootstrap");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { flushPendingRemoteSync } = require("../../services/remote_sync_service");

      await bootstrapApp({
        onPhaseChanged: () => {},
        initAuth: () => {
          bizRepo.setActiveBusinessContext(
            TEST_AUTH_BUSINESS_ID,
            DEFAULT_PREAUTH_MAIN_BRANCH_ID,
          );
          return "authenticated";
        },
      });
      await flushPendingRemoteSync();
      await flushAsync();
    });

    expect(transport.remoteRows.size).toBe(BUILTIN_CATEGORY_SEEDS.length);
  });
});
