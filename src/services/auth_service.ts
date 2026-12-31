import { expo } from "@/../app.json";
import { supabase } from "@/lib/supabase/client";
import type { ActiveBusinessMemberProfile } from "@/models/business_member";
import { businessProvider$ } from "@/providers/business_provider";
import { formatUserFriendlyError } from "@/utils/error_formatter";
import {
  GoogleSignin,
  isCancelledResponse,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
  type SignInResponse,
} from "@react-native-google-signin/google-signin";
import type {
  AuthChangeEvent,
  AuthError,
  Session,
} from "@supabase/supabase-js";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";

export type AuthStateEvent =
  | "SIGNED_IN"
  | "SIGNED_OUT"
  | "TOKEN_REFRESHED"
  | "USER_DELETED";

export interface AuthClientPort {
  signInWithIdToken?: (credentials: {
    provider: "google";
    token: string;
  }) => Promise<{ data: { session: Session | null }; error: AuthError | null }>;
  signInWithPassword?: (credentials: {
    email: string;
    password: string;
  }) => Promise<{ data: { session: Session | null }; error: AuthError | null }>;
  updateUser?: (attributes: {
    password?: string;
  }) => Promise<{ data: { user: unknown }; error: AuthError | null }>;
  signInWithOAuth: (params: {
    provider: "google";
    options: {
      redirectTo: string;
      queryParams?: Record<string, string>;
      skipBrowserRedirect?: boolean;
    };
  }) => Promise<{ data: { url: string | null }; error: AuthError | null }>;
  setSession: (tokens: {
    access_token: string;
    refresh_token: string;
  }) => Promise<{ data: { session: Session | null }; error: AuthError | null }>;
  signOut: () => Promise<{ error: AuthError | null }>;
  getSession: () => Promise<{
    data: { session: Session | null };
    error: AuthError | null;
  }>;
  onAuthStateChange: (
    callback: (event: AuthChangeEvent, session: Session | null) => void,
  ) => {
    data: { subscription: { unsubscribe: () => void } };
  };
}

export interface NativeGoogleSignInPort {
  configure: (options: { webClientId: string }) => void;
  hasPlayServices: (options?: {
    showPlayServicesUpdateDialog: boolean;
  }) => Promise<boolean>;
  signIn: () => Promise<SignInResponse>;
  signOut: () => Promise<unknown>;
}

export interface WebBrowserPort {
  openAuthSessionAsync: (
    url: string,
    redirectUrl: string,
    options?: { showInRecents?: boolean },
  ) => Promise<{ type: string; url?: string }>;
}

export type GoogleSignInresult =
  | { status: "signed_in"; session: Session; method: "native" | "oauth" }
  | { status: "canceled" }
  | { status: "error"; message: string };

export interface AuthStateHandlers {
  onSignedIn?: (session: Session | null) => void;
  onSignedOut?: () => void;
  onTokenRefreshed?: (session: Session | null) => void;
  onUserDeleted?: () => void;
}

export function buildGoogleAuthRedirectUri(scheme = expo.scheme): string {
  return `${scheme}://google-auth`;
}

const GENERIC_AUTH_MESSAGE =
  "Something went wrong while signing in. Please check your internet connection and try again.";

/**
 * Translates raw Supabase, Google Sign-In, or `fetch` errors into plain-language
 * messages suitable for non-technical users.
 */
export function formatUserFriendlyAuthError(rawError: unknown): string {
  return formatUserFriendlyError(rawError, GENERIC_AUTH_MESSAGE);
}

export function extractOAuthParamsFromUrl(url: string): {
  accessToken: string | null;
  refreshToken: string | null;
  error: string | null;
  errorDescription: string | null;
} {
  const parsedUrl = new URL(url);
  const hashParams = new URLSearchParams(
    parsedUrl.hash.startsWith("#") ? parsedUrl.hash.slice(1) : parsedUrl.hash,
  );
  const queryParams = parsedUrl.searchParams;

  const getParam = (key: string): string | null =>
    hashParams.get(key) ?? queryParams.get(key);

  return {
    accessToken: getParam("access_token"),
    refreshToken: getParam("refresh_token"),
    error: getParam("error"),
    errorDescription: getParam("error_description"),
  };
}

