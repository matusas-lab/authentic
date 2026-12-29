// auth_service.test.ts
import {
  type AuthClientPort,
  type AuthStateEvent,
  type NativeGoogleSignInPort,
  type WebBrowserPort,
  buildGoogleAuthRedirectUri,
  extractOAuthParamsFromUrl,
  formatUserFriendlyAuthError,
  getSession,
  onAuthStateChange,
  signInWithGoogle,
  signOut,
} from "@/services/auth_service";
import type {
  AuthChangeEvent,
  AuthError,
  Session,
} from "@supabase/supabase-js";
import { resetDiagnosticsForTests } from "../../utils/device_diagnostics";

jest.mock("@/lib/supabase/client", () => ({
  supabase: { auth: {} },
}));

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    access_token: "access-token-123",
    refresh_token: "refresh-token-456",
    expires_in: 3600,
    token_type: "bearer",
    user: {
      id: "user-uuid-1",
      app_metadata: {},
      user_metadata: { full_name: "Owner Test" },
      aud: "authenticated",
      created_at: "2026-12-24T12:00:00.000Z",
      email: "owner@example.com",
    },
    ...overrides,
  };
}

function createFakeAuthPort(initialSession: Session | null = null) {
  let currentSession = initialSession;
  const listeners = new Set<
    (event: AuthChangeEvent, session: Session | null) => void
  >();

  const signInWithIdToken = jest.fn<
    ReturnType<NonNullable<AuthClientPort["signInWithIdToken"]>>,
    Parameters<NonNullable<AuthClientPort["signInWithIdToken"]>>
  >(async ({ token }) => {
    currentSession = makeSession({ access_token: `id-tok:${token}` });
    return { data: { session: currentSession }, error: null };
  });

  const signInWithOAuth = jest.fn<
    ReturnType<AuthClientPort["signInWithOAuth"]>,
    Parameters<AuthClientPort["signInWithOAuth"]>
  >(async () => ({
    data: {
      url: "https://icereyywmbcgbfnvapgj.supabase.co/auth/v1/authorize?provider=google",
    },
    error: null,
  }));

  const setSession = jest.fn<
    ReturnType<AuthClientPort["setSession"]>,
    Parameters<AuthClientPort["setSession"]>
  >(async ({ access_token, refresh_token }) => {
    currentSession = makeSession({ access_token, refresh_token });
    return { data: { session: currentSession }, error: null };
  });

  const signOutFn = jest.fn<ReturnType<AuthClientPort["signOut"]>, []>(
    async () => {
      currentSession = null;
      return { error: null };
    },
  );

  const getSessionFn = jest.fn<ReturnType<AuthClientPort["getSession"]>, []>(
    async () => ({
      data: { session: currentSession },
      error: null,
    }),
  );

  const onAuthStateChangeFn: AuthClientPort["onAuthStateChange"] = (cb) => {
    listeners.add(cb);
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            listeners.delete(cb);
          },
        },
      },
    };
  };

  const port: AuthClientPort = {
    signInWithIdToken,
    signInWithOAuth,
    setSession,
    signOut: signOutFn,
    getSession: getSessionFn,
    onAuthStateChange: onAuthStateChangeFn,
  };

  return {
    port,
    signInWithIdToken,
    signInWithOAuth,
    setSession,
    signOut: signOutFn,
    getSession: getSessionFn,
    emit(event: AuthStateEvent, session: Session | null) {
      for (const cb of listeners) {
        cb(event as AuthChangeEvent, session);
      }
    },
    listenerCount: () => listeners.size,
  };
}

