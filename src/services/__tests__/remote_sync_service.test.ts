import * as Network from "expo-network";
import type { NetworkState } from "expo-network";
import type { AppStateStatus } from "react-native";
import {
  configureSupabaseRemoteClient,
  resetSupabaseRemoteClient,
  type SupabaseDeleteQueryLike,
  type SupabaseSelectQueryLike,
} from "../../repositories/supabase_remote_plugin";
import {
  listDiagnostics,
  resetDiagnosticsForTests,
} from "../../utils/device_diagnostics";
import { syncRemoteConfig as syncRemoteBanksConfig } from "../bank_config_service";
import { fetchWithTimeout, hasInternetConnection } from "../network_service";
import {
  flushPendingRemoteSync,
  startRemoteSyncListener,
} from "../remote_sync_service";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../../models/business";
import { businessProvider$ } from "../../providers/business_provider";
import {
  getPatterns,
  refreshPatternsFromInternet,
  syncRemoteConfig as syncRemotePatternsConfig,
} from "../sms_config_services";

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

function createTestSyncHarness(
  flush: jest.Mock<Promise<boolean>, []>,
  syncCatalogs: jest.Mock<Promise<void>, []> = jest.fn(async () => {}),
  refreshBusinessStatus: jest.Mock<Promise<void>, []> = jest.fn(async () => {}),
  syncCatalogsOnStart = true,
) {
  let networkCb: ((state: NetworkState) => void) | null = null;
  let appStateCb: ((state: AppStateStatus) => void) | null = null;
  const removeNetwork = jest.fn();
  const removeAppState = jest.fn();

  const handle = startRemoteSyncListener({
    flush,
    syncCatalogs,
    refreshBusinessStatus,
    syncCatalogsOnStart,
    addNetworkListener: (cb) => {
      networkCb = cb;
      return { remove: removeNetwork };
    },
    addAppStateListener: (cb) => {
      appStateCb = cb;
      return { remove: removeAppState };
    },
  });

  return {
    handle,
    syncCatalogs,
    refreshBusinessStatus,
    removeNetwork,
    removeAppState,
    emitNetwork: (state: NetworkState) => networkCb?.(state),
    emitAppState: (state: AppStateStatus) => appStateCb?.(state),
  };
}

describe("startRemoteSyncListener", () => {
  it("flushes on start, when network connectivity returns (foreground or background), and when AppState becomes active", async () => {
    const flush = jest.fn(async () => true);
    const syncCatalogs = jest.fn(async () => {});
    const {
      handle,
      removeNetwork,
      removeAppState,
      emitNetwork,
      emitAppState,
    } = createTestSyncHarness(flush, syncCatalogs);

    // Initial flush on start
    expect(flush).toHaveBeenCalledTimes(1);
    expect(syncCatalogs).toHaveBeenCalledTimes(1);
    await flushMicrotasks();

    // Disconnected or unreachable network events must NOT flush
    emitNetwork({ isConnected: false, isInternetReachable: false });
    emitNetwork({ isConnected: true, isInternetReachable: false });
    expect(flush).toHaveBeenCalledTimes(1);

    // Connectivity returns (e.g. Quick Settings toggle in foreground or background)
    emitNetwork({ isConnected: true, isInternetReachable: true });
    expect(flush).toHaveBeenCalledTimes(2);
    await flushMicrotasks();

    // Also flushes when isInternetReachable is undefined (OS still probing) and isConnected is true
    emitNetwork({ isConnected: true });
    expect(flush).toHaveBeenCalledTimes(3);
    await flushMicrotasks();

    // Background AppState does not flush, but Network reconnect while in background DOES flush
    emitAppState("background");
    expect(flush).toHaveBeenCalledTimes(3);

    emitNetwork({ isConnected: true, isInternetReachable: true });
    expect(flush).toHaveBeenCalledTimes(4);
    await flushMicrotasks();

    emitAppState("active");
    expect(flush).toHaveBeenCalledTimes(5);
    expect(syncCatalogs).toHaveBeenCalledTimes(5);
    await flushMicrotasks();

    // Stop cleans up both listeners
    handle.stop();
    expect(removeNetwork).toHaveBeenCalledTimes(1);
    expect(removeAppState).toHaveBeenCalledTimes(1);
  });

  it("coalesces concurrent in-flight flushes into a single follow-up flush and swallows rejections", async () => {
    let resolveFlush = null as (() => void) | null;
    let callCount = 0;

    const flush = jest.fn(
      () =>
        new Promise<boolean>((resolve, reject) => {
          callCount += 1;
          if (callCount === 1) {
            resolveFlush = () => resolve(true);
          } else {
            reject(new Error("Transient network error"));
          }
        }),
    );

    const { handle, emitNetwork, emitAppState } = createTestSyncHarness(flush);

    // First flush is in-flight; concurrent triggers coalesce into one follow-up flush
    expect(flush).toHaveBeenCalledTimes(1);
    emitNetwork({ isConnected: true, isInternetReachable: true });
    emitAppState("active");
    expect(flush).toHaveBeenCalledTimes(1);

    resolveFlush?.();
    await flushMicrotasks();

    // Follow-up flush ran automatically after in-flight settled and safely caught rejection
    expect(flush).toHaveBeenCalledTimes(2);
    await flushMicrotasks();

    handle.stop();
  });

  it("refreshes active business status independently of syncCatalogsOnStart on start, foreground, and network reconnect", async () => {
    const flush = jest.fn(async () => true);
    const syncCatalogs = jest.fn(async () => {});
    const refreshBusinessStatus = jest.fn(async () => {});

    const { handle, emitNetwork, emitAppState } = createTestSyncHarness(
      flush,
      syncCatalogs,
      refreshBusinessStatus,
      false,
    );

    expect(flush).toHaveBeenCalledTimes(1);
    expect(syncCatalogs).not.toHaveBeenCalled();
    expect(refreshBusinessStatus).toHaveBeenCalledTimes(1);
    await flushMicrotasks();

    emitNetwork({ isConnected: true, isInternetReachable: true });
    expect(refreshBusinessStatus).toHaveBeenCalledTimes(2);
    await flushMicrotasks();

    emitAppState("active");
    expect(refreshBusinessStatus).toHaveBeenCalledTimes(3);
    await flushMicrotasks();

    handle.stop();
  });
});

