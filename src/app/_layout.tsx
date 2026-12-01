import { DarkTheme, DefaultTheme, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";
import { useColorScheme } from "react-native";
import { Button, TamaguiProvider, Text, YStack } from "tamagui";

import {
  BootstrapFailure,
  type BootstrapPhase,
  bootstrapApp,
  getBootstrapPhaseLabel,
} from "@/bootstrap/app_bootstrap";
import { AnimatedSplashOverlay } from "@/components/animated-icon";
import AppTabs from "@/components/app-tabs";
import tamaguiConfig from "../../tamagui.config";

SplashScreen.preventAutoHideAsync();

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const [phase, setPhase] = useState<BootstrapPhase>("preparing");
  const [failure, setFailure] = useState<BootstrapFailure | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;

    bootstrapApp({
      onPhaseChanged: (nextPhase) => {
        if (cancelled) return;
        setPhase(nextPhase);
        if (nextPhase === "ready") {
          SplashScreen.hideAsync().catch(() => {});
        }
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

  const themeName = colorScheme === "dark" ? "dark" : "light";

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
          <Text fontSize={12} color="color-11" opacity={0.8}>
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

  if (phase !== "ready") {
    return null;
  }

  return (
    <TamaguiProvider config={tamaguiConfig} defaultTheme={themeName}>
      <ThemeProvider value={colorScheme === "dark" ? DarkTheme : DefaultTheme}>
        <AnimatedSplashOverlay />
        <AppTabs />
      </ThemeProvider>
    </TamaguiProvider>
  );
}
