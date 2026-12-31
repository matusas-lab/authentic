import {
  BootstrapFailure,
  type BootstrapPhase,
  bootstrapApp,
  getBootstrapPhaseLabel,
} from "@/bootstrap/app_bootstrap";
import { AnimatedSplashOverlay } from "@/components/animated-icon";
import {
  AppErrorBoundary,
  AppErrorFallback,
  BootstrapFailureRecovery,
} from "@/components/app-error-boundary";
import { FinanceLockSurface } from "@/components/finance-lock-surface";
import { useAuthContext } from "@/hooks/use-auth-context";
import AuthProvider from "@/providers/auth_provider";
import {
  businessProvider$,
  canIngestSms$,
  mustChangePassword$,
  resolveTamaguiThemeName,
  themeMode$,
} from "@/providers/business_provider";
import {
  type BiometricSupportInfo,
  authenticateForAppUnlock,
  checkBiometricSupport,
} from "@/services/biometric_auth_service";
import {
  businessContextBridgeState$,
  isRealAuthenticatedBusinessId,
  restoreActiveBusinessContext,
} from "@/services/business_context_bridge";
import { startNotificationResponseListener } from "@/services/notification_service";
import { startRemoteSyncListener } from "@/services/remote_sync_service";
import { startSmsIngestion } from "@/services/sms_service";
import {
  installGlobalErrorHandlers,
  recordDiagnostic,
} from "@/utils/device_diagnostics";
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
} from "@expo-google-fonts/inter";
import { InstrumentSans_700Bold } from "@expo-google-fonts/instrument-sans";
import { Jost_600SemiBold } from "@expo-google-fonts/jost";
import {
  SpaceGrotesk_400Regular,
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
} from "@expo-google-fonts/space-grotesk";
import { useSelector } from "@legendapp/state/react";
import { useFonts } from "expo-font";
import {
  DarkTheme,
  DefaultTheme,
  type ErrorBoundaryProps,
  Stack,
  ThemeProvider,
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, useColorScheme } from "react-native";
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import { TamaguiProvider, Theme } from "tamagui";
import tamaguiConfig from "../../tamagui.config";

installGlobalErrorHandlers();
void SplashScreen.preventAutoHideAsync().catch(() => {});

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const colorScheme = useColorScheme();
  const themeMode = useSelector(() => themeMode$.get());
  const themeName = resolveTamaguiThemeName(themeMode, colorScheme);

  useEffect(() => {
    recordDiagnostic({
      category: "ui_render",
      severity: "error",
      code: "EXPO_ROUTER_ERROR_BOUNDARY",
      error,
    });
  }, [error]);

  return (
    <TamaguiProvider config={tamaguiConfig} defaultTheme={themeName}>
      <Theme name={themeName}>
        <AppErrorFallback error={error} onRetry={retry} />
      </Theme>
    </TamaguiProvider>
  );
}

function useBusinessGate() {
  const { isLoggedIn, isLoading: isAuthLoading } = useAuthContext();
  const bridgeStatus = useSelector(() =>
    businessContextBridgeState$.status.get(),
  );
  const needsOnboarding = useSelector(() =>
    businessContextBridgeState$.needsOnboarding.get(),
  );
  const activeBusinessId = useSelector(() =>
    businessProvider$.activeBusinessId.get(),
  );
  const mustChangePassword = useSelector(() => mustChangePassword$.get());
  const canIngestSms = useSelector(() => canIngestSms$.get());
  const hasRealBusiness = isRealAuthenticatedBusinessId(activeBusinessId);
  const isRestoringBusiness =
    isLoggedIn &&
    !needsOnboarding &&
    !hasRealBusiness &&
    (bridgeStatus === "idle" || bridgeStatus === "restoring");

  return {
    isLoggedIn,
    isAuthLoading,
    needsOnboarding,
    hasRealBusiness,
    mustChangePassword,
    canIngestSms,
    bridgeStatus,
    hasActiveBusiness: isLoggedIn && !needsOnboarding && hasRealBusiness,
    isRestoringBusiness,
  };
}

