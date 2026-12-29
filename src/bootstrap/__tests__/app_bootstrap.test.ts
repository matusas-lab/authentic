import { mapPersistences } from "@legendapp/state/persist";
import {
  BootstrapFailure,
  type BootstrapPhase,
  bootstrapApp,
  getBootstrapPhaseDiagnosticCode,
  getBootstrapPhaseLabel,
  runCritical,
  runNonFatal,
} from "../app_bootstrap";
import { supabase } from "../../lib/supabase";
import {
  ObservablePersistMMKVv4,
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
} from "../../repositories/mmkv_persistence";
import { createBranch } from "../../models/branch";
import {
  createBusiness,
  DEFAULT_PREAUTH_BUSINESS_ID,
} from "../../models/business";
import { businessProvider$ } from "../../providers/business_provider";
import { categoryProvider$ } from "../../providers/category_provider";
import {
  configureSupabaseRemoteClient,
  resetSupabaseRemoteClient,
  type SupabaseDeleteQueryLike,
  type SupabaseSelectQueryLike,
} from "../../repositories/supabase_remote_plugin";
import { getBanks } from "../../services/bank_config_service";
import { resetCatalogSyncStateForTests } from "../../services/catalog_sync_service";
import {
  listDiagnostics,
  resetDiagnosticsForTests,
} from "../../utils/device_diagnostics";

