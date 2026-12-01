import { mapPersistences } from "@legendapp/state/persist";
import {
  BootstrapFailure,
  type BootstrapPhase,
  bootstrapApp,
  runCritical,
  runNonFatal,
} from "../app_bootstrap";
import {
  ObservablePersistMMKVv4,
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
} from "../../repositories/mmkv_persistence";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../../models/business";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
import { businessProvider$ } from "../../providers/business_provider";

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
    resetMmkvFactory();
  });

  it("transitions through BootstrapPhase states and seeds pre-auth Business and Main Branch", async () => {
    const phases: BootstrapPhase[] = [];

    await bootstrapApp({
      onPhaseChanged: (phase) => phases.push(phase),
    });

    expect(phases[0]).toBe("loadingEnvironment");
    expect(phases).toContain("openingDatabase");
    expect(phases).toContain("initializingBusiness");
    expect(phases[phases.length - 1]).toBe("ready");

    expect(businessProvider$.activeBusinessId.peek()).toBe(
      DEFAULT_PREAUTH_BUSINESS_ID,
    );
    expect(businessProvider$.activeBranchId.peek()).toBe(
      DEFAULT_PREAUTH_MAIN_BRANCH_ID,
    );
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
    }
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
});
