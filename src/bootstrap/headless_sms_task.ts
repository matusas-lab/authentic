import type { SmsBackgroundTaskData } from "expo-sms-listener";
import { businessProvider$ } from "../providers/business_provider";
import { isRealAuthenticatedBusinessId } from "../repositories/supabase_remote_plugin";
import { flushPendingRemoteSync } from "../services/remote_sync_service";
import {
  type SmsIngestionPorts,
  onBackgroundMessage,
} from "../services/sms_service";
import {
  installGlobalErrorHandlers,
  recordDiagnostic,
} from "../utils/device_diagnostics";
import { bootstrapCoreStorage } from "./app_bootstrap";

export interface HeadlessSmsTaskDeps {
  readonly initStorage?: () => void;
  readonly initBusiness?: () => void;
  readonly handleMessage?: (
    data: SmsBackgroundTaskData,
    ports?: SmsIngestionPorts,
  ) => Promise<unknown>;
  readonly flushSync?: () => Promise<void>;
  readonly ports?: SmsIngestionPorts;
}

/**
 * Guarded Headless JS entry runner for `ExpoSmsListenerBackground`.
 * Ensures storage/business initialization and background SMS failures are
 * captured in the Device Diagnostic Ring instead of crashing the background task.
 */
export async function runHeadlessSmsBackgroundTask(
  data: SmsBackgroundTaskData,
  deps?: HeadlessSmsTaskDeps,
): Promise<boolean> {
  installGlobalErrorHandlers();
  try {
    (deps?.initStorage ?? bootstrapCoreStorage)();
    if (deps?.initBusiness) {
      deps.initBusiness();
    }
    if (
      !isRealAuthenticatedBusinessId(businessProvider$.activeBusinessId.peek())
    ) {
      recordDiagnostic({
        category: "headless_sms",
        severity: "info",
        code: "HEADLESS_SMS_SKIPPED_NO_BUSINESS",
        message: "Skipped headless SMS task without an active authenticated business.",
      });
      return false;
    }
    await (deps?.handleMessage ?? onBackgroundMessage)(data, deps?.ports);
    await (deps?.flushSync ?? flushPendingRemoteSync)();
    return true;
  } catch (err) {
    recordDiagnostic({
      category: "headless_sms",
      severity: "error",
      code: "HEADLESS_SMS_TASK_FAILED",
      error: err,
      context: {
        hasBody: Boolean(data?.body),
        hasSender: Boolean(data?.originatingAddress),
      },
    });
    return false;
  }
}