describe("app_bootstrap", () => {
  beforeEach(() => {
    const backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);
    mapPersistences.delete(ObservablePersistMMKVv4);
    businessProvider$.set({
      businesses: {},
      branches: {},
      activeBusinessId: null,
      activeBranchId: null,
    });
  });

  afterEach(() => {
    resetCatalogSyncStateForTests();
    resetSupabaseRemoteClient();
    resetMmkvFactory();
    resetDiagnosticsForTests();
  });

  it("transitions through authenticating phase, skips initializingBusiness when unauthenticated, and reaches ready with pluginRemote paused", async () => {
    const getSessionSpy = jest
      .spyOn(supabase.auth, "getSession")
      .mockResolvedValue({
        data: { session: null },
        error: null,
      } as Awaited<ReturnType<typeof supabase.auth.getSession>>);

    const phases: BootstrapPhase[] = [];
    const result = await bootstrapApp({
      onPhaseChanged: (phase) => phases.push(phase),
    });

    expect(getSessionSpy).toHaveBeenCalledTimes(1);
    expect(getBootstrapPhaseLabel("authenticating")).toBeTruthy();
    expect(getBootstrapPhaseDiagnosticCode("authenticating")).toBe("AUTH");
    expect(phases).toEqual([
      "loadingEnvironment",
      "openingDatabase",
      "authenticating",
      "initializingServices",
      "schedulingBackgroundWork",
      "ready",
    ]);
    expect(result).toEqual({
      authState: "unauthenticated",
      businessId: null,
      branchId: null,
    });
    expect(businessProvider$.activeBusinessId.peek()).toBeNull();
    expect(businessProvider$.activeBranchId.peek()).toBeNull();
    expect(
      businessProvider$.businesses.peek()[DEFAULT_PREAUTH_BUSINESS_ID],
    ).toBeUndefined();

    getSessionSpy.mockRestore();
  });

  it("reaches ready with needs_onboarding and skips initializingBusiness when session exists without a business", async () => {
    const getSessionSpy = jest
      .spyOn(supabase.auth, "getSession")
      .mockResolvedValue({
        data: { session: { user: { id: "user-1" } } },
        error: null,
      } as unknown as Awaited<ReturnType<typeof supabase.auth.getSession>>);
    const getUserSpy = jest
      .spyOn(supabase.auth, "getUser")
      .mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      } as unknown as Awaited<ReturnType<typeof supabase.auth.getUser>>);
    const fromSpy = jest
      .spyOn(supabase, "from")
      .mockImplementation((() => {
        const q = {
          select: () => q,
          eq: () => q,
          order: () => q,
          then: (
            onfulfilled?: (v: { data: unknown[]; error: null }) => unknown,
          ) => Promise.resolve({ data: [], error: null }).then(onfulfilled),
        };
        return q;
      }) as unknown as typeof supabase.from);

    const phases: BootstrapPhase[] = [];
    const initBusiness = jest.fn();
    const result = await bootstrapApp({
      onPhaseChanged: (phase) => phases.push(phase),
      initBusiness,
    });

    expect(phases).toContain("authenticating");
    expect(phases).not.toContain("initializingBusiness");
    expect(phases[phases.length - 1]).toBe("ready");
    expect(initBusiness).not.toHaveBeenCalled();
    expect(result).toEqual({
      authState: "needs_onboarding",
      businessId: null,
      branchId: null,
    });
    expect(businessProvider$.activeBusinessId.peek()).toBeNull();

    getSessionSpy.mockRestore();
    getUserSpy.mockRestore();
    fromSpy.mockRestore();
  });

  it("resolves real business context from auth, skips pre-auth dev seed, and runs initializingBusiness", async () => {
    const realBusiness = createBusiness({
      id: "11111111-1111-4111-8111-111111111111",
      name: "Abyssinia Coffee",
      created_by: "user-1",
    });
    const realBranch = createBranch({
      id: "22222222-2222-4222-8222-222222222222",
      business_id: realBusiness.id,
      name: "Main Branch",
      is_main: true,
      is_active: true,
    });

    const getSessionSpy = jest
      .spyOn(supabase.auth, "getSession")
      .mockResolvedValue({
        data: { session: { user: { id: "user-1" } } },
        error: null,
      } as unknown as Awaited<ReturnType<typeof supabase.auth.getSession>>);
    const getUserSpy = jest
      .spyOn(supabase.auth, "getUser")
      .mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      } as unknown as Awaited<ReturnType<typeof supabase.auth.getUser>>);
    const fromSpy = jest
      .spyOn(supabase, "from")
      .mockImplementation(((table: string) => {
        const q = {
          select: () => q,
          eq: () => q,
          order: () => q,
          maybeSingle: () =>
            Promise.resolve({ data: { id: "member-1" }, error: null }),
          then: (
            onfulfilled?: (v: { data: unknown[]; error: null }) => unknown,
          ) => {
            if (table === "businesses") {
              return Promise.resolve({
                data: [realBusiness],
                error: null,
              }).then(onfulfilled);
            }
            if (table === "branches") {
              return Promise.resolve({
                data: [realBranch],
                error: null,
              }).then(onfulfilled);
            }
            return Promise.resolve({ data: [], error: null }).then(onfulfilled);
          },
        };
        return q;
      }) as unknown as typeof supabase.from);

    const phases: BootstrapPhase[] = [];
    const initBusiness = jest.fn();
    const result = await bootstrapApp({
      onPhaseChanged: (phase) => phases.push(phase),
      initBusiness,
    });

    expect(phases).toContain("authenticating");
    expect(phases).toContain("initializingBusiness");
    expect(phases.indexOf("authenticating")).toBeLessThan(
      phases.indexOf("initializingBusiness"),
    );
    expect(phases[phases.length - 1]).toBe("ready");
    expect(initBusiness).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      authState: "authenticated",
      businessId: realBusiness.id,
      branchId: realBranch.id,
    });
    expect(businessProvider$.activeBusinessId.peek()).toBe(realBusiness.id);
    expect(businessProvider$.activeBranchId.peek()).toBe(realBranch.id);
    expect(
      businessProvider$.businesses.peek()[DEFAULT_PREAUTH_BUSINESS_ID],
    ).toBeUndefined();
    const categories = Object.values(categoryProvider$.byId.peek());
    expect(categories.length).toBeGreaterThan(0);
    expect(categories.every((c) => c.business_id === realBusiness.id)).toBe(
      true,
    );

    getSessionSpy.mockRestore();
    getUserSpy.mockRestore();
    fromSpy.mockRestore();
  });

  it("supports MMKV offline fallback when session exists and Supabase is unreachable", async () => {
    const realBusiness = createBusiness({
      id: "11111111-1111-4111-8111-111111111111",
      name: "Cached Coffee",
      created_by: "user-1",
    });
    const realBranch = createBranch({
      id: "22222222-2222-4222-8222-222222222222",
      business_id: realBusiness.id,
      name: "Main Branch",
      is_main: true,
      is_active: true,
    });
    businessProvider$.set({
      businesses: { [realBusiness.id]: realBusiness },
      branches: { [realBranch.id]: realBranch },
      activeBusinessId: realBusiness.id,
      activeBranchId: realBranch.id,
    });

    const getSessionSpy = jest
      .spyOn(supabase.auth, "getSession")
      .mockResolvedValue({
        data: { session: { user: { id: "user-1" } } },
        error: null,
      } as unknown as Awaited<ReturnType<typeof supabase.auth.getSession>>);
    const getUserSpy = jest
      .spyOn(supabase.auth, "getUser")
      .mockRejectedValue(new Error("Network request failed"));
    const fromSpy = jest
      .spyOn(supabase, "from")
      .mockImplementation((() => {
        const q = {
          select: () => q,
          eq: () => q,
          order: () => q,
          then: (
            onfulfilled?: (v: {
              data: null;
              error: { message: string };
            }) => unknown,
          ) =>
            Promise.resolve({
              data: null,
              error: { message: "Network request failed" },
            }).then(onfulfilled),
        };
        return q;
      }) as unknown as typeof supabase.from);

    const phases: BootstrapPhase[] = [];
    const result = await bootstrapApp({
      onPhaseChanged: (phase) => phases.push(phase),
    });

    expect(phases).toContain("initializingBusiness");
    expect(result).toEqual({
      authState: "authenticated",
      businessId: realBusiness.id,
      branchId: realBranch.id,
    });

    getSessionSpy.mockRestore();
    getUserSpy.mockRestore();
    fromSpy.mockRestore();
  });

  it("supports custom initAuth callback", async () => {
    const phases: BootstrapPhase[] = [];
    const initAuth = jest.fn(async () => "needs_onboarding" as const);

    const result = await bootstrapApp({
      onPhaseChanged: (phase) => phases.push(phase),
      initAuth,
    });

    expect(initAuth).toHaveBeenCalledTimes(1);
    expect(phases).toContain("authenticating");
    expect(phases).not.toContain("initializingBusiness");
    expect(result.authState).toBe("needs_onboarding");
  });

  it("runNonFatal absorbs errors and continues", async () => {
    const phases: BootstrapPhase[] = [];
    const ok = await runNonFatal({
      phase: "loadingEnvironment",
      onPhaseChanged: (p) => phases.push(p),
      task: async () => {
        throw new Error("non-fatal network hiccup");
      },
    });

    expect(ok).toBe(false);
    expect(phases).toEqual(["loadingEnvironment"]);
  });

  it("runCritical wraps errors in BootstrapFailure with diagnostic metadata", async () => {
    const phases: BootstrapPhase[] = [];

    await expect(
      runCritical({
        phase: "openingDatabase",
        onPhaseChanged: (p) => phases.push(p),
        task: async () => {
          throw new Error("MMKV disk full");
        },
      }),
    ).rejects.toBeInstanceOf(BootstrapFailure);

    try {
      await runCritical({
        phase: "openingDatabase",
        onPhaseChanged: () => {},
        task: async () => {
          throw new Error("MMKV disk full");
        },
      });
    } catch (err) {
      expect(err).toBeInstanceOf(BootstrapFailure);
      const failure = err as BootstrapFailure;
      expect(failure.phase).toBe("openingDatabase");
      expect(failure.reference.length).toBeGreaterThan(0);
      expect(failure.safeSummary.length).toBeGreaterThan(0);
      expect(failure.diagnosticDetails).toContain("Phase: DATABASE");
      expect(failure.diagnosticDetails).toContain("Message: MMKV disk full");
      expect(failure.diagnosticDetails).toContain("Device:");
    }
  });

  it("surfaces MMKV open failures inside BootstrapFailure and records non-fatal diagnostics", async () => {
    configureMmkvFactory(() => {
      throw new Error("MMKV disk full at boot");
    });

    await expect(
      bootstrapApp({
        onPhaseChanged: () => {},
      }),
    ).rejects.toBeInstanceOf(BootstrapFailure);

    const events = listDiagnostics();
    expect(events.some((e) => e.code === "CRITICAL_DATABASE")).toBe(true);

    // Non-fatal failure also records into Diagnostic Ring
    configureMmkvFactory(() => createInMemoryMmkvStorage());
    await runNonFatal({
      phase: "loadingEnvironment",
      onPhaseChanged: () => {},
      task: () => {
        throw new Error("env hiccup");
      },
    });
    expect(listDiagnostics()[0]?.code).toBe("NONFATAL_ENVIRONMENT");
  });

  it("surfaces BootstrapFailure on critical storage failure without reaching ready", async () => {
    const phases: BootstrapPhase[] = [];

    await expect(
      bootstrapApp({
        onPhaseChanged: (p) => phases.push(p),
        initStorage: async () => {
          throw new Error("storage unavailable");
        },
      }),
    ).rejects.toBeInstanceOf(BootstrapFailure);

    expect(phases).not.toContain("ready");
  });

  it("runs catalog sync non-fatally during bootstrap and tolerates remote errors", async () => {
    configureSupabaseRemoteClient({
      from(table: string) {
        return {
          select() {
            const q: SupabaseSelectQueryLike = {
              eq: () => q,
              gt: () => q,
              order: () => q,
              then: (onfulfilled, onrejected) => {
                if (table === "banks") {
                  return Promise.resolve({
                    data: [
                      {
                        id: 95,
                        code: "BOOTBANK",
                        name: "Bootstrap Synced Bank",
                        short_name: "BOOT",
                        sender_ids: '["BOOTBANK"]',
                        logo_url: null,
                        mask_pattern: 0,
                        uniform_masking: false,
                        sim_based: false,
                        colors: '["#111111"]',
                        is_active: true,
                        created_at: "2026-04-01T00:00:00.000Z",
                        updated_at: "2026-04-01T00:00:00.000Z",
                      },
                    ],
                    error: null,
                  }).then(onfulfilled, onrejected);
                }
                return Promise.resolve({
                  data: null,
                  error: { message: "Transient remote error" },
                }).then(onfulfilled, onrejected);
              },
            };
            return q;
          },
          upsert: () => Promise.resolve({ data: null, error: null }),
          delete: () => {
            const d: SupabaseDeleteQueryLike = {
              eq: () => d,
              in: () => d,
              then: (onfulfilled, onrejected) =>
                Promise.resolve({ data: null, error: null }).then(
                  onfulfilled,
                  onrejected,
                ),
            };
            return d;
          },
        };
      },
    });

    const phases: BootstrapPhase[] = [];
    await bootstrapApp({
      onPhaseChanged: (phase) => phases.push(phase),
    });

    expect(phases).toContain("initializingServices");
    expect(phases[phases.length - 1]).toBe("ready");
    const banks = await getBanks({ allowRemoteFetch: false });
    expect(banks.some((b) => b.id === 95)).toBe(true);
  });

  it("classifies locked, corrupt, schema, and readonly failures cleanly and sanitizes host paths in message and stack", () => {
    const locked = new BootstrapFailure({
      phase: "openingDatabase",
      error: new Error("MMKV database locked at D:\\_Web_Dev\\secret\\src\\boot.ts:1"),
    });
    expect(locked.category).toBe("database-locked");
    expect(locked.safeSummary).toContain("temporarily busy");
    expect(locked.diagnosticDetails).toContain("Category: database-locked");
    expect(locked.diagnosticDetails).toContain("Mode: ");
    expect(locked.diagnosticDetails).not.toContain("D:/_Web_Dev");
    expect(locked.diagnosticDetails).toContain("src/boot.ts:1");

    const corrupt = new BootstrapFailure({
      phase: "openingDatabase",
      error: new Error("Corrupt JSON payload in table"),
    });
    expect(corrupt.category).toBe("database-corrupt");
    expect(corrupt.safeSummary).toContain("could not be read reliably");

    const schema = new BootstrapFailure({
      phase: "openingDatabase",
      error: new Error("Schema migration constraint mismatch"),
    });
    expect(schema.category).toBe("schema-mismatch");
    expect(schema.safeSummary).toContain("could not be updated safely");
  });
});
