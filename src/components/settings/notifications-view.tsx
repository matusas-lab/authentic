import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useState,
} from "react";
import { Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Button,
  Card,
  ScrollView,
  Switch,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

import { QuickCategorizeSheet } from "@/components/settings/quick-categorize-sheet";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "@/models/business";
import type { Category, CategoryFlow } from "@/models/category";
import { resolveCategoryIconOption } from "@/models/category_form";
import { activeBusiness$ } from "@/providers/business_provider";
import { categoryList$ } from "@/providers/category_provider";
import {
  BUSINESS_MEMBER_ROLES,
  type BusinessMemberRole,
  DEFAULT_QUICK_CATEGORIZE_ROLES,
  dailySummaryTimeFormatted$,
  notificationSettingsProvider$,
  setDailySummaryEnabled,
  setDailySummaryTime,
  setFailedParseAlertsEnabled,
  setMonthlySummaryEnabled,
  setNotificationCategorizationRoleEnabled,
  setTransactionAlertsEnabled,
  setWeeklySummaryEnabled,
} from "@/providers/notification_settings_provider";
import { ensureDefaultCategories } from "@/repositories/category_repository";
import {
  type SummaryNotificationKind,
  arePermissionsGranted,
  requestPermissionsIfNeeded,
  sendTestSummaryNotification,
} from "@/services/notification_service";
import { openAppSystemSettings, runUiAction } from "@/utils/ui_action_outcome";

export interface NotificationsViewProps {
  readonly onBack: () => void;
}

const ROLE_LABELS: Record<BusinessMemberRole, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager / Finance",
  cashier: "Cashier",
  viewer: "Viewer",
};

const SUMMARY_TIME_PRESETS = [
  { hour: 18, minute: 0, label: "6:00 PM" },
  { hour: 20, minute: 0, label: "8:00 PM" },
  { hour: 21, minute: 0, label: "9:00 PM" },
  { hour: 22, minute: 0, label: "10:00 PM" },
] as const;

function SectionHeader({ label }: { readonly label: string }) {
  return (
    <Text
      fontFamily="body"
      color="placeholder-color"
      fontSize="1"
      fontWeight="700"
      letterSpacing={0.8}
    >
      {label}
    </Text>
  );
}

interface NotificationRowCardProps {
  readonly icon: ComponentProps<typeof SymbolView>["name"];
  readonly iconTint: string;
  readonly iconBg: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly trailing?: ReactNode;
  readonly children?: ReactNode;
  readonly onPress?: () => void;
  readonly testID?: string;
}

function NotificationRowCard({
  icon,
  iconTint,
  iconBg,
  title,
  subtitle,
  trailing,
  children,
  onPress,
  testID,
}: NotificationRowCardProps) {
  const card = (
    <Card
      bg="background-hover"
      borderColor="border-color"
      borderWidth={1}
      rounded="5"
      p="3.5"
    >
      <XStack items="center" gap="3">
        <YStack
          w="9"
          h="9"
          rounded="3"
          bg={iconBg as never}
          items="center"
          justify="center"
        >
          <SymbolView name={icon} size={18} tintColor={iconTint} />
        </YStack>
        <YStack flex={1} gap="1">
          <Text fontFamily="body" color="color" fontSize="5" fontWeight="700">
            {title}
          </Text>
          {subtitle ? (
            <Text fontFamily="body" color="placeholder-color" fontSize="2">
              {subtitle}
            </Text>
          ) : null}
          {children}
        </YStack>
        {trailing}
      </XStack>
    </Card>
  );

  if (!onPress) return card;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      testID={testID}
    >
      {card}
    </Pressable>
  );
}

