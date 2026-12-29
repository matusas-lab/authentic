import { supabase } from "@/lib/supabase";
import { configureObservablePersistence } from "@legendapp/state/persist";
import { businessProvider$ } from "../providers/business_provider";
import { clearPreauthDevSeedData } from "../repositories/business_repository";
import { ensureDefaultCategories } from "../repositories/category_repository";
import {
  ObservablePersistMMKVv4,
  verifyCoreStorageReady,
} from "../repositories/mmkv_persistence";
import { isRealAuthenticatedBusinessId } from "../repositories/supabase_remote_plugin";
import {
  businessContextBridgeState$,
  restoreActiveBusinessContext,
} from "../services/business_context_bridge";
import { syncCatalogs } from "../services/catalog_sync_service";
import {
  formatStartupDiagnosticReport,
  recordDiagnostic,
} from "../utils/device_diagnostics";

export type BootstrapPhase =
  | "preparing"
  | "loadingEnvironment"
  | "openingDatabase"
  | "authenticating"
  | "initializingBusiness"
  | "initializingServices"
  | "schedulingBackgroundWork"
  | "ready";

export type BootstrapAuthStatus =
  | "unauthenticated"
  | "needs_onboarding"
  | "authenticated"
  | "offline_no_cache";

export interface BootstrapResult {
  authState: BootstrapAuthStatus;
  businessId: string | null;
  branchId: string | null;
}

const PHASE_LABELS: Record<BootstrapPhase, string> = {
  preparing: "Preparing your finances...",
  loadingEnvironment: "Loading your settings...",
  openingDatabase: "Updating your finances...",
  authenticating: "Checking your account...",
  initializingBusiness: "Preparing your business...",
  initializingServices: "Starting Authentic...",
  schedulingBackgroundWork: "Finishing up...",
  ready: "Ready",
};

const PHASE_DIAGNOSTIC_CODES: Record<BootstrapPhase, string> = {
  preparing: "PREPARE",
  loadingEnvironment: "ENVIRONMENT",
  openingDatabase: "DATABASE",
  authenticating: "AUTH",
  initializingBusiness: "BUSINESS",
  initializingServices: "SERVICES",
  schedulingBackgroundWork: "SCHEDULERS",
  ready: "READY",
};

export function getBootstrapPhaseLabel(phase: BootstrapPhase): string {
  return PHASE_LABELS[phase];
}

export function getBootstrapPhaseDiagnosticCode(phase: BootstrapPhase): string {
  return PHASE_DIAGNOSTIC_CODES[phase];
}

export type BootstrapFailureCategory =
  | "storage-full"
  | "database-locked"
  | "schema-mismatch"
  | "database-corrupt"
  | "read-only"
  | "plugin-unavailable"
  | "unknown";

const BOOTSTRAP_SUMMARY_BY_CATEGORY: Record<BootstrapFailureCategory, string> =
  {
    "storage-full":
      "There may not be enough free storage to finish updating the local database.",
    "database-locked":
      "The local database is temporarily busy. Closing other Authentic tasks and retrying may help.",
    "schema-mismatch":
      "The local database structure could not be updated safely.",
    "database-corrupt": "The local database could not be read reliably.",
    "read-only": "Authentic could not write the update to local storage.",
    "plugin-unavailable": "A required device storage service was unavailable.",
    unknown: "Authentic could not finish preparing local storage.",
  };

const BOOTSTRAP_CATEGORY_RULES: readonly {
  readonly category: BootstrapFailureCategory;
  readonly tokens: readonly string[];
}[] = [
  { category: "storage-full", tokens: ["full", "space", "enospc"] },
  { category: "database-locked", tokens: ["locked", "busy"] },
  {
    category: "schema-mismatch",
    tokens: ["schema", "no such table", "duplicate column", "constraint"],
  },
  {
    category: "database-corrupt",
    tokens: ["corrupt", "json", "unexpected end", "notadb"],
  },
  { category: "read-only", tokens: ["read-only", "readonly"] },
  {
    category: "plugin-unavailable",
    tokens: ["unavailable", "missing", "plugin"],
  },
];

function classifyBootstrapError(error: unknown): BootstrapFailureCategory {
  const msg =
    error instanceof Error
      ? error.message.toLowerCase()
      : String(error).toLowerCase();
  for (const rule of BOOTSTRAP_CATEGORY_RULES) {
    if (rule.tokens.some((token) => msg.includes(token))) {
      return rule.category;
    }
  }
  return "unknown";
}

export class BootstrapFailure extends Error {
  readonly phase: BootstrapPhase;
  readonly error: unknown;
  readonly occurredAt: Date;
  readonly reference: string;

  constructor(params: { phase: BootstrapPhase; error: unknown }) {
    const message =
      params.error instanceof Error
        ? params.error.message
        : String(params.error);
    super(`Bootstrap failed at ${params.phase}: ${message}`);
    this.name = "BootstrapFailure";
    this.phase = params.phase;
    this.error = params.error;
    this.occurredAt = new Date();
    this.reference = this.occurredAt.getTime().toString(36).toUpperCase();
  }

  get category(): BootstrapFailureCategory {
    return classifyBootstrapError(this.error);
  }

  get safeSummary(): string {
    return BOOTSTRAP_SUMMARY_BY_CATEGORY[this.category];
  }

