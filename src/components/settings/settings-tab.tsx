import { observer } from "@legendapp/state/react";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { type ReactNode, useState } from "react";
import { Linking, Pressable } from "react-native";
import {
  Button,
  Card,
  ScrollView,
  Text,
  useTheme,
  XStack,
  YStack,
} from "tamagui";

import { CalendarPickerSheet } from "@/components/settings/calendar-picker-sheet";
import { ChangePasswordSheet } from "@/components/settings/change-password-sheet";
import { CreateStaffSheet } from "@/components/settings/create-staff-sheet";
import { getBusinessSuspensionReasonLabel } from "@/models/business";
import { authState$ } from "@/providers/auth_provider";
import {
  activeBranch$,
  activeBusiness$,
  type AppThemeMode,
  calendarMode$,
  cycleThemeMode,
  getCalendarModeLabel,
  getThemeModeLabel,
  isBusinessSuspended$,
  themeMode$,
} from "@/providers/business_provider";
import { SafeAreaContainer, ScreenBrandHeader } from "../ui/screen-shell";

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
      bg="background-hover"
      borderColor="border-color"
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
          <Text fontFamily="body" color="placeholder-color" fontSize="2">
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
            tintColor={theme["placeholder-color"]?.val}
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
  const isSuspended = isBusinessSuspended$.get();
  const memberRole = authState$.profile.get()?.role;
  const isOwner = memberRole === "owner";
  const canManageStaff = memberRole === "owner" || memberRole === "admin";
  const themeMode = themeMode$.get();
  const calendarMode = calendarMode$.get();

  const [calendarSheetOpen, setCalendarSheetOpen] = useState(false);
  const [createStaffSheetOpen, setCreateStaffSheetOpen] = useState(false);
  const [changePasswordSheetOpen, setChangePasswordSheetOpen] = useState(false);
  const [reactivationFeedback, setReactivationFeedback] = useState<
    string | null
  >(null);

  const businessName = activeBusiness?.name?.trim() || "My Shop";
  const branchName = activeBranch?.name?.trim() || "Main Branch";
  const businessInitial = businessName.charAt(0).toUpperCase() || "S";
  const suspensionReasonLabel = getBusinessSuspensionReasonLabel(
    activeBusiness?.suspension_reason,
  );

  const handleRequestReactivation = async () => {
    const businessId = activeBusiness?.id ?? "unknown";
    const subject = encodeURIComponent(`Reactivation Request: ${businessName}`);
    const body = encodeURIComponent(
      `Business: ${businessName}\nBusiness ID: ${businessId}\nReason: ${suspensionReasonLabel}\n\nPlease review and reactivate our business account.`,
    );
    const mailtoUrl = `mailto:support@authentic.et?subject=${subject}&body=${body}`;
    try {
      await Linking.openURL(mailtoUrl);
      setReactivationFeedback(
        "Reactivation request opened in your mail app (support@authentic.et).",
      );
    } catch {
      setReactivationFeedback(
        "Contact support@authentic.et with your business name to reactivate.",
      );
    }
  };

  return (
    <SafeAreaContainer testID="settings-safe-area">
      <ScrollView
        flex={1}
        bg="background"
        contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 32 }}
      >
        <YStack gap="1">
          <ScreenBrandHeader />

          <Text
            fontFamily="heading"
            color="color"
            fontSize="9"
            fontWeight="800"
          >
            Business Settings
          </Text>
          <Text fontFamily="body" color="placeholder-color" fontSize="3">
            Preferences & settings.
          </Text>
        </YStack>

        {/* Active Business Context Card */}
        <Card
          bg="background-hover"
          borderColor="border-color"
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
              bg="accent-background"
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
                tintColor={theme["accent-color"]?.val}
                fallback={
                  <Text
                    fontFamily="heading"
                    color="accent-color"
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
              <Text fontFamily="body" color="placeholder-color" fontSize="3">
                {branchName}
              </Text>
            </YStack>
            <XStack
              bg="background-hover"
              borderColor={isSuspended ? "red" : "green-500"}
              borderWidth={1}
              px="2.5"
              py="1"
              rounded={999}
              testID="business-status-badge"
            >
              <Text
                fontFamily="body"
                color={isSuspended ? "red" : "green-500"}
                fontSize="1"
                fontWeight="700"
              >
                {isSuspended ? "Suspended" : "Active"}
              </Text>
            </XStack>
          </XStack>
        </Card>

        {isSuspended && isOwner ? (
          <Card
            bg="background-hover"
            borderColor="red"
            borderWidth={1}
            rounded="6"
            p="4"
            gap="3"
            testID="business-reactivation-card"
          >
            <XStack items="center" gap="2.5">
              <SymbolView
                name={{
                  ios: "exclamationmark.triangle.fill",
                  android: "warning",
                  web: "warning",
                }}
                size={18}
                tintColor={theme.red?.val}
              />
              <Text
                fontFamily="heading"
                color="red"
                fontSize="5"
                fontWeight="700"
                flex={1}
              >
                {suspensionReasonLabel}
              </Text>
            </XStack>
            <Text fontFamily="body" color="placeholder-color" fontSize="3">
              Cloud sync and paid features are paused while this business is
              suspended. Local SMS tracking and ledger records remain available
              on your device.
            </Text>
            <Button
              size="md"
              bg="accent-background"
              color="accent-color"
              fontFamily="body"
              fontWeight="700"
              onPress={() => void handleRequestReactivation()}
              testID="request-reactivation-button"
            >
              Request Reactivation
            </Button>
            {reactivationFeedback ? (
              <Text
                fontFamily="body"
                color="placeholder-color"
                fontSize="2"
                testID="reactivation-request-feedback"
              >
                {reactivationFeedback}
              </Text>
            ) : null}
          </Card>
        ) : null}

        {canManageStaff ? (
          <YStack gap="2.5" testID="settings-team-section">
            <Text
              fontFamily="body"
              color="placeholder-color"
              fontSize="1"
              fontWeight="700"
              letterSpacing={0.8}
            >
              TEAM
            </Text>

            <PreferenceRow
              icon={{
                ios: "person.badge.plus",
                android: "person_add",
                web: "person_add",
              }}
              iconTint={theme["accent-color"]?.val}
              iconBg="accent-background"
              title="Staff Management"
              subtitle="Create staff accounts, roles & branch access"
              onPress={() => setCreateStaffSheetOpen(true)}
              testID="settings-staff-management-row"
            />
          </YStack>
        ) : null}

        {/* Preferences Section */}
        <YStack gap="2.5">
          <Text
            fontFamily="body"
            color="placeholder-color"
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
            iconTint={theme.color?.val}
            iconBg="background-hover"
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
                borderColor="border-color"
                bg="background"
              >
                <SymbolView
                  name={getThemeModeIcon(themeMode)}
                  size={14}
                  tintColor={theme.color?.val}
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
            iconTint={theme.color?.val}
            iconBg="background-hover"
            title="Calendar"
            subtitle="Switch between Gregorian and Ethiopian calendars"
            onPress={() => setCalendarSheetOpen(true)}
            testID="settings-calendar-row"
            trailing={
              <XStack items="center" gap={6}>
                <Text color="placeholder-color" fontSize={13} fontWeight="600">
                  {getCalendarModeLabel(calendarMode)}
                </Text>
                <SymbolView
                  name={{
                    ios: "chevron.right",
                    android: "chevron_right",
                    web: "chevron_right",
                  }}
                  size={16}
                  tintColor={theme["placeholder-color"]?.val}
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
            iconTint={theme.blue?.val}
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
            iconTint={theme.orange?.val}
            iconBg="background-hover"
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
            iconTint={theme.blue?.val}
            iconBg="infoBadgeBg"
            title="Tools"
            subtitle="Failed parsings and handy utilities"
            onPress={() => router.push("/tools")}
            testID="settings-tools-row"
          />

          <PreferenceRow
            icon={{
              ios: "key.fill",
              android: "key",
              web: "key",
            }}
            iconTint={theme["accent-color"]?.val}
            iconBg="accent-background"
            title="Change Password"
            subtitle="Update your staff sign-in password"
            onPress={() => setChangePasswordSheetOpen(true)}
            testID="settings-change-password-row"
          />
        </YStack>
      </ScrollView>

      <CalendarPickerSheet
        open={calendarSheetOpen}
        currentMode={calendarMode}
        onOpenChange={setCalendarSheetOpen}
      />

      <CreateStaffSheet
        open={createStaffSheetOpen}
        onOpenChange={setCreateStaffSheetOpen}
      />

      <ChangePasswordSheet
        open={changePasswordSheetOpen}
        onOpenChange={setChangePasswordSheetOpen}
      />
    </SafeAreaContainer>
  );
});