const defaultNativeGooglePort: NativeGoogleSignInPort = {
  configure: (options) => GoogleSignin.configure(options),
  hasPlayServices: (options) => GoogleSignin.hasPlayServices(options),
  signIn: () => GoogleSignin.signIn(),
  signOut: () => GoogleSignin.signOut(),
};

const defaultWebBrowserPort: WebBrowserPort = {
  openAuthSessionAsync: (url, redirectUrl, options) =>
    WebBrowser.openAuthSessionAsync(url, redirectUrl, options),
};

function getDefaultAuthPort(): AuthClientPort {
  return supabase.auth as unknown as AuthClientPort;
}

async function tryNativeGoogleSignIn(params: {
  auth: AuthClientPort;
  nativeGoogle: NativeGoogleSignInPort;
  webClientId: string;
}): Promise<GoogleSignInresult | "fallback_to_oauth"> {
  const { auth, nativeGoogle, webClientId } = params;
  if (!auth.signInWithIdToken) {
    return "fallback_to_oauth";
  }

  try {
    nativeGoogle.configure({ webClientId });
    const hasPlayServices = await nativeGoogle.hasPlayServices({
      showPlayServicesUpdateDialog: false,
    });
    if (!hasPlayServices) {
      return "fallback_to_oauth";
    }

    const response = await nativeGoogle.signIn();
    if (isCancelledResponse(response)) {
      return { status: "canceled" };
    }
    if (!isSuccessResponse(response)) {
      return { status: "error", message: "Google sign-in did not succeed." };
    }

    const idToken = response.data.idToken;
    if (!idToken) {
      return {
        status: "error",
        message: "Google sign-in did not return an ID token.",
      };
    }

    const { data, error } = await auth.signInWithIdToken({
      provider: "google",
      token: idToken,
    });
    if (error || !data.session) {
      return {
        status: "error",
        message: formatUserFriendlyAuthError(
          error?.message ?? "Supabase could not verify Google token.",
        ),
      };
    }

    return { status: "signed_in", session: data.session, method: "native" };
  } catch (err) {
    if (isErrorWithCode(err)) {
      if (err.code === statusCodes.SIGN_IN_CANCELLED) {
        return { status: "canceled" };
      }
      if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        return "fallback_to_oauth";
      }
      if (err.code === statusCodes.IN_PROGRESS) {
        return {
          status: "error",
          message: "Sign-in is already in progress. Please wait a moment.",
        };
      }
    }
    return {
      status: "error",
      message: formatUserFriendlyAuthError(err),
    };
  }
}

async function signInWithGoogleOAuthFallback(params: {
  auth: AuthClientPort;
  webBrowser: WebBrowserPort;
  scheme: string;
}): Promise<GoogleSignInresult> {
  const { auth, webBrowser, scheme } = params;
  const redirectTo = buildGoogleAuthRedirectUri(scheme);

  let data: { url: string | null };
  let error: AuthError | null;
  try {
    const res = await auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo,
        queryParams: { prompt: "consent" },
        skipBrowserRedirect: true,
      },
    });
    data = res.data;
    error = res.error;
  } catch (err) {
    return {
      status: "error",
      message: formatUserFriendlyAuthError(err),
    };
  }

  if (error || !data.url) {
    return {
      status: "error",
      message: formatUserFriendlyAuthError(
        error?.message ?? "Could not start Google OAuth flow.",
      ),
    };
  }

  let outcome: { type: string; url?: string };
  try {
    outcome = await webBrowser.openAuthSessionAsync(data.url, redirectTo);
  } catch (err) {
    return {
      status: "error",
      message: formatUserFriendlyAuthError(err),
    };
  }

  if (outcome.type !== "success" || !outcome.url) {
    return { status: "canceled" };
  }

  const parsed = extractOAuthParamsFromUrl(outcome.url);
  if (parsed.error || parsed.errorDescription) {
    return {
      status: "error",
      message:
        parsed.errorDescription ??
        formatUserFriendlyAuthError(parsed.error ?? "OAuth error."),
    };
  }

  if (!parsed.accessToken || !parsed.refreshToken) {
    return {
      status: "error",
      message: formatUserFriendlyAuthError(
        "OAuth callback did not include session tokens.",
      ),
    };
  }

  let sessionRes: { data: { session: Session | null }; error: AuthError | null };
  try {
    sessionRes = await auth.setSession({
      access_token: parsed.accessToken,
      refresh_token: parsed.refreshToken,
    });
  } catch (err) {
    return {
      status: "error",
      message: formatUserFriendlyAuthError(err),
    };
  }

  if (sessionRes.error || !sessionRes.data.session) {
    return {
      status: "error",
      message: formatUserFriendlyAuthError(
        sessionRes.error?.message ?? "Failed to establish session.",
      ),
    };
  }

  return {
    status: "signed_in",
    session: sessionRes.data.session,
    method: "oauth",
  };
}