  get diagnosticDetails(): string {
    return formatStartupDiagnosticReport({
      reference: this.reference,
      occurredAt: this.occurredAt,
      phaseCode: getBootstrapPhaseDiagnosticCode(this.phase),
      category: this.category,
      error: this.error,
    });
  }
}

export async function runCritical(params: {
  phase: BootstrapPhase;
  onPhaseChanged: (phase: BootstrapPhase) => void;
  task: () => Promise<void> | void;
}): Promise<void> {
  params.onPhaseChanged(params.phase);
  try {
    await params.task();
  } catch (error) {
    const wrapped =
      error instanceof BootstrapFailure
        ? error
        : new BootstrapFailure({ phase: params.phase, error });
    recordDiagnostic({
      category: "bootstrap",
      severity: "error",
      code: `CRITICAL_${getBootstrapPhaseDiagnosticCode(params.phase)}`,
      error: wrapped.error,
      context: {
        phase: params.phase,
        reference: wrapped.reference,
      },
    });
    throw wrapped;
  }
}

export async function runNonFatal(params: {
  phase: BootstrapPhase;
  onPhaseChanged: (phase: BootstrapPhase) => void;
  task: () => Promise<void> | void;
  timeoutMs?: number;
}): Promise<boolean> {
  params.onPhaseChanged(params.phase);
  const timeoutMs = params.timeoutMs ?? 10_000;
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    await Promise.race([
      Promise.resolve().then(() => params.task()),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(`Non-fatal bootstrap step timed out (${timeoutMs}ms)`),
            ),
          timeoutMs,
        );
      }),
    ]);
    return true;
  } catch (error) {
    const errorType = error instanceof Error ? error.name : typeof error;
    const phaseCode = getBootstrapPhaseDiagnosticCode(params.phase);
    recordDiagnostic({
      category: "bootstrap",
      severity: "warn",
      code: `NONFATAL_${phaseCode}`,
      error,
      context: { phase: params.phase },
    });
    console.warn(`startup_nonfatal phase=${phaseCode} error_type=${errorType}`);
    return false;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Shared synchronous storage initialization used by both foreground bootstrap
 * and Android Headless JS (`index.ts`).
 */
export function bootstrapCoreStorage(): void {
  configureObservablePersistence({
    pluginLocal: ObservablePersistMMKVv4,
  });
  verifyCoreStorageReady();
}

export interface BootstrapAppOptions {
  onPhaseChanged: (phase: BootstrapPhase) => void;
  initEnvironment?: () => Promise<void> | void;
  initStorage?: () => Promise<void> | void;
  initAuth?: () => Promise<BootstrapAuthStatus | void> | BootstrapAuthStatus | void;
  initBusiness?: () => Promise<void> | void;
  initServices?: () => Promise<void> | void;
  scheduleBackgroundWork?: () => Promise<void> | void;
}

async function defaultInitAuth(): Promise<BootstrapAuthStatus> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    clearPreauthDevSeedData();
    businessContextBridgeState$.set({
      status: "signed_out",
      needsOnboarding: false,
      lastError: null,
    });
    return "unauthenticated";
  }

  const restored = await restoreActiveBusinessContext();
  if (restored.status === "restored") {
    return "authenticated";
  }
  if (restored.status === "needs_onboarding") {
    return "needs_onboarding";
  }
  if (restored.status === "offline_no_cache") {
    return "offline_no_cache";
  }
  return "unauthenticated";
}

export async function bootstrapApp({
  onPhaseChanged,
  initEnvironment,
  initStorage,
  initAuth,
  initBusiness,
  initServices,
  scheduleBackgroundWork,
}: BootstrapAppOptions): Promise<BootstrapResult> {
  await runNonFatal({
    phase: "loadingEnvironment",
    onPhaseChanged,
    task: () => initEnvironment?.(),
  });

  await runCritical({
    phase: "openingDatabase",
    onPhaseChanged,
    task: async () => {
      bootstrapCoreStorage();
      await initStorage?.();
    },
  });

  let authState: BootstrapAuthStatus = "unauthenticated" as BootstrapAuthStatus;
  await runNonFatal({
    phase: "authenticating",
    onPhaseChanged,
    task: async () => {
      if (initAuth) {
        const customResult = await initAuth();
        if (customResult) {
          authState = customResult;
        } else {
          authState = isRealAuthenticatedBusinessId(
            businessProvider$.activeBusinessId.peek(),
          )
            ? "authenticated"
            : "unauthenticated";
        }
        return;
      }
      authState = await defaultInitAuth();
    },
  });

  if (authState === "authenticated") {
    await runCritical({
      phase: "initializingBusiness",
      onPhaseChanged,
      task: async () => {
        const activeBusinessId = businessProvider$.activeBusinessId.peek();
        if (isRealAuthenticatedBusinessId(activeBusinessId)) {
          ensureDefaultCategories(activeBusinessId);
        }
        await initBusiness?.();
      },
    });
  }

  await runNonFatal({
    phase: "initializingServices",
    onPhaseChanged,
    task: async () => {
      await syncCatalogs({ timeoutMs: 8_000 });
      await initServices?.();
    },
  });

  await runNonFatal({
    phase: "schedulingBackgroundWork",
    onPhaseChanged,
    task: () => scheduleBackgroundWork?.(),
  });

  onPhaseChanged("ready");

  return {
    authState,
    businessId: businessProvider$.activeBusinessId.peek(),
    branchId: businessProvider$.activeBranchId.peek(),
  };
}
