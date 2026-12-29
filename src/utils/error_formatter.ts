const DEFAULT_FRIENDLY_ERROR_MESSAGE =
  "Something went wrong. Please try again.";

export const OFFLINE_ERROR_MESSAGE =
  "No internet connection. Please check your Wi-Fi or mobile data and try again.";

export const SESSION_EXPIRED_ERROR_MESSAGE =
  "Your session has expired. Please sign in again.";

export const PERMISSION_DENIED_ERROR_MESSAGE =
  "You don't have permission to perform this action.";

export const STORAGE_FULL_ERROR_MESSAGE =
  "Your device storage is full. Please free up some space and try again.";

export const GOOGLE_SIGN_IN_UNAVAILABLE_MESSAGE =
  "We couldn't complete Google sign-in right now. Please try again in a moment.";

const NETWORK_ERROR_TOKENS = [
  "fetch failed",
  "fetch request has been canceled",
  "network request failed",
  "network_error",
  "network offline",
  "failed to fetch",
  "unable to resolve host",
  "timed out",
  "timeout",
  "econn",
  "enotfound",
  "aborted",
  "offline",
  "no internet",
] as const;

const SESSION_ERROR_TOKENS = [
  "jwt expired",
  "invalid jwt",
  "refresh_token_not_found",
  "session_not_found",
  "not authenticated",
] as const;

const PERMISSION_ERROR_TOKENS = [
  "42501",
  "row-level security",
  "permission denied",
] as const;

const STORAGE_ERROR_TOKENS = ["enospc", "storage full", "no space"] as const;

const GOOGLE_SERVICE_ERROR_TOKENS = [
  "play services",
  "developer_error",
  "id token",
  "verify google token",
] as const;

const TECHNICAL_JARGON_TOKENS = [
  "typeerror:",
  "syntaxerror:",
  "referenceerror:",
  "pgrst",
  "err_",
  "sql",
  "postgres",
  "supabase",
  "http ",
  "status code",
  "unexpected token",
  "cannot read propert",
  "undefined is not",
] as const;

export function extractRawErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message.trim();
  }
  if (typeof error === "string") {
    return error.trim();
  }
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    return (error as { message: string }).message.trim();
  }
  return "";
}

/**
 * Translates raw network, Supabase, Google Sign-In, storage, or runtime errors
 * into plain-language messages suitable for non-technical users across the app.
 */
export function formatUserFriendlyError(
  error: unknown,
  fallbackMessage: string = DEFAULT_FRIENDLY_ERROR_MESSAGE,
): string {
  const rawMessage = extractRawErrorMessage(error);
  if (!rawMessage) {
    return fallbackMessage;
  }

  const normalized = rawMessage.toLowerCase();

  if (NETWORK_ERROR_TOKENS.some((token) => normalized.includes(token))) {
    return OFFLINE_ERROR_MESSAGE;
  }
  if (SESSION_ERROR_TOKENS.some((token) => normalized.includes(token))) {
    return SESSION_EXPIRED_ERROR_MESSAGE;
  }
  if (PERMISSION_ERROR_TOKENS.some((token) => normalized.includes(token))) {
    return PERMISSION_DENIED_ERROR_MESSAGE;
  }
  if (STORAGE_ERROR_TOKENS.some((token) => normalized.includes(token))) {
    return STORAGE_FULL_ERROR_MESSAGE;
  }
  if (normalized.includes("already in progress")) {
    return "Sign-in is already in progress. Please wait a moment.";
  }
  if (GOOGLE_SERVICE_ERROR_TOKENS.some((token) => normalized.includes(token))) {
    return GOOGLE_SIGN_IN_UNAVAILABLE_MESSAGE;
  }
  if (TECHNICAL_JARGON_TOKENS.some((token) => normalized.includes(token))) {
    return fallbackMessage;
  }

  return rawMessage;
}
