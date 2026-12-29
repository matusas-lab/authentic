import { AuthContext } from "@/hooks/use-auth-context";
import {
  type ActiveBusinessMemberProfile,
  fetchActiveBusinessMembership,
  getAuthClaims,
} from "@/services/auth_service";
import {
  startAuthBusinessContextBridge,
} from "@/services/business_context_bridge";
import { recordDiagnostic } from "@/utils/device_diagnostics";
import { batch, observable } from "@legendapp/state";
import { observer } from "@legendapp/state/react";
import { PropsWithChildren, useEffect } from "react";

export interface AuthProviderState {
  claims: Record<string, unknown> | null | undefined;
  profile: ActiveBusinessMemberProfile | null | undefined;
  isLoading: boolean;
}

export const authState$ = observable<AuthProviderState>({
  claims: undefined,
  profile: undefined,
  isLoading: true,
});

const AuthProvider = observer(function AuthProvider({
  children,
}: PropsWithChildren) {
  const claims = authState$.claims.get();
  const profile = authState$.profile.get();
  const isLoading = authState$.isLoading.get();

  useEffect(() => {
    let cancelled = false;

    const syncAuthState = async () => {
      authState$.isLoading.set(true);
      const { claims: nextClaims, errorMessage } = await getAuthClaims();
      if (cancelled) return;

      if (errorMessage) {
        recordDiagnostic({
          category: "security",
          severity: "warn",
          code: "AUTH_CLAIMS_FETCH_FAILED",
          message: errorMessage,
        });
      }

      const sub = nextClaims?.sub;
      const member =
        typeof sub === "string" && sub.length > 0
          ? await fetchActiveBusinessMembership(sub)
          : null;
      if (cancelled) return;

      batch(() => {
        authState$.claims.set(nextClaims);
        authState$.profile.set(member);
        authState$.isLoading.set(false);
      });
    };

    void syncAuthState();

    const bridgeSubscription = startAuthBusinessContextBridge({
      onAuthChange: (event) => {
        if (__DEV__ && process.env.JEST_WORKER_ID === undefined) {
          console.log("Auth state changed:", { event });
        }
        void syncAuthState();
      },
    });

    return () => {
      cancelled = true;
      bridgeSubscription.unsubscribe();
    };
  }, []);

  return (
    <AuthContext.Provider
      value={{
        claims,
        isLoading,
        profile,
        isLoggedIn: claims !== undefined && claims !== null,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
});

export default AuthProvider;
