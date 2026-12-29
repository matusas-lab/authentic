import { batch, observable } from "@legendapp/state";
import Constants from "expo-constants";
import * as Device from "expo-device";
import { Platform } from "react-native";

export type DiagnosticCategory =
  | "js_crash"
  | "unhandled_rejection"
  | "ui_render"
  | "headless_sms"
  | "bootstrap"
  | "storage_open"
  | "storage_corruption"
  | "storage_write"
  | "sms_ingestion"
  | "sync"
  | "notifications"
  | "date_format"
  | "security";

export type DiagnosticSeverity = "error" | "warn" | "info";

export interface DiagnosticEntry {
  readonly id: string;
  readonly timestamp: string;
  readonly category: DiagnosticCategory;
  readonly severity: DiagnosticSeverity;
  readonly code: string;
  readonly message: string;
  readonly stack?: string;
  readonly context?: Record<string, string | number | boolean | null>;
}

export interface QuarantinedTableRecord {
  readonly table: string;
  readonly quarantinedAt: string;
  readonly byteLength: number;
  readonly preview: string;
  readonly reason: string;
}

export interface DeviceContextSummary {
  readonly platform: string;
  readonly osName: string | null;
  readonly osVersion: string | null;
  readonly apiLevel: number | null;
  readonly brand: string | null;
  readonly manufacturer: string | null;
  readonly modelName: string | null;
  readonly totalMemoryMb: number | null;
  readonly isDevice: boolean;
  readonly appVersion: string | null;
}

