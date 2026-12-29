import { signInWithGoogle } from "@/services/auth_service";
import { recordDiagnostic } from "@/utils/device_diagnostics";
import {
  extractRawErrorMessage,
  formatUserFriendlyError,
} from "@/utils/error_formatter";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useState } from "react";

WebBrowser.maybeCompleteAuthSession();

const SIGN_IN_FALLBACK_ERROR =
  "Something went wrong while signing in. Please try again.";

export function useGoogleSignIn() {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const reportSignInFailure = useCallback(
    (errorSource: unknown, diagnosticMessage: string, error?: unknown) => {
      setErrorMessage(
        formatUserFriendlyError(errorSource, SIGN_IN_FALLBACK_ERROR),
      );
      recordDiagnostic({
        category: "security",
        severity: "error",
        code: "GOOGLE_SIGN_IN_FAILED",
        ...(error !== undefined ? { error } : {}),
        message: diagnosticMessage,
      });
    },
    [],
  );

  const onSignInPress = useCallback(async () => {
    if (isSigningIn) return;
    setIsSigningIn(true);
    setErrorMessage(null);
    try {
      const outcome = await signInWithGoogle();
      if (outcome.status === "error") {
        reportSignInFailure(outcome.message, outcome.message);
      }
    } catch (err) {
      const rawMessage =
        extractRawErrorMessage(err) || "Google sign-in failed.";
      reportSignInFailure(err, rawMessage, err);
    } finally {
      setIsSigningIn(false);
    }
  }, [isSigningIn, reportSignInFailure]);

  useEffect(() => {
    void WebBrowser.warmUpAsync();
    return () => {
      void WebBrowser.coolDownAsync();
    };
  }, []);

  return {
    errorMessage,
    isSigningIn,
    onSignInPress,
  };
}
