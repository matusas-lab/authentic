import { observer } from "@legendapp/state/react";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { type ReactNode, useState } from "react";
import { Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, ScrollView, Text, useTheme, XStack, YStack } from "tamagui";

import { CalendarPickerSheet } from "@/components/settings/calendar-picker-sheet";
import {
  activeBranch$,
  activeBusiness$,
  type AppThemeMode,
  calendarMode$,
  cycleThemeMode,
  getCalendarModeLabel,
  getThemeModeLabel,
  themeMode$,
} from "@/providers/business_provider";

function getThemeModeIcon(mode: AppThemeMode) {
  switch (mode) {
    case "system":
      return {
        ios: "iphone",
        android: "smartphone",
        web: "smartphone",
      } as const;
    case "light":
      return {
        ios: "sun.max.fill",
        android: "light_mode",
        web: "light_mode",
      } as const;
    case "dark":
      return {
        ios: "moon.stars.fill",
        android: "dark_mode",
        web: "dark_mode",
      } as const;
  }
}

interface PreferenceRowProps {
  readonly icon: {
    readonly ios: string;
    readonly android: string;
    readonly web: string;
  };
  readonly iconTint: string;
  readonly iconBg: string;
  readonly title: string;
  readonly subtitle: string;
  readonly trailing?: ReactNode;
  readonly onPress?: () => void;
  readonly testID?: string;
}

function PreferenceRow({
  icon,
  iconTint,
  iconBg,
  title,
  subtitle,
  trailing,
  onPress,
  testID,
}: PreferenceRowProps) {
  const theme = useTheme();
  const content = (
    <Card
      bg="surface"
      borderColor="borderColor"
      borderWidth={1}
      rounded="5"
      p="3.5"
    >
      <XStack items="center" gap="3">
        <YStack
          w="8"
          h="8"
          rounded="3"
          bg={iconBg as never}
          items="center"
          justify="center"
        >
          <SymbolView name={icon as never} size={18} tintColor={iconTint} />
        </YStack>
        <YStack flex={1} gap="0.5">
          <Text fontFamily="body" color="color" fontSize="5" fontWeight="700">
            {title}
          </Text>
          <Text fontFamily="body" color="textSecondary" fontSize="2">
            {subtitle}
          </Text>
        </YStack>
        {trailing ?? (
          <SymbolView
            name={{
              ios: "chevron.right",
              android: "chevron_right",
              web: "chevron_right",
            }}
            size={16}
            tintColor={theme.textSecondary.val}
          />
        )}
      </XStack>
    </Card>
  );

  if (!onPress) return content;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      testID={testID}
    >
      {content}
    </Pressable>
  );
}

