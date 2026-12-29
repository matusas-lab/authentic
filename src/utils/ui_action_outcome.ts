import * as Clipboard from "expo-clipboard";
import { Linking } from "react-native";
import {
  type DiagnosticCategory,
  recordDiagnostic,
} from "./device_diagnostics";
import { formatUserFriendlyError } from "./error_formatter";

export interface UiActionOutcome<T = void> {
  readonly ok: boolean;
  readonly data?: T;
  readonly errorMessage: string | null;
  readonly permissionDenied?: boolean;
}

export interface UiActionCheckFailure {
  readonly errorMessage: string;
  readonly permissionDenied?: boolean;
}

export function formatActionFailure(
  error: unknown,
  fallbackMessage: string,
): string {
  return formatUserFriendlyError(error, fallbackMessage);
}

export async function runUiAction<T>({
  fn,
  code,
  fallbackMessage,
  category = "ui_render",
  context,
  checkResult,
}: {
  readonly fn: () => Promise<T> | T;
  readonly code: string;
  readonly fallbackMessage: string;
  readonly category?: DiagnosticCategory;
  readonly context?: Record<string, string | number | boolean | null>;
  readonly checkResult?: (value: T) => UiActionCheckFailure | null;
}): Promise<UiActionOutcome<T>> {
  try {
    const data = await fn();
    const structuredFailure = checkResult?.(data);
    if (structuredFailure) {
      recordDiagnostic({
        category,
        severity: structuredFailure.permissionDenied ? "warn" : "error",
        code,
        message: structuredFailure.errorMessage,
        context: {
          ...context,
          permissionDenied: Boolean(structuredFailure.permissionDenied),
        },
      });
      return {
        ok: false,
        data,
        errorMessage: structuredFailure.errorMessage,
        permissionDenied: structuredFailure.permissionDenied,
      };
    }

    return {
      ok: true,
      data,
      errorMessage: null,
    };
  } catch (error) {
    const errorMessage = formatActionFailure(error, fallbackMessage);
    recordDiagnostic({
      category,
      severity: "error",
      code,
      message: errorMessage,
      error,
      context,
    });
    return {
      ok: false,
      errorMessage,
    };
  }
}

export async function openAppSystemSettings(): Promise<UiActionOutcome<void>> {
  return runUiAction({
    fn: () => Linking.openSettings(),
    code: "OPEN_SYSTEM_SETTINGS_FAILED",
    fallbackMessage:
      "Unable to open device settings automatically. Please open Android Settings > Apps > Authentic to grant permission.",
  });
}

export async function copyDiagnosticText(
  text: string,
): Promise<UiActionOutcome<boolean>> {
  return runUiAction({
    fn: () => Clipboard.setStringAsync(text),
    code: "CLIPBOARD_COPY_FAILED",
    fallbackMessage:
      "Could not copy diagnostic details to clipboard. You can select the text manually.",
    checkResult: (copied) =>
      copied
        ? null
        : {
            errorMessage:
              "Could not copy diagnostic details to clipboard. You can select the text manually.",
          },
  });
}