export const NotificationsView = observer(function NotificationsView({
  onBack,
}: NotificationsViewProps) {
  const theme = useTheme();
  const activeBusiness = activeBusiness$.get();
  const categories = categoryList$.get();
  const settings = notificationSettingsProvider$.get();
  const formattedDailyTime = dailySummaryTimeFormatted$.get();

  const [permissionState, setPermissionState] = useState<
    "checking" | "granted" | "denied"
  >("checking");
  const [quickSheetFlow, setQuickSheetFlow] = useState<CategoryFlow | null>(
    null,
  );
  const [testNotice, setTestNotice] = useState<{
    readonly message: string;
    readonly isError: boolean;
  } | null>(null);

  const businessId = activeBusiness?.id ?? DEFAULT_PREAUTH_BUSINESS_ID;

  useEffect(() => {
    ensureDefaultCategories(businessId);
  }, [businessId]);

  useEffect(() => {
    let active = true;
    void arePermissionsGranted().then((granted) => {
      if (active) {
        setPermissionState(granted ? "granted" : "denied");
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleRequestPermission = async () => {
    setTestNotice(null);
    const outcome = await runUiAction({
      fn: () => requestPermissionsIfNeeded(),
      category: "notifications",
      code: "NOTIFICATION_PERMISSION_UI_FAILED",
      fallbackMessage: "Could not request notification permissions.",
    });
    const granted = outcome.ok ? Boolean(outcome.data) : false;
    setPermissionState(granted ? "granted" : "denied");
    if (!outcome.ok && outcome.errorMessage) {
      setTestNotice({ message: outcome.errorMessage, isError: true });
    }
  };

  const handleOpenSettings = async () => {
    const outcome = await openAppSystemSettings();
    if (!outcome.ok && outcome.errorMessage) {
      setTestNotice({ message: outcome.errorMessage, isError: true });
    }
  };

  const handleCycleSummaryTime = () => {
    const currentIdx = SUMMARY_TIME_PRESETS.findIndex(
      (p) =>
        p.hour === settings.dailySummaryHour &&
        p.minute === settings.dailySummaryMinute,
    );
    const next =
      SUMMARY_TIME_PRESETS[(currentIdx + 1) % SUMMARY_TIME_PRESETS.length];
    setDailySummaryTime(next.hour, next.minute);
  };

  const handleSendTestSummary = async (kind: SummaryNotificationKind) => {
    setTestNotice(null);
    const outcome = await runUiAction({
      fn: () => sendTestSummaryNotification(kind),
      category: "notifications",
      code: "NOTIFICATION_TEST_SUMMARY_FAILED",
      fallbackMessage: `Could not send sample ${kind} summary notification.`,
      checkResult: (id) =>
        id == null
          ? {
              errorMessage: `Could not send sample ${kind} summary. Check Android notification settings.`,
            }
          : null,
    });
    if (!outcome.ok) {
      setTestNotice({
        message:
          outcome.errorMessage ?? `Could not send sample ${kind} summary.`,
        isError: true,
      });
      return;
    }
    setTestNotice({
      message: `Sample ${kind} summary sent`,
      isError: false,
    });
  };

  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const incomeCategories = categories.filter((c) => c.flow === "income");
  const expenseCategories = categories.filter((c) => c.flow === "expense");

  const selectedIncomeCats = settings.quickCategorizeIncomeIds
    .map((id) => categoryById.get(id))
    .filter((c): c is Category => Boolean(c));
  const selectedExpenseCats = settings.quickCategorizeExpenseIds
    .map((id) => categoryById.get(id))
    .filter((c): c is Category => Boolean(c));

  const permissionSubtitle =
    permissionState === "checking"
      ? "Checking notification permissions..."
      : permissionState === "granted"
        ? "Granted — notifications enabled"
        : "Not granted — tap to enable notifications";

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.background?.val }}
      testID="notifications-safe-area"
    >
      <YStack flex={1} bg="background">
        {/* Centered Header */}
        <XStack items="center" justify="space-between" px="4" py="3">
          <Button
            w="9"
            h="9"
            circular
            bg="transparent"
            onPress={onBack}
            accessibilityLabel="Back to Business Settings"
            testID="notifications-back-button"
          >
            <SymbolView
              name={{
                ios: "chevron.left",
                android: "arrow_back",
                web: "arrow_back",
              }}
              size={20}
              tintColor={theme.color?.val}
            />
          </Button>
          <Text
            fontFamily="heading"
            color="color"
            fontSize="6"
            fontWeight="700"
          >
            Notifications
          </Text>
          <YStack w="9" />
        </XStack>

        <ScrollView
          flex={1}
          contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 32 }}
        >
          {/* ALERTS */}
          <YStack gap="2.5">
            <SectionHeader label="ALERTS" />
            <NotificationRowCard
              icon={{
                ios: "arrow.up.arrow.down",
                android: "swap_vert",
                web: "swap_vert",
              }}
              iconTint={theme.color?.val}
              iconBg="background-hover"
              title="Transaction alerts"
              subtitle="Notify when a new transaction is detected"
              trailing={
                <Switch
                  size="$3"
                  checked={settings.transactionAlertsEnabled}
                  onCheckedChange={setTransactionAlertsEnabled}
                  testID="notif-transaction-alerts-switch"
                >
                  <Switch.Thumb animation="quick" />
                </Switch>
              }
            />

            <NotificationRowCard
              icon={{
                ios: "exclamationmark.bubble.fill",
                android: "feedback",
                web: "feedback",
              }}
              iconTint={theme.orange?.val}
              iconBg="background-hover"
              title="Failed parsing review"
              subtitle="Ask whether an unparsed registered-bank message was a transaction"
              trailing={
                <Switch
                  size="$3"
                  checked={settings.failedParseAlertsEnabled}
                  onCheckedChange={setFailedParseAlertsEnabled}
                  testID="notif-failed-parse-switch"
                >
                  <Switch.Thumb animation="quick" />
                </Switch>
              }
            />
          </YStack>

          {/* QUICK CATEGORIZE */}
          <YStack gap="2.5">
            <SectionHeader label="QUICK CATEGORIZE" />
            <NotificationRowCard
              icon={{
                ios: "arrow.down",
                android: "arrow_downward",
                web: "arrow_downward",
              }}
              iconTint={theme["income"]?.val}
              iconBg="background-hover"
              title="Income categories"
              onPress={() => setQuickSheetFlow("income")}
              testID="notif-quick-income-row"
              trailing={
                <SymbolView
                  name={{
                    ios: "chevron.right",
                    android: "chevron_right",
                    web: "chevron_right",
                  }}
                  size={16}
                  tintColor={theme["placeholder-color"]?.val}
                />
              }
            >
              {selectedIncomeCats.length === 0 ? (
                <Text fontFamily="body" color="placeholder-color" fontSize="2">
                  Tap to choose up to 3 income categories
                </Text>
              ) : (
                <XStack gap="1.5" flexWrap="wrap" pt="1">
                  {selectedIncomeCats.map((cat) => {
                    const iconOpt = resolveCategoryIconOption(cat.icon_key);
                    return (
                      <XStack
                        key={cat.id}
                        items="center"
                        gap="1.5"
                        px="2.5"
                        py="1"
                        rounded={999}
                        bg="background"
                        borderColor="border-color"
                        borderWidth={1}
                      >
                        <SymbolView
                          name={iconOpt.icon}
                          size={12}
                          tintColor={theme.color?.val}
                        />
                        <Text
                          fontFamily="body"
                          color="color"
                          fontSize="2"
                          fontWeight="600"
                        >
                          {cat.name}
                        </Text>
                      </XStack>
                    );
                  })}
                </XStack>
              )}
            </NotificationRowCard>

            <NotificationRowCard
              icon={{
                ios: "arrow.up",
                android: "arrow_upward",
                web: "arrow_upward",
              }}
              iconTint={theme.red?.val}
              iconBg="background-hover"
              title="Expense categories"
              onPress={() => setQuickSheetFlow("expense")}
              testID="notif-quick-expense-row"
              trailing={
                <SymbolView
                  name={{
                    ios: "chevron.right",
                    android: "chevron_right",
                    web: "chevron_right",
                  }}
                  size={16}
                  tintColor={theme["placeholder-color"]?.val}
                />
              }
            >
              {selectedExpenseCats.length === 0 ? (
                <Text fontFamily="body" color="placeholder-color" fontSize="2">
                  Tap to choose up to 3 expense categories
                </Text>
              ) : (
                <XStack gap="1.5" flexWrap="wrap" pt="1">
                  {selectedExpenseCats.map((cat) => {
                    const iconOpt = resolveCategoryIconOption(cat.icon_key);
                    return (
                      <XStack
                        key={cat.id}
                        items="center"
                        gap="1.5"
                        px="2.5"
                        py="1"
                        rounded={999}
                        bg="background"
                        borderColor="border-color"
                        borderWidth={1}
                      >
                        <SymbolView
                          name={iconOpt.icon}
                          size={12}
                          tintColor={theme.color?.val}
                        />
                        <Text
                          fontFamily="body"
                          color="color"
                          fontSize="2"
                          fontWeight="600"
                        >
                          {cat.name}
                        </Text>
                      </XStack>
                    );
                  })}
                </XStack>
              )}
            </NotificationRowCard>

            <Card
              bg="background-hover"
              borderColor="border-color"
              borderWidth={1}
              rounded="4"
              p="3.5"
              gap="3"
            >
              <YStack gap="0.5">
                <Text
                  fontFamily="body"
                  color="color"
                  fontSize="4"
                  fontWeight="600"
                >
                  Who sees notification categories
                </Text>
                <Text fontFamily="body" color="placeholder-color" fontSize="2">
                  Enabled for Owners by default; toggle roles allowed to view
                  and quick-categorize from alerts
                </Text>
              </YStack>
              <YStack gap="2">
                {BUSINESS_MEMBER_ROLES.map((role) => {
                  const allowedRoles =
                    settings.quickCategorizeAllowedRoles ??
                    DEFAULT_QUICK_CATEGORIZE_ROLES;
                  const checked = allowedRoles.includes(role);
                  return (
                    <XStack
                      key={role}
                      items="center"
                      justify="space-between"
                      py="1"
                    >
                      <Text
                        fontFamily="body"
                        color="color"
                        fontSize="3"
                        fontWeight="500"
                      >
                        {ROLE_LABELS[role]}
                      </Text>
                      <Switch
                        size="$3"
                        checked={checked}
                        onCheckedChange={(next) =>
                          setNotificationCategorizationRoleEnabled(role, next)
                        }
                        testID={`notif-role-switch-${role}`}
                      >
                        <Switch.Thumb animation="quick" />
                      </Switch>
                    </XStack>
                  );
                })}
              </YStack>
            </Card>
          </YStack>

          {/* SPENDING SUMMARIES */}
          <YStack gap="2.5">
            <SectionHeader label="SPENDING SUMMARIES" />
            <NotificationRowCard
              icon={{
                ios: "doc.plaintext.fill",
                android: "article",
                web: "article",
              }}
              iconTint={theme.blue?.val}
              iconBg="infoBadgeBg"
              title="Daily summary"
              subtitle="Daily 'Today's spending' notification"
              trailing={
                <Switch
                  size="$3"
                  checked={settings.dailySummaryEnabled}
                  onCheckedChange={setDailySummaryEnabled}
                  testID="notif-daily-summary-switch"
                >
                  <Switch.Thumb animation="quick" />
                </Switch>
              }
            />

            <NotificationRowCard
              icon={{
                ios: "calendar.day.timeline.left",
                android: "view_week",
                web: "view_week",
              }}
              iconTint={theme.orange?.val}
              iconBg="background-hover"
              title="Weekly summary"
              subtitle="Weekly 'Last week's spending' notification"
              trailing={
                <Switch
                  size="$3"
                  checked={settings.weeklySummaryEnabled}
                  onCheckedChange={setWeeklySummaryEnabled}
                  testID="notif-weekly-summary-switch"
                >
                  <Switch.Thumb animation="quick" />
                </Switch>
              }
            />

            <NotificationRowCard
              icon={{
                ios: "calendar",
                android: "calendar_month",
                web: "calendar_month",
              }}
              iconTint={theme["income"]?.val}
              iconBg="background-hover"
              title="Monthly summary"
              subtitle="Monthly 'Last month's spending' notification"
              trailing={
                <Switch
                  size="$3"
                  checked={settings.monthlySummaryEnabled}
                  onCheckedChange={setMonthlySummaryEnabled}
                  testID="notif-monthly-summary-switch"
                >
                  <Switch.Thumb animation="quick" />
                </Switch>
              }
            />

            <NotificationRowCard
              icon={{
                ios: "clock",
                android: "schedule",
                web: "schedule",
              }}
              iconTint={theme.color?.val}
              iconBg="background-hover"
              title="Summary time"
              subtitle={`${formattedDailyTime} shared for all summaries`}
              onPress={handleCycleSummaryTime}
              testID="notif-summary-time-row"
            />

            <NotificationRowCard
              icon={{
                ios: "bell.badge.fill",
                android: "notification_add",
                web: "notification_add",
              }}
              iconTint={theme["income"]?.val}
              iconBg="background-hover"
              title="Send test daily summary"
              subtitle="Send a sample daily summary notification now"
              onPress={() => void handleSendTestSummary("daily")}
              testID="notif-test-daily-row"
            />

            <NotificationRowCard
              icon={{
                ios: "bell.badge.fill",
                android: "notification_add",
                web: "notification_add",
              }}
              iconTint={theme.orange?.val}
              iconBg="background-hover"
              title="Send test weekly summary"
              subtitle="Send a sample weekly summary notification now"
              onPress={() => void handleSendTestSummary("weekly")}
              testID="notif-test-weekly-row"
            />

            <NotificationRowCard
              icon={{
                ios: "bell.badge.fill",
                android: "notification_add",
                web: "notification_add",
              }}
              iconTint={theme["placeholder-color"]?.val}
              iconBg="background-hover"
              title="Send test monthly summary"
              subtitle="Send a sample monthly summary notification now"
              onPress={() => void handleSendTestSummary("monthly")}
              testID="notif-test-monthly-row"
            />

            {testNotice ? (
              <Text
                fontFamily="body"
                color={testNotice.isError ? "red" : "green-500"}
                fontSize="2"
                testID="notif-test-feedback"
              >
                {testNotice.message}
              </Text>
            ) : null}
          </YStack>

          {/* PERMISSIONS */}
          <YStack gap="2.5">
            <SectionHeader label="PERMISSIONS" />
            <NotificationRowCard
              icon={{
                ios: "bell.and.waves.left.and.right",
                android: "notifications_active",
                web: "notifications_active",
              }}
              iconTint={
                permissionState === "granted"
                  ? theme["income"]?.val
                  : theme.color?.val
              }
              iconBg="background-hover"
              title="Request permission"
              subtitle={permissionSubtitle}
              onPress={() => void handleRequestPermission()}
              testID="notif-enable-permission-button"
            />

            {permissionState === "denied" ? (
              <NotificationRowCard
                icon={{
                  ios: "gearshape.fill",
                  android: "settings",
                  web: "settings",
                }}
                iconTint={theme.orange?.val}
                iconBg="background-hover"
                title="Open device notification settings"
                subtitle="Enable Authentic notifications in Android Settings if prompts are blocked"
                onPress={() => void handleOpenSettings()}
                testID="notif-open-settings-button"
              />
            ) : null}

            <NotificationRowCard
              icon={{
                ios: "battery.100",
                android: "battery_charging_full",
                web: "battery_charging_full",
              }}
              iconTint={theme["income"]?.val}
              iconBg="background-hover"
              title="Battery optimization"
              subtitle="Exclude from battery optimization to ensure background notifications are delivered"
            />
          </YStack>
        </ScrollView>
      </YStack>

      <QuickCategorizeSheet
        open={quickSheetFlow !== null}
        flow={quickSheetFlow ?? "income"}
        categories={
          quickSheetFlow === "expense" ? expenseCategories : incomeCategories
        }
        selectedIds={
          quickSheetFlow === "expense"
            ? settings.quickCategorizeExpenseIds
            : settings.quickCategorizeIncomeIds
        }
        onOpenChange={(open) => {
          if (!open) setQuickSheetFlow(null);
        }}
      />
    </SafeAreaView>
  );
});