export const SettingsTab = observer(function SettingsTab() {
  const theme = useTheme();
  const activeBusiness = activeBusiness$.get();
  const activeBranch = activeBranch$.get();
  const themeMode = themeMode$.get();
  const calendarMode = calendarMode$.get();

  const [calendarSheetOpen, setCalendarSheetOpen] = useState(false);

  const businessName = activeBusiness?.name?.trim() || "My Shop";
  const branchName = activeBranch?.name?.trim() || "Main Branch";
  const businessInitial = businessName.charAt(0).toUpperCase() || "S";

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.background.val }}
      testID="settings-safe-area"
    >
      <ScrollView
        flex={1}
        bg="background"
        contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 32 }}
      >
        <YStack gap="1">
          <Text
            fontFamily="heading"
            color="color"
            fontSize="9"
            fontWeight="800"
          >
            Business Settings
          </Text>
          <Text fontFamily="body" color="textSecondary" fontSize="3">
            Preferences & settings.
          </Text>
        </YStack>

        {/* Active Business Context Card */}
        <Card
          bg="surface"
          borderColor="borderColor"
          borderWidth={1}
          rounded="6"
          p="4"
          testID="active-business-context-card"
        >
          <XStack items="center" gap="3.5">
            <YStack
              w="12"
              h="12"
              rounded="full"
              bg="ctaLight"
              items="center"
              justify="center"
            >
              <SymbolView
                name={{
                  ios: "storefront.fill",
                  android: "storefront",
                  web: "storefront",
                }}
                size={22}
                tintColor={theme.ctaLightText.val}
                fallback={
                  <Text
                    fontFamily="heading"
                    color="ctaLightText"
                    fontSize="7"
                    fontWeight="800"
                  >
                    {businessInitial}
                  </Text>
                }
              />
            </YStack>
            <YStack flex={1} gap="0.5">
              <Text
                fontFamily="heading"
                color="color"
                fontSize="6"
                fontWeight="700"
              >
                {businessName}
              </Text>
              <Text fontFamily="body" color="textSecondary" fontSize="3">
                {branchName}
              </Text>
            </YStack>
            <XStack
              bg="incomeBadgeBg"
              borderColor="income"
              borderWidth={1}
              px="2.5"
              py="1"
              rounded="pill"
            >
              <Text
                fontFamily="body"
                color="income"
                fontSize="1"
                fontWeight="700"
              >
                Active
              </Text>
            </XStack>
          </XStack>
        </Card>

        {/* Preferences Section */}
        <YStack gap="2.5">
          <Text
            fontFamily="body"
            color="textSecondary"
            fontSize="1"
            fontWeight="700"
            letterSpacing={0.8}
          >
            PREFERENCES
          </Text>

          <PreferenceRow
            icon={{
              ios: "paintbrush.pointed.fill",
              android: "palette",
              web: "palette",
            }}
            iconTint={theme.color.val}
            iconBg="iconBadgeBg"
            title="Theme"
            subtitle="Tap to cycle: System, Light, Dark"
            onPress={() => {
              cycleThemeMode();
            }}
            testID="settings-theme-row"
            trailing={
              <XStack
                items="center"
                gap={6}
                px={10}
                py={6}
                rounded={10}
                borderWidth={1}
                borderColor="borderColor"
                bg="background"
              >
                <SymbolView
                  name={getThemeModeIcon(themeMode)}
                  size={14}
                  tintColor={theme.color.val}
                />
                <Text color="color" fontSize={12} fontWeight="700">
                  {getThemeModeLabel(themeMode)}
                </Text>
              </XStack>
            }
          />

          <PreferenceRow
            icon={{
              ios: "calendar",
              android: "calendar_today",
              web: "calendar_today",
            }}
            iconTint={theme.color.val}
            iconBg="iconBadgeBg"
            title="Calendar"
            subtitle="Switch between Gregorian and Ethiopian calendars"
            onPress={() => setCalendarSheetOpen(true)}
            testID="settings-calendar-row"
            trailing={
              <XStack items="center" gap={6}>
                <Text color="textSecondary" fontSize={13} fontWeight="600">
                  {getCalendarModeLabel(calendarMode)}
                </Text>
                <SymbolView
                  name={{
                    ios: "chevron.right",
                    android: "chevron_right",
                    web: "chevron_right",
                  }}
                  size={16}
                  tintColor={theme.textSecondary.val}
                />
              </XStack>
            }
          />

          <PreferenceRow
            icon={{
              ios: "list.bullet.rectangle",
              android: "toc",
              web: "toc",
            }}
            iconTint={theme.info.val}
            iconBg="infoBadgeBg"
            title="Categories"
            subtitle="Manage transaction categories"
            onPress={() => router.push("/categories")}
            testID="settings-categories-row"
          />

          <PreferenceRow
            icon={{
              ios: "bell.fill",
              android: "notifications",
              web: "notifications",
            }}
            iconTint={theme.warning.val}
            iconBg="warningBadgeBg"
            title="Notifications"
            subtitle="Daily summary and payment alerts"
            onPress={() => router.push("/notifications")}
            testID="settings-notifications-row"
          />

          <PreferenceRow
            icon={{
              ios: "square.grid.2x2.fill",
              android: "grid_view",
              web: "grid_view",
            }}
            iconTint={theme.info.val}
            iconBg="infoBadgeBg"
            title="Tools"
            subtitle="Failed parsings and handy utilities"
            onPress={() => router.push("/tools")}
            testID="settings-tools-row"
          />
        </YStack>
      </ScrollView>

      <CalendarPickerSheet
        open={calendarSheetOpen}
        currentMode={calendarMode}
        onOpenChange={setCalendarSheetOpen}
      />
    </SafeAreaView>
  );
});
