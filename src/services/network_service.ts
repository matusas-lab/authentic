import * as Network from "expo-network";
import { recordDiagnostic } from "../utils/device_diagnostics";

const CONNECTIVITY_CHECK_TIMEOUT_MS = 6_000;
const DEFAULT_HTTP_TIMEOUT_MS = 15_000;
const FALLBACK_REACHABILITY_PROBE_URL = "https://www.google.com";

export interface HasInternetConnectionOptions {
  getNetworkState?: () => Promise<Network.NetworkState>;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  probeUrl?: string;
}

function resolveDefaultReachabilityProbe(): {
  url: string;
  headers?: Record<string, string>;
} {
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const supabaseKey =
    process.env.EXPO_PUBLIC_SUPABASE_KEY?.trim() ??
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ??
    "";
  if (supabaseUrl.length > 0 && supabaseKey.length > 0) {
    return {
      url: `${supabaseUrl.replace(/\/+$/, "")}/rest/v1/`,
      headers: { apikey: supabaseKey },
    };
  }
  return { url: FALLBACK_REACHABILITY_PROBE_URL };
}

/**
 * Records a sync warning diagnostic and optionally logs to `console.warn`.
 */
export function warnSyncDiagnostic(params: {
  code: string;
  message?: string;
  error?: unknown;
  consolePrefix?: string;
}): void {
  recordDiagnostic({
    category: "sync",
    severity: "warn",
    code: params.code,
    ...(params.message !== undefined ? { message: params.message } : {}),
    ...(params.error !== undefined ? { error: params.error } : {}),
  });
  if (params.consolePrefix) {
    const detail =
      params.message ??
      (params.error instanceof Error
        ? params.error.message
        : String(params.error ?? ""));
    console.warn(`${params.consolePrefix} ${detail}`);
  }
}

/**
 * Races an async `PromiseLike` operation against an `AbortController` timeout
 * so stalled network calls cannot hang indefinitely.
 */
export async function raceWithAbortTimeout<T>(params: {
  timeoutMs: number;
  timeoutMessage: string;
  run: (signal: AbortSignal) => PromiseLike<T>;
}): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();
  try {
    return await Promise.race([
      Promise.resolve(params.run(controller.signal)),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error(params.timeoutMessage);
          controller.abort(timeoutErr);
          reject(timeoutErr);
        }, params.timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Executes `fetch` with an explicit `AbortController` timeout so stalled 2G/3G
 * sockets on low-end Android devices never hang indefinitely.
 */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init?: RequestInit,
  timeoutMs: number = DEFAULT_HTTP_TIMEOUT_MS,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init?.signal;

  if (externalSignal?.aborted) {
    controller.abort(externalSignal.reason);
  }

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  externalSignal?.addEventListener?.("abort", onExternalAbort, { once: true });

  const timeoutId = setTimeout(() => {
    controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  try {
    return await fetchFn(input, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener?.("abort", onExternalAbort);
  }
}

/**
 * Returns true when the device has an active connection and internet
 * reachability is not explicitly false (treats `undefined` while OS probes
 * as potentially online).
 */
export function isNetworkOnline(state: Network.NetworkState): boolean {
  return (
    state.type !== Network.NetworkStateType.NONE &&
    state.isConnected === true &&
    state.isInternetReachable !== false
  );
}

/**
 * Totals-aligned two-step connectivity check:
 * 1. Fast-fail via `expo-network` when disconnected, `NONE`, or unreachable.
 * 2. Verify live reachability against Supabase (when configured) or fallback URL
 *    with a bounded 6-second HEAD probe.
 */
export async function hasInternetConnection(
  options: HasInternetConnectionOptions = {},
): Promise<boolean> {
  const getNetworkState =
    options.getNetworkState ?? (() => Network.getNetworkStateAsync());
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? CONNECTIVITY_CHECK_TIMEOUT_MS;
  const defaultProbe = resolveDefaultReachabilityProbe();
  const probeUrl = options.probeUrl ?? defaultProbe.url;

  try {
    const state = await getNetworkState();
    if (!isNetworkOnline(state)) {
      return false;
    }

    try {
      const response = await fetchWithTimeout(
        probeUrl,
        {
          method: "HEAD",
          ...(options.probeUrl == null && defaultProbe.headers
            ? { headers: defaultProbe.headers }
            : {}),
        },
        timeoutMs,
        fetchFn,
      );
      return response.ok || (response.status >= 200 && response.status < 500);
    } catch {
      return false;
    }
  } catch (error) {
    recordDiagnostic({
      category: "sync",
      severity: "warn",
      code: "CONNECTIVITY_CHECK_FAILED",
      error,
    });
    if (__DEV__ && process.env.JEST_WORKER_ID === undefined) {
      console.warn("debug: Error checking connectivity:", error);
    }
    return false;
  }
}