function useRootSyncAndSmsEffects(params: {
  phase: string;
  effectiveAuthStatus: string;
  hasActiveBusiness: boolean;
  mustChangePassword: boolean;
  canIngestSms: boolean;
  bridgeStatus: string;
}) {
  const {
    phase,
    effectiveAuthStatus,
    hasActiveBusiness,
    mustChangePassword,
    canIngestSms,
    bridgeStatus,
  } = params;

  useEffect(() => {
    if (phase !== "ready" || !hasActiveBusiness || mustChangePassword) return;

    const handle = startRemoteSyncListener({ syncCatalogsOnStart: false });
    const notifSub = startNotificationResponseListener();
    return () => {
      handle.stop();
      notifSub.remove();
    };
  }, [phase, hasActiveBusiness, mustChangePassword]);

  useEffect(() => {
    if (
      phase !== "ready" ||
      effectiveAuthStatus !== "unlocked" ||
      !hasActiveBusiness ||
      mustChangePassword ||
      !canIngestSms ||
      bridgeStatus === "restoring"
    ) {
      return;
    }

    let cancelled = false;
    let stopIngestion: (() => void) | null = null;

    void startSmsIngestion()
      .then((handle) => {
        if (cancelled) {
          handle.stop();
          return;
        }
        stopIngestion = handle.stop;
        if (!handle.granted && handle.errorMessage) {
          recordDiagnostic({
            category: "sms_ingestion",
            severity: "warn",
            code: handle.errorCode ?? "SMS_INGESTION_NOT_GRANTED",
            message: handle.errorMessage,
          });
        }
      })
      .catch((err: unknown) => {
        recordDiagnostic({
          category: "sms_ingestion",
          severity: "error",
          code: "SMS_INGESTION_START_FAILED",
          error: err,
        });
      });

    return () => {
      cancelled = true;
      stopIngestion?.();
    };
  }, [
    phase,
    effectiveAuthStatus,
    hasActiveBusiness,
    mustChangePassword,
    canIngestSms,
    bridgeStatus,
  ]);
}

function RootNavigator() {
  const {
    isLoggedIn,
    needsOnboarding,
    hasRealBusiness,
    mustChangePassword,
    isRestoringBusiness,
  } = useBusinessGate();

  if (isRestoringBusiness) {
    return (
      <FinanceLockSurface
        statusText="Loading your business..."
        showProgressIndicator
        testID="business-restoring-surface"
      />
    );
  }

  if (isLoggedIn && !needsOnboarding && !hasRealBusiness) {
    return (
      <FinanceLockSurface
        statusText="Unable to load your business offline."
        unlockPromptText="Tap to retry"
        onUnlockPress={() => void restoreActiveBusinessContext()}
        testID="offline-no-cache-surface"
      />
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected
        guard={
          isLoggedIn &&
          !needsOnboarding &&
          hasRealBusiness &&
          !mustChangePassword
        }
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="bank/[bankId]" />
        <Stack.Screen name="account/[accountId]" />
        <Stack.Screen name="reparse-outcome" />
      </Stack.Protected>
      <Stack.Protected
        guard={
          isLoggedIn &&
          !needsOnboarding &&
          hasRealBusiness &&
          mustChangePassword
        }
      >
        <Stack.Screen name="set-password" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={isLoggedIn && needsOnboarding}>
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!isLoggedIn}>
        <Stack.Screen name="login" options={{ headerShown: false }} />
        <Stack.Screen name="staff-login" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Screen name="google-auth" options={{ headerShown: false }} />
    </Stack>
  );
}