export interface DiagnosticStorageAdapter {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export const DIAGNOSTIC_RING_STORAGE_KEY = "device_diagnostic_ring_v1";
export const DIAGNOSTIC_QUARANTINE_KEY = "device_diagnostic_quarantine_v1";
const MAX_RING_ENTRIES = 100;
const MAX_QUARANTINE_RECORDS = 25;
const MAX_MESSAGE_LENGTH = 400;
const MAX_STACK_LINES = 8;
const MAX_STACK_CHARS = 1200;

let activeStorageAdapter: DiagnosticStorageAdapter | null = null;
let quarantinePurger: (() => void) | null = null;
let ringHydrated = false;
let ringCache: DiagnosticEntry[] = [];
let quarantineCache: QuarantinedTableRecord[] = [];
let sequenceCounter = 0;

let globalHandlersInstalled = false;
let originalErrorHandler:
  | ((error: unknown, isFatal?: boolean) => void)
  | null = null;
let rejectionTrackerUninstall: (() => void) | null = null;

export const diagnosticCount$ = observable<number>(0);
export const quarantinedCount$ = observable<number>(0);
export const diagnosticRevision$ = observable<number>(0);

export function registerQuarantinePurger(purger: (() => void) | null): void {
  quarantinePurger = purger;
}

function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(0, maxLen - 3))}...`;
}

export function sanitizePaths(rawText: string): string {
  let text = rawText.replace(/\\/g, "/");
  text = text.replace(
    /(?:file:\/\/+)?(?:[A-Za-z]:)?(?:\/[^()\s:]+)*?\/(src|modules|node_modules)\//g,
    "$1/",
  );
  text = text.replace(
    /(?:file:\/\/\/|[A-Za-z]:\/|\/Users\/|\/home\/|\/data\/|\/private\/|\/var\/)[^\s):]+/g,
    "<path>",
  );
  return text;
}

function sanitizeStackLine(rawLine: string): string {
  return truncate(sanitizePaths(rawLine.trim()), 240);
}

export function sanitizeStack(error: unknown): string | undefined {
  if (!(error instanceof Error) || !error.stack) return undefined;
  const lines = error.stack
    .split("\n")
    .map(sanitizeStackLine)
    .filter(Boolean)
    .slice(0, MAX_STACK_LINES);
  if (lines.length === 0) return undefined;
  return truncate(lines.join("\n"), MAX_STACK_CHARS);
}

export function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return truncate(
      sanitizePaths(`${error.name}: ${error.message}`.trim()),
      MAX_MESSAGE_LENGTH,
    );
  }
  if (typeof error === "string") {
    return truncate(sanitizePaths(error.trim()), MAX_MESSAGE_LENGTH);
  }
  try {
    return truncate(sanitizePaths(JSON.stringify(error)), MAX_MESSAGE_LENGTH);
  } catch {
    return truncate(sanitizePaths(String(error)), MAX_MESSAGE_LENGTH);
  }
}

function sanitizeContext(
  context?: Record<string, unknown>,
): Record<string, string | number | boolean | null> | undefined {
  if (!context) return undefined;
  const sanitized: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(context)) {
    if (
      value === null ||
      typeof value === "boolean" ||
      typeof value === "number"
    ) {
      sanitized[key] =
        typeof value === "number" && !Number.isFinite(value) ? null : value;
    } else if (value !== undefined) {
      sanitized[key] = truncate(String(value), 160);
    }
  }
  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

function syncCounts(): void {
  batch(() => {
    diagnosticCount$.set(ringCache.length);
    quarantinedCount$.set(quarantineCache.length);
    diagnosticRevision$.set(diagnosticRevision$.peek() + 1);
  });
}

function hydrateFromStorageIfNeeded(): void {
  if (ringHydrated || !activeStorageAdapter) return;
  ringHydrated = true;

  try {
    const rawRing = activeStorageAdapter.getString(DIAGNOSTIC_RING_STORAGE_KEY);
    if (rawRing) {
      const parsed: unknown = JSON.parse(rawRing);
      if (Array.isArray(parsed)) {
        ringCache = parsed
          .filter(
            (item): item is DiagnosticEntry =>
              item != null &&
              typeof item === "object" &&
              typeof (item as DiagnosticEntry).message === "string",
          )
          .slice(-MAX_RING_ENTRIES);
      }
    }
  } catch {
    // Never let corrupt diagnostic storage throw during boot
  }

  try {
    const rawQuarantine = activeStorageAdapter.getString(
      DIAGNOSTIC_QUARANTINE_KEY,
    );
    if (rawQuarantine) {
      const parsed: unknown = JSON.parse(rawQuarantine);
      if (Array.isArray(parsed)) {
        quarantineCache = parsed
          .filter(
            (item): item is QuarantinedTableRecord =>
              item != null &&
              typeof item === "object" &&
              typeof (item as QuarantinedTableRecord).table === "string",
          )
          .slice(-MAX_QUARANTINE_RECORDS);
      }
    }
  } catch {
    // Ignore corrupt quarantine index
  }

  syncCounts();
}

function persistJsonSafely(key: string, payload: unknown): void {
  if (!activeStorageAdapter) return;
  try {
    activeStorageAdapter.set(key, JSON.stringify(payload));
  } catch {
    // Storage may be full (ENOSPC); keep diagnostics in memory without throwing
  }
}

/**
 * Connects the Device Diagnostic Ring to an MMKV-compatible backing adapter.
 * Safe to call repeatedly across foreground bootstrap and Headless JS.
 */
export function configureDiagnosticStorage(
  adapter: DiagnosticStorageAdapter | null,
): void {
  activeStorageAdapter = adapter;
  ringHydrated = false;
  if (adapter) {
    const memoryEntries = [...ringCache];
    const memoryQuarantine = [...quarantineCache];
    hydrateFromStorageIfNeeded();
    if (memoryEntries.length > 0) {
      const existingIds = new Set(ringCache.map((e) => e.id));
      for (const entry of memoryEntries) {
        if (!existingIds.has(entry.id)) {
          ringCache.push(entry);
        }
      }
      ringCache = ringCache.slice(-MAX_RING_ENTRIES);
      persistJsonSafely(DIAGNOSTIC_RING_STORAGE_KEY, ringCache);
    }
    if (memoryQuarantine.length > 0) {
      for (const record of memoryQuarantine) {
        if (
          !quarantineCache.some(
            (q) =>
              q.table === record.table &&
              q.quarantinedAt === record.quarantinedAt,
          )
        ) {
          quarantineCache.push(record);
        }
      }
      quarantineCache = quarantineCache.slice(-MAX_QUARANTINE_RECORDS);
      persistJsonSafely(DIAGNOSTIC_QUARANTINE_KEY, quarantineCache);
    }
    syncCounts();
  }
}

export function recordDiagnostic(params: {
  category: DiagnosticCategory;
  severity?: DiagnosticSeverity;
  code: string;
  error?: unknown;
  message?: string;
  context?: Record<string, unknown>;
}): DiagnosticEntry {
  hydrateFromStorageIfNeeded();
  sequenceCounter += 1;
  const nowIso = new Date().toISOString();
  const resolvedMessage = params.message
    ? truncate(sanitizePaths(params.message), MAX_MESSAGE_LENGTH)
    : params.error !== undefined
      ? extractErrorMessage(params.error)
      : params.code;

  const entry: DiagnosticEntry = {
    id: `${Date.now().toString(36)}-${sequenceCounter}`,
    timestamp: nowIso,
    category: params.category,
    severity: params.severity ?? "error",
    code: params.code,
    message: resolvedMessage,
    ...(params.error !== undefined ? { stack: sanitizeStack(params.error) } : {}),
    ...(params.context ? { context: sanitizeContext(params.context) } : {}),
  };

  ringCache = [...ringCache, entry].slice(-MAX_RING_ENTRIES);
  syncCounts();
  persistJsonSafely(DIAGNOSTIC_RING_STORAGE_KEY, ringCache);
  return entry;
}

export function recordQuarantinedTable(record: QuarantinedTableRecord): void {
  hydrateFromStorageIfNeeded();
  const filtered = quarantineCache.filter((q) => q.table !== record.table);
  quarantineCache = [
    ...filtered,
    {
      ...record,
      preview: truncate(record.preview, 160),
      reason: truncate(record.reason, 200),
    },
  ].slice(-MAX_QUARANTINE_RECORDS);
  syncCounts();
  persistJsonSafely(DIAGNOSTIC_QUARANTINE_KEY, quarantineCache);
}

export function listDiagnostics(): DiagnosticEntry[] {
  hydrateFromStorageIfNeeded();
  return [...ringCache].reverse();
}

export function listQuarantinedTables(): QuarantinedTableRecord[] {
  hydrateFromStorageIfNeeded();
  return [...quarantineCache].reverse();
}

export function clearDiagnostics(): void {
  ringCache = [];
  syncCounts();
  if (activeStorageAdapter) {
    try {
      activeStorageAdapter.remove(DIAGNOSTIC_RING_STORAGE_KEY);
    } catch {
      // Ignore storage removal errors
    }
  }
}

export function clearQuarantinedTables(): void {
  quarantineCache = [];
  syncCounts();
  if (activeStorageAdapter) {
    try {
      activeStorageAdapter.remove(DIAGNOSTIC_QUARANTINE_KEY);
    } catch {
      // Ignore storage removal errors
    }
  }
  try {
    quarantinePurger?.();
  } catch {
    // Ignore cleanup errors
  }
}

export function getDeviceContextSummary(): DeviceContextSummary {
  try {
    const totalMemoryMb =
      typeof Device.totalMemory === "number" &&
      Number.isFinite(Device.totalMemory) &&
      Device.totalMemory > 0
        ? Math.round(Device.totalMemory / (1024 * 1024))
        : null;
    const rawVersion = Platform.Version;
    const fallbackApi =
      Platform.OS === "android" && typeof rawVersion === "number"
        ? rawVersion
        : null;
    return {
      platform: Platform.OS,
      osName: Device.osName ?? null,
      osVersion: Device.osVersion ?? (rawVersion != null ? String(rawVersion) : null),
      apiLevel: Device.platformApiLevel ?? fallbackApi,
      brand: Device.brand ?? null,
      manufacturer: Device.manufacturer ?? null,
      modelName: Device.modelName ?? null,
      totalMemoryMb,
      isDevice: Boolean(Device.isDevice),
      appVersion: Constants.expoConfig?.version ?? null,
    };
  } catch {
    return {
      platform: Platform.OS,
      osName: null,
      osVersion: null,
      apiLevel: null,
      brand: null,
      manufacturer: null,
      modelName: null,
      totalMemoryMb: null,
      isDevice: true,
      appVersion: null,
    };
  }
}

export function formatDeviceLine(device: DeviceContextSummary): string {
  const hw =
    [device.manufacturer, device.brand, device.modelName]
      .filter((v, idx, arr) => v && arr.indexOf(v) === idx)
      .join(" ") || "Unknown device";
  const os = [
    device.osName ?? device.platform,
    device.osVersion ?? undefined,
    device.apiLevel != null ? `API ${device.apiLevel}` : undefined,
  ]
    .filter(Boolean)
    .join(" ");
  const ram =
    device.totalMemoryMb != null ? `${device.totalMemoryMb}MB RAM` : "RAM unknown";
  const appVer = device.appVersion ? `v${device.appVersion}` : "v?";
  return `${hw} | ${os} | ${ram} | ${appVer}`;
}

/**
 * Installs global JS exception (`ErrorUtils`) and unhandled promise rejection
 * hooks idempotently so fatal crashes on Android devices are captured in the
 * Device Diagnostic Ring before the process terminates.
 */
export function installGlobalErrorHandlers(): void {
  if (globalHandlersInstalled) return;
  globalHandlersInstalled = true;

  const errorUtils = (
    globalThis as unknown as {
      ErrorUtils?: {
        getGlobalHandler?: () => (error: unknown, isFatal?: boolean) => void;
        setGlobalHandler?: (
          handler: (error: unknown, isFatal?: boolean) => void,
        ) => void;
      };
    }
  ).ErrorUtils;

  if (
    errorUtils &&
    typeof errorUtils.setGlobalHandler === "function"
  ) {
    originalErrorHandler =
      typeof errorUtils.getGlobalHandler === "function"
        ? errorUtils.getGlobalHandler()
        : null;

    errorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
      try {
        recordDiagnostic({
          category: "js_crash",
          severity: "error",
          code: isFatal ? "FATAL_JS_ERROR" : "UNCAUGHT_JS_ERROR",
          error,
          context: { isFatal: Boolean(isFatal) },
        });
      } catch {
        // Never interfere with native crash handler
      }
      originalErrorHandler?.(error, isFatal);
    });
  }

  const g = globalThis as unknown as {
    addEventListener?: (
      type: string,
      listener: (event: { reason?: unknown }) => void,
    ) => void;
    removeEventListener?: (
      type: string,
      listener: (event: { reason?: unknown }) => void,
    ) => void;
  };

  if (typeof g.addEventListener === "function") {
    const onUnhandledRejection = (event: { reason?: unknown }) => {
      recordDiagnostic({
        category: "unhandled_rejection",
        severity: "error",
        code: "UNHANDLED_PROMISE_REJECTION",
        error: event?.reason ?? "Unhandled promise rejection",
      });
    };
    g.addEventListener("unhandledrejection", onUnhandledRejection);
    rejectionTrackerUninstall = () => {
      g.removeEventListener?.("unhandledrejection", onUnhandledRejection);
    };
  }
}

export function formatStartupDiagnosticReport(params: {
  readonly reference: string;
  readonly occurredAt: Date;
  readonly phaseCode: string;
  readonly category: string;
  readonly error: unknown;
}): string {
  const errorType =
    params.error instanceof Error ? params.error.name : typeof params.error;
  const rawMessage =
    params.error instanceof Error
      ? truncate(sanitizePaths(params.error.message), 300)
      : extractErrorMessage(params.error);
  const stack = sanitizeStack(params.error);
  const deviceLine = formatDeviceLine(getDeviceContextSummary());

  const lines = [
    "Authentic startup diagnostic",
    `Reference: ${params.reference}`,
    `Time (UTC): ${params.occurredAt.toISOString()}`,
    `Device: ${deviceLine}`,
    `Phase: ${params.phaseCode}`,
    `Category: ${params.category}`,
    `Mode: ${__DEV__ ? "debug" : "release"}`,
    `Error type: ${errorType}`,
    `Message: ${rawMessage}`,
  ];
  if (stack) {
    lines.push("", "Stack:", stack);
  }
  return lines.join("\n");
}

export function formatDeviceDiagnosticReport(options?: {
  ledgerSummaryLines?: readonly string[];
  extraLines?: readonly string[];
}): string {
  const device = getDeviceContextSummary();
  const entries = listDiagnostics();
  const quarantined = listQuarantinedTables();

  const lines: string[] = [
    "Authentic Device Diagnostic Report",
    `Generated (UTC): ${new Date().toISOString()}`,
    `Device: ${formatDeviceLine(device)}`,
  ];

  if (options?.ledgerSummaryLines && options.ledgerSummaryLines.length > 0) {
    lines.push("", "Ledger Summary:", ...options.ledgerSummaryLines);
  }

  if (options?.extraLines && options.extraLines.length > 0) {
    lines.push("", ...options.extraLines);
  }

  lines.push("", `Quarantined MMKV Tables (${quarantined.length}):`);
  if (quarantined.length === 0) {
    lines.push("  None");
  } else {
    for (const q of quarantined) {
      lines.push(
        `  - ${q.table} (${q.byteLength} bytes at ${q.quarantinedAt}): ${q.reason}`,
      );
    }
  }

  lines.push("", `Recent Diagnostic Events (${entries.length}):`);
  if (entries.length === 0) {
    lines.push("  None recorded");
  } else {
    for (const entry of entries.slice(0, 25)) {
      const ctx = entry.context ? ` ${JSON.stringify(entry.context)}` : "";
      lines.push(
        `  [${entry.timestamp}] ${entry.severity.toUpperCase()} ${entry.category}/${entry.code}: ${entry.message}${ctx}`,
      );
      if (entry.stack) {
        lines.push(`    ${entry.stack.split("\n").slice(0, 3).join(" | ")}`);
      }
    }
  }

  return lines.join("\n");
}

export function resetDiagnosticsForTests(): void {
  ringCache = [];
  quarantineCache = [];
  ringHydrated = false;
  activeStorageAdapter = null;
  quarantinePurger = null;
  sequenceCounter = 0;
  syncCounts();
  diagnosticRevision$.set(0);

  if (globalHandlersInstalled) {
    const errorUtils = (
      globalThis as unknown as {
        ErrorUtils?: {
          setGlobalHandler?: (
            handler: (error: unknown, isFatal?: boolean) => void,
          ) => void;
        };
      }
    ).ErrorUtils;
    if (errorUtils?.setGlobalHandler && originalErrorHandler) {
      errorUtils.setGlobalHandler(originalErrorHandler);
    }
    rejectionTrackerUninstall?.();
    rejectionTrackerUninstall = null;
    originalErrorHandler = null;
    globalHandlersInstalled = false;
  }
}