/**
 * Signs in with Google using native Google Sign-In when Play Services is
 * available, automatically falling back to Supabase browser OAuth on GMS-less
 * devices (such as HMS-only Huawei phones).
 */
export async function signInWithGoogle(options?: {
  auth?: AuthClientPort;
  nativeGoogle?: NativeGoogleSignInPort;
  webBrowser?: WebBrowserPort;
  webClientId?: string;
  scheme?: string;
}): Promise<GoogleSignInresult> {
  const auth = options?.auth ?? getDefaultAuthPort();
  const webBrowser = options?.webBrowser ?? defaultWebBrowserPort;
  const scheme = options?.scheme ?? expo.scheme;
  const webClientId =
    options?.webClientId ??
    process.env.EXPO_PUBLIC_GOOGLE_AUTH_WEB_CLIENT_ID?.trim() ??
    "";

  const shouldTryNative =
    webClientId.length > 0 &&
    (options?.nativeGoogle !== undefined || Platform.OS !== "web");

  if (shouldTryNative) {
    const nativeresult = await tryNativeGoogleSignIn({
      auth,
      nativeGoogle: options?.nativeGoogle ?? defaultNativeGooglePort,
      webClientId,
    });
    if (nativeresult !== "fallback_to_oauth") {
      return nativeresult;
    }
  }

  return signInWithGoogleOAuthFallback({ auth, webBrowser, scheme });
}

export async function signOut(options?: {
  auth?: AuthClientPort;
  nativeGoogle?: NativeGoogleSignInPort;
}): Promise<{ ok: boolean; errorMessage: string | null }> {
  const auth = options?.auth ?? getDefaultAuthPort();
  const nativeGoogle = options?.nativeGoogle ?? defaultNativeGooglePort;

  const { error } = await auth.signOut();
  try {
    await nativeGoogle.signOut();
  } catch {
    // Ignore native signOut errors on GMS-less devices or browser-only sessions.
  }

  if (error) {
    return { ok: false, errorMessage: error.message };
  }
  return { ok: true, errorMessage: null };
}

export async function getSession(options?: {
  auth?: AuthClientPort;
}): Promise<{ session: Session | null; errorMessage: string | null }> {
  const auth = options?.auth ?? getDefaultAuthPort();
  const { data, error } = await auth.getSession();
  if (error) {
    return { session: null, errorMessage: error.message };
  }
  return { session: data.session, errorMessage: null };
}

export async function getAuthClaims(): Promise<{
  claims: Record<string, unknown> | null;
  errorMessage: string | null;
}> {
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (error) {
      return {
        claims: null,
        errorMessage: formatUserFriendlyAuthError(error.message),
      };
    }
    return {
      claims: (data?.claims as Record<string, unknown> | undefined) ?? null,
      errorMessage: null,
    };
  } catch (err) {
    return {
      claims: null,
      errorMessage: formatUserFriendlyAuthError(err),
    };
  }
}

export type { ActiveBusinessMemberProfile };

export type StaffSignInResult =
  | { status: "signed_in"; session: Session }
  | { status: "error"; message: string };

/**
 * Signs in a staff member using Odoo-style 2-field credentials
 * (`<name>@<normalized_code>.com` + `password`).
 */
export async function signInWithStaffCredentials(
  params: { staffEmail: string; password: string },
  options?: { auth?: AuthClientPort },
): Promise<StaffSignInResult> {
  const auth = options?.auth ?? getDefaultAuthPort();
  if (!auth.signInWithPassword) {
    return {
      status: "error",
      message: "Password sign-in is not available.",
    };
  }

  const email = params.staffEmail.trim().toLowerCase();
  try {
    const { data, error } = await auth.signInWithPassword({
      email,
      password: params.password,
    });
    if (error || !data.session) {
      const rawMessage = error?.message ?? "Invalid login credentials";
      const friendly = /invalid login credentials/i.test(rawMessage)
        ? "Invalid staff email or password. Please check your credentials and try again."
        : formatUserFriendlyAuthError(rawMessage);
      return {
        status: "error",
        message: friendly,
      };
    }

    return {
      status: "signed_in",
      session: data.session,
    };
  } catch (err) {
    return {
      status: "error",
      message: formatUserFriendlyAuthError(err),
    };
  }
}

