import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
} from "@expo-google-fonts/inter";
import { useSelector } from "@legendapp/state/react";
import { useFonts } from "expo-font";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";
import { useColorScheme } from "react-native";
import { Button, TamaguiProvider, Text, Theme, YStack } from "tamagui";

import {
  BootstrapFailure,
  type BootstrapPhase,
  bootstrapApp,
  getBootstrapPhaseLabel,
} from "@/bootstrap/app_bootstrap";
import { AnimatedSplashOverlay } from "@/components/animated-icon";
import {
  resolveTamaguiThemeName,
  themeMode$,
} from "@/providers/business_provider";
import { startSmsIngestion } from "@/services/sms_service";
import tamaguiConfig from "../../tamagui.config";

SplashScreen.preventAutoHideAsync();

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const themeMode = useSelector(() => themeMode$.get());
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  });
  const [phase, setPhase] = useState<BootstrapPhase>("preparing");
  const [failure, setFailure] = useState<BootstrapFailure | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;

    bootstrapApp({
      onPhaseChanged: (nextPhase) => {
        if (cancelled) return;
        setPhase(nextPhase);
      },
    }).catch((err: unknown) => {
      if (cancelled) return;
      const wrapped =
        err instanceof BootstrapFailure
          ? err
          : new BootstrapFailure({ phase: "preparing", error: err });
      setFailure(wrapped);
    });

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  useEffect(() => {
    if ((phase === "ready" || failure) && (fontsLoaded || fontError)) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [phase, failure, fontsLoaded, fontError]);

  useEffect(() => {
    if (phase !== "ready") return;

    let cancelled = false;
    let stopIngestion: (() => void) | null = null;

    void startSmsIngestion().then((handle) => {
      if (cancelled) {
        handle.stop();
        return;
      }
      stopIngestion = handle.stop;
    });

    return () => {
      cancelled = true;
      stopIngestion?.();
    };
  }, [phase]);

  const themeName = resolveTamaguiThemeName(themeMode, colorScheme);

  if (failure) {
    return (
      <TamaguiProvider config={tamaguiConfig} defaultTheme={themeName}>
        <YStack
          flex={1}
          justify="center"
          items="center"
          p={24}
          gap={16}
          bg="background"
        >
          <Text fontSize={20} fontWeight="700" color="color">
            Unable to start Authentic
          </Text>
          <Text fontSize={14} color="color" text="center">
            {failure.safeSummary}
          </Text>
          <Text fontSize={12} color="textSecondary" opacity={0.8}>
            Reference: {failure.reference} ({getBootstrapPhaseLabel(failure.phase)})
          </Text>
          <Button
            onPress={() => {
              setFailure(null);
              setPhase("preparing");
              setAttempt((prev) => prev + 1);
            }}
          >
            Retry Startup
          </Button>
        </YStack>
      </TamaguiProvider>
    );
  }

  if (phase !== "ready" || (!fontsLoaded && !fontError)) {
    return null;
  }

  return (
    <TamaguiProvider config={tamaguiConfig} defaultTheme={themeName}>
      <Theme name={themeName}>
        <ThemeProvider value={themeName === "dark" ? DarkTheme : DefaultTheme}>
          <AnimatedSplashOverlay />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="bank/[bankId]" />
            <Stack.Screen name="account/[accountId]" />
            <Stack.Screen name="reparse-result" />
            <Stack.Screen name="categories" />
            <Stack.Screen name="notifications" />
            <Stack.Screen name="tools" />
            <Stack.Screen name="failed-parsings" />
          </Stack>
        </ThemeProvider>
      </Theme>
    </TamaguiProvider>
  );
}