describe("flushPendingRemoteSync", () => {
  afterEach(() => {
    businessProvider$.activeBusinessId.set(null);
  });

  it("invokes flush once and swallows rejections for headless execution", async () => {
    businessProvider$.activeBusinessId.set(
      "11111111-1111-4111-8111-111111111111",
    );
    const okFlush = jest.fn(async () => true);
    await expect(flushPendingRemoteSync(okFlush)).resolves.toBeUndefined();
    expect(okFlush).toHaveBeenCalledTimes(1);

    const failingFlush = jest.fn(async () => {
      throw new Error("Offline");
    });
    await expect(flushPendingRemoteSync(failingFlush)).resolves.toBeUndefined();
    expect(failingFlush).toHaveBeenCalledTimes(1);
  });
});

describe("hasInternetConnection (expo-network + Totals reachability parity)", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("fast-fails via expo-network when offline/unreachable and verifies HTTP reachability when connected", async () => {
    const okFetch = jest.fn(
      async () => ({ status: 200, ok: true }) as Response,
    );

    await expect(
      hasInternetConnection({
        getNetworkState: async () => ({
          type: Network.NetworkStateType.WIFI,
          isConnected: true,
          isInternetReachable: true,
        }),
        fetchFn: okFetch as unknown as typeof fetch,
      }),
    ).resolves.toBe(true);
    expect(okFetch).toHaveBeenCalledTimes(1);

    await expect(
      hasInternetConnection({
        getNetworkState: async () => ({
          type: Network.NetworkStateType.CELLULAR,
          isConnected: true,
        }),
        fetchFn: okFetch as unknown as typeof fetch,
      }),
    ).resolves.toBe(true);
    expect(okFetch).toHaveBeenCalledTimes(2);

    // Captive portal / HTTP probe fails even though interface is connected
    const failFetch = jest.fn(
      async () => ({ status: 503, ok: false }) as Response,
    );
    await expect(
      hasInternetConnection({
        getNetworkState: async () => ({
          type: Network.NetworkStateType.WIFI,
          isConnected: true,
          isInternetReachable: true,
        }),
        fetchFn: failFetch as unknown as typeof fetch,
      }),
    ).resolves.toBe(false);

    const throwingFetch = jest.fn(async () => {
      throw new Error("Timeout");
    });
    await expect(
      hasInternetConnection({
        getNetworkState: async () => ({
          type: Network.NetworkStateType.WIFI,
          isConnected: true,
          isInternetReachable: true,
        }),
        fetchFn: throwingFetch as unknown as typeof fetch,
      }),
    ).resolves.toBe(false);

    // Fast-fail cases must NOT invoke fetch
    const unusedFetch = jest.fn();
    await expect(
      hasInternetConnection({
        getNetworkState: async () => ({
          type: Network.NetworkStateType.WIFI,
          isConnected: true,
          isInternetReachable: false,
        }),
        fetchFn: unusedFetch as unknown as typeof fetch,
      }),
    ).resolves.toBe(false);

    await expect(
      hasInternetConnection({
        getNetworkState: async () => ({
          type: Network.NetworkStateType.NONE,
          isConnected: false,
          isInternetReachable: false,
        }),
        fetchFn: unusedFetch as unknown as typeof fetch,
      }),
    ).resolves.toBe(false);

    await expect(
      hasInternetConnection({
        getNetworkState: async () => {
          throw new Error("Native module unavailable");
        },
        fetchFn: unusedFetch as unknown as typeof fetch,
      }),
    ).resolves.toBe(false);

    expect(unusedFetch).not.toHaveBeenCalled();
  });

  it("uses expo-network fast-fail in sms_config_services before attempting HTTP requests", async () => {
    const getNetworkSpy = jest
      .spyOn(Network, "getNetworkStateAsync")
      .mockResolvedValue({
        type: Network.NetworkStateType.NONE,
        isConnected: false,
        isInternetReachable: false,
      });
    const fetchSpy = jest.spyOn(globalThis, "fetch");

    await expect(refreshPatternsFromInternet()).rejects.toThrow(
      "No internet connection. Connect and try again.",
    );
    expect(getNetworkSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("propagates errors when syncRemoteConfig(showError: true) fails, probes Supabase when configured, and records listener sync diagnostics", async () => {
    resetDiagnosticsForTests();

    const getNetworkSpy = jest
      .spyOn(Network, "getNetworkStateAsync")
      .mockResolvedValue({
        type: Network.NetworkStateType.WIFI,
        isConnected: true,
        isInternetReachable: true,
      });

    // Reachability probe succeeds (HEAD 200), while Supabase catalog query returns an error
    jest.spyOn(globalThis, "fetch").mockResolvedValue({
      status: 200,
      ok: true,
    } as Response);

    configureSupabaseRemoteClient({
      from() {
        return {
          select() {
            const q: SupabaseSelectQueryLike = {
              eq: () => q,
              gt: () => q,
              order: () => q,
              then: (onfulfilled, onrejected) =>
                Promise.resolve({
                  data: null,
                  error: { message: "Server error" },
                }).then(onfulfilled, onrejected),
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

    await expect(syncRemoteBanksConfig({ showError: true })).rejects.toThrow(
      "Remote banks fetch failed: Server error",
    );
    await expect(syncRemotePatternsConfig(true)).rejects.toThrow(
      "Remote SMS patterns fetch failed: Server error",
    );

    // showError: false records diagnostics without throwing
    await expect(
      syncRemoteBanksConfig({ showError: false }),
    ).resolves.toBeUndefined();
    expect(
      listDiagnostics().some((d) => d.code === "REMOTE_BANKS_SYNC_FAILED"),
    ).toBe(true);

    resetSupabaseRemoteClient();

    // Asset patterns cache returns identical cached list across calls
    const p1 = await getPatterns(false);
    const p2 = await getPatterns(false);
    expect(p1.length).toBeGreaterThan(0);
    expect(p2.length).toBe(p1.length);

    // fetchWithTimeout aborts stalled requests
    const stalledFetch = jest.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new Error("Aborted"));
          });
        }),
    );
    await expect(
      fetchWithTimeout(
        "https://example.test/slow",
        { method: "GET" },
        15,
        stalledFetch as unknown as typeof fetch,
      ),
    ).rejects.toThrow("Aborted");

    // startRemoteSyncListener logs sync failure diagnostics even in release/test mode
    const failingFlush = jest.fn(async () => {
      throw new Error("Remote sync failed");
    });
    const { handle } = createTestSyncHarness(failingFlush);
    await flushMicrotasks();
    handle.stop();
    expect(
      listDiagnostics().some((d) => d.code === "SYNC_LISTENER_FLUSH_FAILED"),
    ).toBe(true);

    getNetworkSpy.mockRestore();
    resetDiagnosticsForTests();
  });
});

describe("flushPendingRemoteSync gating (M4T4)", () => {
  afterEach(() => {
    businessProvider$.activeBusinessId.set(null);
  });

  it("skips flushing when activeBusinessId is null or DEFAULT_PREAUTH_BUSINESS_ID, and flushes when a real authenticated business is active", async () => {
    const flush = jest.fn(async () => true);

    businessProvider$.activeBusinessId.set(null);
    await flushPendingRemoteSync(flush);
    expect(flush).not.toHaveBeenCalled();

    businessProvider$.activeBusinessId.set(DEFAULT_PREAUTH_BUSINESS_ID);
    await flushPendingRemoteSync(flush);
    expect(flush).not.toHaveBeenCalled();

    businessProvider$.activeBusinessId.set(
      "11111111-1111-4111-8111-111111111111",
    );
    await flushPendingRemoteSync(flush);
    expect(flush).toHaveBeenCalledTimes(1);
  });
});