/**
 * Updates the signed-in user's password via Supabase Auth and clears
 * `must_change_password` via `complete_staff_password_rotation` RPC when
 * requested (default `true`).
 */
export async function updateStaffPassword(
  params: { newPassword: string; clearMustChangePassword?: boolean },
  options?: {
    auth?: AuthClientPort;
    clearMustChangeRpc?: () => Promise<{ error: { message: string } | null }>;
  },
): Promise<{ ok: boolean; errorMessage: string | null }> {
  const auth = options?.auth ?? getDefaultAuthPort();
  if (!auth.updateUser) {
    return {
      ok: false,
      errorMessage: "Password update is not available.",
    };
  }

  try {
    const { error } = await auth.updateUser({ password: params.newPassword });
    if (error) {
      return {
        ok: false,
        errorMessage: formatUserFriendlyAuthError(error.message),
      };
    }

    if (params.clearMustChangePassword !== false) {
      const clearRpc =
        options?.clearMustChangeRpc ??
        (async () => {
          const res = await supabase.rpc("complete_staff_password_rotation");
          return { error: res.error ? { message: res.error.message } : null };
        });

      const rpcRes = await clearRpc();
      if (rpcRes.error) {
        return {
          ok: false,
          errorMessage: formatUserFriendlyAuthError(rpcRes.error.message),
        };
      }

      const currentMember = businessProvider$.activeMember.peek();
      if (currentMember) {
        businessProvider$.activeMember.set({
          ...currentMember,
          must_change_password: false,
        });
      }
    }

    return { ok: true, errorMessage: null };
  } catch (err) {
    return {
      ok: false,
      errorMessage: formatUserFriendlyAuthError(err),
    };
  }
}

const BUSINESS_MEMBER_SELECT_COLUMNS =
  "id, business_id, role, display_name, status, transaction_visibility_window, is_sms_source, must_change_password";

export async function fetchBusinessMembershipForUser(
  userId: string,
  businessId?: string,
): Promise<{
  member: ActiveBusinessMemberProfile | null;
  errorMessage: string | null;
}> {
  try {
    let query = supabase
      .from("business_members")
      .select(BUSINESS_MEMBER_SELECT_COLUMNS)
      .eq("user_id", userId)
      .order("created_at", { ascending: true });

    if (typeof (query as { limit?: unknown }).limit === "function") {
      query = query.limit(1);
    }

    if (businessId) {
      query = query.eq("business_id", businessId);
    }

    const { data, error } = await query.maybeSingle();
    if (error) {
      return { member: null, errorMessage: error.message };
    }
    return {
      member: (data as ActiveBusinessMemberProfile | null) ?? null,
      errorMessage: null,
    };
  } catch (err) {
    return {
      member: null,
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function fetchActiveBusinessMembership(
  userId: string,
): Promise<ActiveBusinessMemberProfile | null> {
  const { data } = await supabase
    .from("business_members")
    .select(BUSINESS_MEMBER_SELECT_COLUMNS)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  return (data as ActiveBusinessMemberProfile | null) ?? null;
}

export function onAuthStateChange(
  handlers: AuthStateHandlers,
  options?: { auth?: AuthClientPort },
): { unsubscribe: () => void } {
  const auth = options?.auth ?? getDefaultAuthPort();
  const {
    data: { subscription },
  } = auth.onAuthStateChange((event, session) => {
    switch (event as string) {
      case "SIGNED_IN":
        handlers.onSignedIn?.(session);
        break;
      case "TOKEN_REFRESHED":
        handlers.onTokenRefreshed?.(session);
        break;
      case "SIGNED_OUT":
        handlers.onSignedOut?.();
        break;
      case "USER_DELETED":
        handlers.onUserDeleted?.();
        break;
    }
  });

  return {
    unsubscribe: () => subscription.unsubscribe(),
  };
}
