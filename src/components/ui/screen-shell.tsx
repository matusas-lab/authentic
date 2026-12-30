import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { XStack, YStack, useTheme } from "tamagui";

import { AuthenticBrandLogo } from "@/components/authentic-brand-logo";

export interface ScreenBrandHeaderProps {
  readonly right?: ReactNode;
  readonly logoSize?: number;
}

/**
 * Shared top brand mark row used across authenticated app screens so
 * header chrome and spacing are controlled in one place.
 */
export function ScreenBrandHeader({
  right,
  logoSize = 40,
}: ScreenBrandHeaderProps) {
  return (
    <XStack items="center" justify="space-between">
      <AuthenticBrandLogo size={logoSize} />
      {right ?? null}
    </XStack>
  );
}

export interface SafeAreaContainerProps {
  readonly children: ReactNode;
  readonly testID?: string;
  readonly includeBottomInset?: boolean;
}

/**
 * Synchronous safe-area wrapper using `useSafeAreaInsets()` so top padding
 * is applied on frame 1 without Fabric/NativeSafeAreaView async layout shift.
 */
export function SafeAreaContainer({
  children,
  testID,
  includeBottomInset = false,
}: SafeAreaContainerProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      testID={testID}
      style={{
        flex: 1,
        backgroundColor: theme.background?.val,
        paddingTop: insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
        paddingBottom: includeBottomInset ? insets.bottom : 0,
      }}
    >
      {children}
    </View>
  );
}

export interface ScreenShellProps {
  readonly children: ReactNode;
  readonly headerRight?: ReactNode;
  readonly gap?: number;
  readonly showLogo?: boolean;
  readonly includeBottomInset?: boolean;
  readonly testID?: string;
}

/**
 * Shared synchronous SafeArea + padded Tamagui screen container with the brand header.
 */
export function ScreenShell({
  children,
  headerRight,
  gap = 16,
  showLogo = true,
  includeBottomInset = false,
  testID = "screen-shell-container",
}: ScreenShellProps) {
  const insets = useSafeAreaInsets();

  return (
    <YStack
      testID={testID}
      flex={1}
      bg="background"
      pt={insets.top + 16}
      px={16}
      pb={includeBottomInset ? insets.bottom + 16 : 16}
      gap={gap}
    >
      {showLogo ? <ScreenBrandHeader right={headerRight} /> : null}
      {children}
    </YStack>
  );
}
