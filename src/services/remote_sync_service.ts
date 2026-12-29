import * as Network from "expo-network";
import { AppState, type AppStateStatus } from "react-native";
import {
  flushAllSyncedObservables,
  flushPendingRemoteSync,
} from "../repositories/supabase_remote_plugin";
import { refreshActiveBusinessStatus } from "./business_context_bridge";
import { syncCatalogs as defaultSyncCatalogs } from "./catalog_sync_service";
import { flushPendingDeviceRegistrationAndHeartbeat } from "./device_registration_service";
import { isNetworkOnline, warnSyncDiagnostic } from "./network_service";

export { flushPendingRemoteSync };

export interface ListenerSubscriptionLike {
  remove: () => void;
}

export interface RemoteSyncListenerOptions {
  flush?: () => Promise<unknown>;
  flushDeviceSync?: () => Promise<unknown>;
  syncCatalogs?: () => Promise<unknown>;
  refreshBusinessStatus?: () => Promise<unknown>;
  syncCatalogsOnStart?: boolean;
  addNetworkListener?: (
    listener: (state: Network.NetworkState) => void,
  ) => ListenerSubscriptionLike;
  addAppStateListener?: (
    listener: (state: AppStateStatus) => void,
  ) => ListenerSubscriptionLike;
}

export interface RemoteSyncListenerHandle {
  stop: () => void;
}

function logSyncWarn(event: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  warnSyncDiagnostic({
    code: `SYNC_${event.toUpperCase()}`,
    error: err,
    ...(__DEV__ && process.env.JEST_WORKER_ID === undefined
      ? { consolePrefix: `[sync] ${event} message=${msg}` }
      : {}),
  });
}

/**
 * Starts foreground (`AppState` active) and live connectivity (`expo-network`)
 * listeners that immediately flush queued offline mutations when connectivity
 * returns (whether the app is in foreground or background), coalescing
 * concurrent triggers into a single in-flight flush.
 *
 * TODO(M6): Handle Android OEM background-kill resilience:
 * 1) Battery optimization exemption prompt (`ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`)
 *    with a status indicator in Settings.
 * 2) OEM Auto-Start guidance for aggressive ROMs (e.g. Tecno/Infinix HiOS/XOS,
 *    Xiaomi MIUI/HyperOS) detected via `expo-device`.
 * 3) Revisit `expo-background-task` + `expo-task-manager` (WorkManager /
 *    `BGTaskScheduler`) if an OS-killed SMS-source phone must flush offline MMKV
 *    queues and catch up missed inbox SMS without being reopened or receiving a new SMS.
 */
export function startRemoteSyncListener(
  options: RemoteSyncListenerOptions = {},
): RemoteSyncListenerHandle {
  const flush = options.flush ?? flushAllSyncedObservables;
  const flushDeviceSync =
    options.flushDeviceSync ?? flushPendingDeviceRegistrationAndHeartbeat;
  const syncCatalogs = options.syncCatalogs ?? defaultSyncCatalogs;
  const refreshBusinessStatus =
    options.refreshBusinessStatus ?? refreshActiveBusinessStatus;
  const syncCatalogsOnStart = options.syncCatalogsOnStart ?? true;
  const addNetworkListener =
    options.addNetworkListener ?? Network.addNetworkStateListener;
  const addAppStateListener =
    options.addAppStateListener ??
    ((listener) => AppState.addEventListener("change", listener));

  let inFlight: Promise<void> | null = null;
  let pendingTrigger = false;
  let pendingIncludeCatalog = false;
  let stopped = false;

  const triggerSync = (includeCatalog = true): void => {
    if (stopped) return;
    if (inFlight) {
      pendingTrigger = true;
      if (includeCatalog) pendingIncludeCatalog = true;
      return;
    }

    let promise: Promise<unknown>;
    try {
      const tasks: Promise<unknown>[] = [
        Promise.resolve(flush()),
        Promise.resolve(flushDeviceSync()),
        Promise.resolve(refreshBusinessStatus()),
      ];
      if (includeCatalog) {
        tasks.push(Promise.resolve(syncCatalogs()));
      }
      promise = Promise.all(tasks);
    } catch (err) {
      logSyncWarn("listener_trigger_failed", err);
      return;
    }

    inFlight = promise
      .catch((err) => {
        logSyncWarn("listener_flush_failed", err);
      })
      .then(() => {
        inFlight = null;
        if (pendingTrigger && !stopped) {
          const nextIncludeCatalog = pendingIncludeCatalog;
          pendingTrigger = false;
          pendingIncludeCatalog = false;
          triggerSync(nextIncludeCatalog);
        }
      });
  };

  triggerSync(syncCatalogsOnStart);

  const networkSubscription = addNetworkListener((state) => {
    if (isNetworkOnline(state)) {
      triggerSync(true);
    }
  });

  const appStateSubscription = addAppStateListener((nextState) => {
    if (nextState === "active") {
      triggerSync(true);
    }
  });

  return {
    stop() {
      stopped = true;
      pendingTrigger = false;
      pendingIncludeCatalog = false;
      networkSubscription?.remove?.();
      appStateSubscription?.remove?.();
    },
  };
}
