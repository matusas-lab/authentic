import { configureObservablePersistence } from "@legendapp/state/persist";
import { initializeDefaultBusinessContext } from "../repositories/business_repository";
import { ObservablePersistMMKVv4 } from "../repositories/mmkv_persistence";

export type BootstrapPhase =
  | "preparing"
  | "loadingEnvironment"
  | "openingDatabase"
  | "initializingBusiness"
  | "initializingServices"
  | "schedulingBackgroundWork"
  | "ready";

const PHASE_LABELS: Record<BootstrapPhase, string> = {
  preparing: "Preparing your finances...",
  loadingEnvironment: "Loading your settings...",
  openingDatabase: "Updating your finances...",
  initializingBusiness: "Preparing your business...",
  initializingServices: "Starting Authentic...",
  schedulingBackgroundWork: "Finishing up...",
  ready: "Ready",
};

const PHASE_DIAGNOSTIC_CODES: Record<BootstrapPhase, string> = {
  preparing: "PREPARE",
  loadingEnvironment: "ENVIRONMENT",
  openingDatabase: "DATABASE",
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

  get safeSummary(): string {
    const msg =
      this.error instanceof Error
        ? this.error.message.toLowerCase()
        : String(this.error).toLowerCase();
    if (msg.includes("full") || msg.includes("space")) {
      return "There may not be enough free storage to finish updating the local database.";
    }
    if (msg.includes("read-only") || msg.includes("readonly")) {
      return "Authentic could not write the update to local storage.";
    }
    if (msg.includes("unavailable") || msg.includes("missing")) {
      return "A required device storage service was unavailable.";
    }
    return "Authentic could not finish preparing local storage.";
  }

  get diagnosticDetails(): string {
    const errorType =
      this.error instanceof Error ? this.error.name : typeof this.error;
    const stack =
      this.error instanceof Error && this.error.stack
        ? this.error.stack.split("\n").slice(0, 8).join("\n")
        : "";
    const lines = [
      "Authentic startup diagnostic",
      `Reference: ${this.reference}`,
      `Time (UTC): ${this.occurredAt.toISOString()}`,
      `Phase: ${getBootstrapPhaseDiagnosticCode(this.phase)}`,
      `Error type: ${errorType}`,
    ];
    if (stack) {
      lines.push("", "Stack:", stack);
    }
    return lines.join("\n");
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
    if (error instanceof BootstrapFailure) {
      throw error;
    }
    throw new BootstrapFailure({ phase: params.phase, error });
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
          () => reject(new Error(`Non-fatal bootstrap step timed out (${timeoutMs}ms)`)),
          timeoutMs,
        );
      }),
    ]);
    return true;
  } catch (error) {
    const errorType = error instanceof Error ? error.name : typeof error;
    console.warn(
      `startup_nonfatal phase=${getBootstrapPhaseDiagnosticCode(params.phase)} error_type=${errorType}`,
    );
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
}

export interface BootstrapAppOptions {
  onPhaseChanged: (phase: BootstrapPhase) => void;
  initEnvironment?: () => Promise<void> | void;
  initStorage?: () => Promise<void> | void;
  initBusiness?: () => Promise<void> | void;
  initServices?: () => Promise<void> | void;
  scheduleBackgroundWork?: () => Promise<void> | void;
}

export async function bootstrapApp({
  onPhaseChanged,
  initEnvironment,
  initStorage,
  initBusiness,
  initServices,
  scheduleBackgroundWork,
}: BootstrapAppOptions): Promise<void> {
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

  await runCritical({
    phase: "initializingBusiness",
    onPhaseChanged,
    task: async () => {
      initializeDefaultBusinessContext();
      await initBusiness?.();
    },
  });

  await runNonFatal({
    phase: "initializingServices",
    onPhaseChanged,
    task: () => initServices?.(),
  });

  await runNonFatal({
    phase: "schedulingBackgroundWork",
    onPhaseChanged,
    task: () => scheduleBackgroundWork?.(),
  });

  onPhaseChanged("ready");
}