describe("auth_service (Google OAuth & Supabase Auth)", () => {
  beforeEach(() => {
    resetDiagnosticsForTests();
  });

  it("completes Google OAuth via signInWithOAuth -> openAuthSessionAsync -> setSession", async () => {
    const fakeAuth = createFakeAuthPort();
    const openAuthSessionAsync = jest.fn<
      ReturnType<WebBrowserPort["openAuthSessionAsync"]>,
      Parameters<WebBrowserPort["openAuthSessionAsync"]>
    >(async () => ({
      type: "success",
      url: "authlegend://google-auth#access_token=tok_abc&refresh_token=ref_xyz&token_type=bearer",
    }));

    const outcome = await signInWithGoogle({
      auth: fakeAuth.port,
      webBrowser: { openAuthSessionAsync },
      webClientId: "",
      scheme: "authlegend",
    });

    expect(fakeAuth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: "authlegend://google-auth",
        queryParams: { prompt: "consent" },
        skipBrowserRedirect: true,
      },
    });
    expect(openAuthSessionAsync).toHaveBeenCalledWith(
      "https://icereyywmbcgbfnvapgj.supabase.co/auth/v1/authorize?provider=google",
      "authlegend://google-auth",
    );
    expect(fakeAuth.setSession).toHaveBeenCalledWith({
      access_token: "tok_abc",
      refresh_token: "ref_xyz",
    });
    expect(outcome.status).toBe("signed_in");
    if (outcome.status === "signed_in") {
      expect(outcome.session.access_token).toBe("tok_abc");
      expect(outcome.session.refresh_token).toBe("ref_xyz");
    }
  });

  it("uses native Google Sign-In when Play Services is available", async () => {
    const fakeAuth = createFakeAuthPort();
    const nativeGoogle: NativeGoogleSignInPort = {
      configure: jest.fn(),
      hasPlayServices: jest.fn(async () => true),
      signIn: jest.fn(async () => ({
        type: "success" as const,
        data: {
          idToken: "google-id-token-999",
          serverAuthCode: null,
          scopes: [],
          user: {
            id: "g-1",
            name: "Owner",
            email: "owner@example.com",
            photo: null,
            familyName: null,
            givenName: null,
          },
        },
      })),
      signOut: jest.fn(async () => null),
    };
    const openAuthSessionAsync = jest.fn();

    const outcome = await signInWithGoogle({
      auth: fakeAuth.port,
      nativeGoogle,
      webBrowser: { openAuthSessionAsync },
      webClientId: "web-client-123.apps.googleusercontent.com",
      scheme: "authlegend",
    });

    expect(nativeGoogle.configure).toHaveBeenCalledWith({
      webClientId: "web-client-123.apps.googleusercontent.com",
    });
    expect(fakeAuth.signInWithIdToken).toHaveBeenCalledWith({
      provider: "google",
      token: "google-id-token-999",
    });
    expect(openAuthSessionAsync).not.toHaveBeenCalled();
    expect(outcome.status).toBe("signed_in");
    if (outcome.status === "signed_in") {
      expect(outcome.method).toBe("native");
    }
  });

  it("falls back to browser OAuth when Play Services is unavailable (e.g., Huawei HMS)", async () => {
    const fakeAuth = createFakeAuthPort();
    const playServicesErr = Object.assign(
      new Error("Play services not available"),
      { code: "PLAY_SERVICES_NOT_AVAILABLE" },
    );
    const nativeGoogle: NativeGoogleSignInPort = {
      configure: jest.fn(),
      hasPlayServices: jest.fn(async () => {
        throw playServicesErr;
      }),
      signIn: jest.fn(),
      signOut: jest.fn(async () => null),
    };
    const openAuthSessionAsync = jest.fn<
      ReturnType<WebBrowserPort["openAuthSessionAsync"]>,
      Parameters<WebBrowserPort["openAuthSessionAsync"]>
    >(async () => ({
      type: "success",
      url: "authlegend://google-auth#access_token=hms_tok&refresh_token=hms_ref",
    }));

    const outcome = await signInWithGoogle({
      auth: fakeAuth.port,
      nativeGoogle,
      webBrowser: { openAuthSessionAsync },
      webClientId: "web-client-123.apps.googleusercontent.com",
      scheme: "authlegend",
    });

    expect(nativeGoogle.signIn).not.toHaveBeenCalled();
    expect(openAuthSessionAsync).toHaveBeenCalled();
    expect(outcome.status).toBe("signed_in");
    if (outcome.status === "signed_in") {
      expect(outcome.method).toBe("oauth");
      expect(outcome.session.access_token).toBe("hms_tok");
    }
  });

  it("returns canceled when native Google Sign-In is dismissed", async () => {
    const fakeAuth = createFakeAuthPort();
    const nativeGoogle: NativeGoogleSignInPort = {
      configure: jest.fn(),
      hasPlayServices: jest.fn(async () => true),
      signIn: jest.fn(async () => ({ type: "cancelled" as const, data: null })),
      signOut: jest.fn(async () => null),
    };

    const outcome = await signInWithGoogle({
      auth: fakeAuth.port,
      nativeGoogle,
      webClientId: "web-client-123.apps.googleusercontent.com",
    });

    expect(outcome).toEqual({ status: "canceled" });
    expect(fakeAuth.signInWithIdToken).not.toHaveBeenCalled();
  });

  it("returns canceled when the user dismisses the OAuth browser", async () => {
    const fakeAuth = createFakeAuthPort();
    const webBrowser: WebBrowserPort = {
      openAuthSessionAsync: async () => ({ type: "cancel" }),
    };

    const outcome = await signInWithGoogle({
      auth: fakeAuth.port,
      webBrowser,
      scheme: "authlegend",
    });

    expect(outcome).toEqual({ status: "canceled" });
    expect(fakeAuth.setSession).not.toHaveBeenCalled();
  });

  it("returns error when OAuth callback lacks tokens or returns an error param", async () => {
    const fakeAuth = createFakeAuthPort();
    const webBrowser: WebBrowserPort = {
      openAuthSessionAsync: async () => ({
        type: "success",
        url: "authlegend://google-auth#error=access_denied&error_description=User+denied+access",
      }),
    };

    const outcome = await signInWithGoogle({
      auth: fakeAuth.port,
      webBrowser,
      scheme: "authlegend",
    });

    expect(outcome).toEqual({
      status: "error",
      message: "User denied access",
    });
    expect(fakeAuth.setSession).not.toHaveBeenCalled();
  });

  it("restores an existing session via getSession and clears it via signOut", async () => {
    const existing = makeSession();
    const fakeAuth = createFakeAuthPort(existing);

    const restored = await getSession({ auth: fakeAuth.port });
    expect(restored).toEqual({ session: existing, errorMessage: null });

    const out = await signOut({ auth: fakeAuth.port });
    expect(out).toEqual({ ok: true, errorMessage: null });

    const afterSignOut = await getSession({ auth: fakeAuth.port });
    expect(afterSignOut).toEqual({ session: null, errorMessage: null });
  });

  it("surfaces Supabase auth errors on signOut cleanly", async () => {
    const fakeAuth = createFakeAuthPort(makeSession());
    fakeAuth.signOut.mockResolvedValueOnce({
      error: { message: "Network offline" } as AuthError,
    });

    const out = await signOut({ auth: fakeAuth.port });
    expect(out).toEqual({ ok: false, errorMessage: "Network offline" });
  });

  it("reacts to SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED, and USER_DELETED events and unsubscribes cleanly", () => {
    const fakeAuth = createFakeAuthPort();
    const session = makeSession();
    const seen: string[] = [];

    const handle = onAuthStateChange(
      {
        onSignedIn: (s) => seen.push(`SIGNED_IN:${s?.user.id ?? "none"}`),
        onTokenRefreshed: (s) =>
          seen.push(`TOKEN_REFRESHED:${s?.access_token ?? "none"}`),
        onSignedOut: () => seen.push("SIGNED_OUT"),
        onUserDeleted: () => seen.push("USER_DELETED"),
      },
      { auth: fakeAuth.port },
    );

    expect(fakeAuth.listenerCount()).toBe(1);

    fakeAuth.emit("SIGNED_IN", session);
    fakeAuth.emit("TOKEN_REFRESHED", makeSession({ access_token: "tok_new" }));
    fakeAuth.emit("SIGNED_OUT", null);
    fakeAuth.emit("USER_DELETED", null);

    expect(seen).toEqual([
      "SIGNED_IN:user-uuid-1",
      "TOKEN_REFRESHED:tok_new",
      "SIGNED_OUT",
      "USER_DELETED",
    ]);

    handle.unsubscribe();
    expect(fakeAuth.listenerCount()).toBe(0);
  });

  it("builds redirect URIs and parses both hash and query OAuth callback URLs", () => {
    expect(buildGoogleAuthRedirectUri("authlegend")).toBe(
      "authlegend://google-auth",
    );
    expect(
      extractOAuthParamsFromUrl(
        "authlegend://google-auth?access_token=q_tok&refresh_token=q_ref",
      ),
    ).toEqual({
      accessToken: "q_tok",
      refreshToken: "q_ref",
      error: null,
      errorDescription: null,
    });
  });

  it("maps raw network/canceled fetch errors to plain-language messages", () => {
    expect(
      formatUserFriendlyAuthError(
        new Error("fetch failed: Fetch request has been canceled"),
      ),
    ).toBe(
      "No internet connection. Please check your Wi-Fi or mobile data and try again.",
    );
    expect(formatUserFriendlyAuthError("Network request failed")).toBe(
      "No internet connection. Please check your Wi-Fi or mobile data and try again.",
    );
    expect(
      formatUserFriendlyAuthError("Google Play Services unavailable"),
    ).toBe(
      "We couldn't complete Google sign-in right now. Please try again in a moment.",
    );
    expect(
      formatUserFriendlyAuthError(
        "TypeError: Cannot read properties of undefined",
      ),
    ).toBe(
      "Something went wrong while signing in. Please check your internet connection and try again.",
    );
  });

  it("returns a plain-language offline message when OAuth throws or cancels due to Wi-Fi drop", async () => {
    const fakeAuth = createFakeAuthPort();
    fakeAuth.signInWithOAuth.mockRejectedValueOnce(
      new Error("fetch failed: Fetch request has been canceled"),
    );

    const outcome = await signInWithGoogle({
      auth: fakeAuth.port,
      webBrowser: {
        openAuthSessionAsync: async () => ({ type: "cancel" }),
      },
      scheme: "authlegend",
    });

    expect(outcome).toEqual({
      status: "error",
      message:
        "No internet connection. Please check your Wi-Fi or mobile data and try again.",
    });
  });
});
