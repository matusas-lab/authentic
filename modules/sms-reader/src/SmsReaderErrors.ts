import {
  SmsReadError,
  type SmsReadErrorCode,
  type SmsReadFailureClassification,
} from "./SmsReader.types";

function extractNativeCode(error: unknown): string | null {
  if (error instanceof SmsReadError) {
    return error.nativeCode ?? error.code;
  }
  if (error && typeof error === "object" && "code" in error) {
    const raw = (error as { code?: unknown }).code;
    return typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : null;
  }
  return null;
}

function extractMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim();
  }
  if (typeof error === "string" && error.trim().length > 0) {
    return error.trim();
  }
  return "Unknown SMS reader failure";
}

function mapNativeCodeToErrorCode(
  nativeCode: string | null,
  message: string,
): SmsReadErrorCode {
  switch (nativeCode) {
    case "ERR_SMS_PERMISSION_DENIED":
    case "PERMISSION_DENIED":
      return "PERMISSION_DENIED";
    case "ERR_SMS_MODULE_UNAVAILABLE":
    case "MODULE_UNAVAILABLE":
      return "MODULE_UNAVAILABLE";
    case "ERR_SMS_CONTEXT_UNAVAILABLE":
    case "CONTEXT_UNAVAILABLE":
      return "CONTEXT_UNAVAILABLE";
    case "ERR_SMS_CURSOR_NULL":
    case "CURSOR_NULL":
      return "CURSOR_NULL";
    case "ERR_SMS_CURSOR_READ_FAILED":
    case "CURSOR_READ_FAILED":
      return "CURSOR_READ_FAILED";
    case "ERR_SMS_QUERY_FAILED":
    case "QUERY_FAILED":
      return "QUERY_FAILED";
    default:
      break;
  }

  if (
    /permission\s*(?:deni|not\s*granted|required|reject)|read_sms|securityexception/i.test(
      message,
    )
  ) {
    return "PERMISSION_DENIED";
  }
  if (/module.*unavailable|requireNativeModule|SmsReader/i.test(message)) {
    return "MODULE_UNAVAILABLE";
  }
  if (/react context is unavailable/i.test(message)) {
    return "CONTEXT_UNAVAILABLE";
  }
  if (/null cursor/i.test(message)) {
    return "CURSOR_NULL";
  }
  if (/cursorwindow|sqliteblob|cursor row/i.test(message)) {
    return "CURSOR_READ_FAILED";
  }
  if (/failed to query sms|sqliteexception|contentresolver/i.test(message)) {
    return "QUERY_FAILED";
  }

  return "UNKNOWN";
}

/**
 * Normalizes any native or port SMS-read error into an `SmsReadError`.
 */
export function toSmsReadError(error: unknown): SmsReadError {
  if (error instanceof SmsReadError) {
    return error;
  }
  const nativeCode = extractNativeCode(error);
  const message = extractMessage(error);
  const code = mapNativeCodeToErrorCode(nativeCode, message);
  return new SmsReadError({
    code,
    message,
    nativeCode,
    cause: error,
  });
}

/**
 * Classifies any SMS inbox read failure into a structured outcome summary
 * separating permission denials from native/cursor/module failures.
 */
export function classifySmsReadFailure(
  error: unknown,
): SmsReadFailureClassification {
  const normalized = toSmsReadError(error);
  return {
    code: normalized.code,
    permissionDenied: normalized.code === "PERMISSION_DENIED",
    message:
      normalized.code === "PERMISSION_DENIED"
        ? "SMS permission is required to read bank messages."
        : normalized.message,
  };
}