function RootLayoutShell({ themeName }: { themeName: "dark" | "light" }) {
  const {
    isLoggedIn,
    isAuthLoading,
    hasActiveBusiness,
    mustChangePassword,
    canIngestSms,
    bridgeStatus,
  } = useBusinessGate();

  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
    Jost_600SemiBold,
    InstrumentSans_700Bold,
    SpaceGrotesk_400Regular,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
  });
  const [phase, setPhase] = useState<BootstrapPhase>("preparing");
  const [failure, setFailure] = useState<BootstrapFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [authStatus, setAuthStatus] = useState<
    "checking" | "locked" | "unlocked"
  >("checking");
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [skipSplashOverlay, setSkipSplashOverlay] = useState(false);
  const bootstrapRunningRef = useRef(false);
  const authTriggeredForAttemptRef = useRef<number | null>(null);
  const splashHiddenRef = useRef(false);

  const triggerStartupUnlock = useCallback(
    async (precheckedSupport?: BiometricSupportInfo) => {
      setIsAuthenticating(true);
      setAuthMessage("Unlocking your finances...");
      try {
        const outcome = await authenticateForAppUnlock({
          support: precheckedSupport,
        });
        if (outcome.status === "unlocked") {
          setAuthStatus("unlocked");
          setAuthMessage(null);
        } else {
          setSkipSplashOverlay(true);
          setAuthStatus("locked");
          setAuthMessage(outcome.message);
        }
      } finally {
        setIsAuthenticating(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (bootstrapRunningRef.current) return;
    let cancelled = false;
    bootstrapRunningRef.current = true;

    bootstrapApp({
      onPhaseChanged: (nextPhase) => {
        if (cancelled) return;
        setPhase(nextPhase);
      },
    })
      .catch((err: unknown) => {
        if (cancelled) return;
        const wrapped =
          err instanceof BootstrapFailure
            ? err
            : new BootstrapFailure({ phase: "preparing", error: err });
        setSkipSplashOverlay(true);
        setFailure(wrapped);
      })
      .finally(() => {
        bootstrapRunningRef.current = false;
      });

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const shouldRenderSplashOverlay = Platform.OS !== "web" && !skipSplashOverlay;
  const effectiveAuthStatus =
    !isAuthLoading && !isLoggedIn ? "unlocked" : authStatus;

  useEffect(() => {
    const fontsReady = fontsLoaded || fontError;
    if (!fontsReady || splashHiddenRef.current) return;
    if (!failure && isAuthLoading) return;

    const overlayWillHideSplash =
      shouldRenderSplashOverlay &&
      !failure &&
      phase === "ready" &&
      !isAuthLoading &&
      effectiveAuthStatus === "unlocked";

    if (
      !overlayWillHideSplash &&
      (failure ||
        (phase === "ready" &&
          !isAuthLoading &&
          effectiveAuthStatus !== "checking"))
    ) {
      splashHiddenRef.current = true;
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [
    phase,
    isAuthLoading,
    effectiveAuthStatus,
    failure,
    fontsLoaded,
    fontError,
    shouldRenderSplashOverlay,
  ]);

  useEffect(() => {
    if (
      phase !== "ready" ||
      isAuthLoading ||
      !isLoggedIn ||
      (!fontsLoaded && !fontError)
    ) {
      return;
    }
    if (authTriggeredForAttemptRef.current === attempt) return;
    authTriggeredForAttemptRef.current = attempt;

    let cancelled = false;
    void checkBiometricSupport().then((support) => {
      if (cancelled) return;
      if (!support.isDeviceLockEnrolled) {
        setAuthStatus("unlocked");
        setAuthMessage(null);
        return;
      }
      setSkipSplashOverlay(true);
      setAuthStatus("locked");
      void triggerStartupUnlock(support);
    });

    return () => {
      cancelled = true;
    };
  }, [
    phase,
    isAuthLoading,
    isLoggedIn,
    fontsLoaded,
    fontError,
    attempt,
    triggerStartupUnlock,
  ]);

  useRootSyncAndSmsEffects({
    phase,
    effectiveAuthStatus,
    hasActiveBusiness,
    mustChangePassword,
    canIngestSms,
    bridgeStatus,
  });

  const isAuthBusy = effectiveAuthStatus === "checking" || isAuthenticating;

  const isBootReady =
    !failure &&
    phase === "ready" &&
    !isAuthLoading &&
    (fontsLoaded || Boolean(fontError)) &&
    effectiveAuthStatus === "unlocked";

  if (failure) {
    return (
      <BootstrapFailureRecovery
        failure={failure}
        onRetry={() => {
          setFailure(null);
          setPhase("preparing");
          setAuthStatus("checking");
          setAuthMessage(null);
          setAttempt((prev) => prev + 1);
        }}
      />
    );
  }

  if (!isBootReady && effectiveAuthStatus === "locked") {
    return (
      <FinanceLockSurface
        statusText={
          authMessage ??
          (isAuthBusy
            ? "Unlocking your finances..."
            : "Your finances are locked")
        }
        unlockPromptText={!isAuthBusy ? "Tap to unlock" : undefined}
        showProgressIndicator={isAuthBusy}
        onUnlockPress={
          !isAuthBusy ? () => void triggerStartupUnlock() : undefined
        }
        testID="startup-lock-surface"
      />
    );
  }

  if (!isBootReady && !shouldRenderSplashOverlay) {
    return attempt === 0 ? null : (
      <FinanceLockSurface
        statusText={getBootstrapPhaseLabel(phase === "ready" ? "ready" : phase)}
        showProgressIndicator
        testID="bootstrap-progress-surface"
      />
    );
  }

  return (
    <ThemeProvider value={themeName === "dark" ? DarkTheme : DefaultTheme}>
      <AppErrorBoundary>
        {shouldRenderSplashOverlay ? (
          <AnimatedSplashOverlay ready={isBootReady} />
        ) : null}
        {isBootReady ? <RootNavigator /> : null}
        <StatusBar style={themeName === "dark" ? "light" : "dark"} />
      </AppErrorBoundary>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const themeMode = useSelector(() => themeMode$.get());
  const themeName = resolveTamaguiThemeName(themeMode, colorScheme);

  return (
    <SafeAreaProvider
      initialMetrics={
        initialWindowMetrics ?? {
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }
      }
    >
      <TamaguiProvider config={tamaguiConfig} defaultTheme={themeName}>
        <Theme name={themeName}>
          <AuthProvider>
            <RootLayoutShell themeName={themeName} />
          </AuthProvider>
        </Theme>
      </TamaguiProvider>
    </SafeAreaProvider>
  );
}
