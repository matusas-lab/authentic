import { batch } from "@legendapp/state";
import { observer } from "@legendapp/state/react";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Button,
  Card,
  Paragraph,
  ScrollView,
  Text,
  View,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

import { CategorizeTransactionSheet } from "@/components/accounts/categorize-transaction-sheet";
import { CashTransactionSheet } from "@/components/home/cash-transaction-sheet";
import { IncomeVsExpenseChart } from "@/components/home/income-vs-expense-chart";
import { UnassignedTransactionsBanner } from "@/components/home/unassigned-transactions-banner";
import { TransactionDetailsSheet } from "@/components/money/transaction-details-sheet";
import { TotalBalanceCard } from "@/components/total-balance-card";
import { CASH_CONSTANTS } from "@/constants/cash_constants";
import type { Transaction } from "@/models/transaction";
import {
  accountList$,
  businessAccountList$,
} from "@/providers/account_provider";
import { authState$ } from "@/providers/auth_provider";
import { todayTransactions$ } from "@/providers/transaction_provider";
import {
  accountsOverviewSummary$,
  homeDashboardMetrics$,
} from "@/providers/transaction_selectors";
import {
  showBalance$,
  toggleShowBalance,
} from "@/providers/ui_preferences_provider";
import { clearAccounts } from "@/repositories/account_repository";
import { resetBusinessContextToDefault } from "@/repositories/business_repository";
import { clearFailedParses } from "@/repositories/failed_parse_repository";
import { clearTransactions } from "@/repositories/transaction_repository";
import { clearTransactionSourceSms } from "@/repositories/transaction_source_sms_repository";
import {
  type SmsIngestionPorts,
  syncMissedBankSmsSinceLastCatchup,
  syncTodayBankSms,
} from "@/services/sms_service";
import {
  getEffectiveTransactionDate,
  getTransactionCounterparty,
  isCreditTransaction,
} from "@/utils/account_detail_selectors";
import { recordDiagnostic } from "@/utils/device_diagnostics";
import { EtbAmount } from "@/components/etb-currency-logo-white";
import {
  formatCompactCurrencyDelta,
  getBankShortLabel,
} from "@/utils/formatters";
import { openAppSystemSettings, runUiAction } from "@/utils/ui_action_outcome";
import { ScreenBrandHeader } from "../ui/screen-shell";
import SignOutButton from "../social-auth-buttons/sign-out-button";

const HOME_TODAY_PREVIEW_LIMIT = 20;

export interface HomeDashboardProps {
  readonly ports?: SmsIngestionPorts;
}

export const HomeDashboard = observer(function HomeDashboard({
  ports,
}: HomeDashboardProps) {
  const claims = authState$.claims.get();
  const meta = (claims?.user_metadata ?? {}) as Record<string, unknown>;

  const displayName =
    (meta.full_name as string | undefined) ??
    (meta.name as string | undefined) ??
    (claims?.email as string | undefined) ??
    "Owner";
  const email = (claims?.email as string | undefined) ?? "Owner";
  const initial = displayName.trim().charAt(0).toUpperCase() || "O";

  const theme = useTheme();
  const accounts = accountList$.get();
  const businessAccounts = businessAccountList$.get();
  const todayTransactions = todayTransactions$.get();
  const overview = accountsOverviewSummary$.get();
  const dashboardMetrics = homeDashboardMetrics$.get();

  const showBalance = showBalance$.get();
  const [cashSheetMode, setCashSheetMode] = useState<"DEBIT" | "CREDIT" | null>(
    null,
  );
  const [detailsTransactionId, setDetailsTransactionId] = useState<
    string | null
  >(null);
  const [categorizeTarget, setCategorizeTarget] = useState<Transaction | null>(
    null,
  );
  const [isRefreshingToday, setIsRefreshingToday] = useState(false);

  const hasAddedBankAccounts = accounts.some(
    (account) => account.bank_id !== CASH_CONSTANTS.BANK_ID,
  );
  const hasAddedBusinessBankAccounts = businessAccounts.some(
    (account) => account.bank_id !== CASH_CONSTANTS.BANK_ID,
  );

  useEffect(() => {
    if (!hasAddedBusinessBankAccounts) return;
    void syncMissedBankSmsSinceLastCatchup(ports ? { ports } : undefined).catch(
      (err: unknown) => {
        recordDiagnostic({
          category: "sms_ingestion",
          severity: "warn",
          code: "HOME_CATCHUP_SYNC_FAILED",
          error: err,
        });
      },
    );
  }, [ports, hasAddedBusinessBankAccounts]);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshPermissionDenied, setRefreshPermissionDenied] = useState(false);

  const totalBalance = overview.totalBalance;

  const handleOpenAccounts = () => {
    router.push({ pathname: "/money", params: { tab: "accounts" } });
  };

  const handleRefreshTodaySms = async () => {
    if (isRefreshingToday) return;
    setIsRefreshingToday(true);
    setRefreshError(null);
    setRefreshPermissionDenied(false);
    try {
      const outcome = await runUiAction({
        fn: () => syncTodayBankSms(ports ? { ports } : undefined),
        category: "sms_ingestion",
        code: "HOME_TODAY_SMS_SYNC_FAILED",
        fallbackMessage: "Could not sync today's bank SMS messages.",
        checkResult: (outcome) => {
          if (outcome.permissionDenied) {
            return {
              errorMessage:
                outcome.errorMessage ??
                "SMS permission is required to read bank messages.",
              permissionDenied: true,
            };
          }
          if (outcome.errors > 0 || outcome.errorMessage) {
            return {
              errorMessage:
                outcome.errorMessage ??
                "Could not sync today's bank SMS messages.",
            };
          }
          return null;
        },
      });
      if (!outcome.ok) {
        setRefreshError(outcome.errorMessage);
        setRefreshPermissionDenied(Boolean(outcome.permissionDenied));
      }
    } finally {
      setIsRefreshingToday(false);
    }
  };

  const handleOpenSystemSettings = async () => {
    const outcome = await openAppSystemSettings();
    if (!outcome.ok) {
      setRefreshError(outcome.errorMessage);
    }
  };

  const handleClearMmkvData = () => {
    batch(() => {
      clearTransactions();
      clearTransactionSourceSms();
      clearFailedParses();
      clearAccounts();
      resetBusinessContextToDefault();
    });
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background?.val }}>
      <ScrollView
        flex={1}
        bg="background"
        contentContainerStyle={{ padding: 16, gap: 16 }}
      >
        {/* Auth Components */}
        <XStack justify="space-between" items="center">
          <YStack gap="2">
            <ScreenBrandHeader />
            <Text color="color" fontSize={16} fontWeight="700">
              Welcome!
            </Text>
            <Text color="color">{displayName}</Text>
            <Text color="color">{email}</Text>
          </YStack>
          <View
            rounded="full"
            overflow="hidden"
            items="center"
            justify="center"
            w={40}
            h={40}
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
          >
            <Text color="color">{initial}</Text>
          </View>
        </XStack>
        <SignOutButton />
        {/* Auth Components */}

        <UnassignedTransactionsBanner />

        {hasAddedBankAccounts ? (
          <TotalBalanceCard
            totalBalance={totalBalance}
            showBalance={showBalance}
            onToggleBalance={toggleShowBalance}
            footer={
              <XStack gap={16}>
                <YStack flex={1} gap={4}>
                  <Text color="placeholder-color" fontSize={12}>
                    Today
                  </Text>
                  <XStack items="center" gap={6}>
                    <Text color="green-500" fontSize={13} fontWeight="700">
                      {showBalance
                        ? `+ ${formatCompactCurrencyDelta(dashboardMetrics.todayCashFlowTotals.income)}`
                        : "+ ***"}
                    </Text>
                    <Text color="placeholder-color" fontSize={13}>
                      |
                    </Text>
                    <Text color="red" fontSize={13} fontWeight="700">
                      {showBalance
                        ? `- ${formatCompactCurrencyDelta(dashboardMetrics.todayCashFlowTotals.expense)}`
                        : "- ***"}
                    </Text>
                  </XStack>
                </YStack>

                <YStack flex={1} gap={4}>
                  <Text color="placeholder-color" fontSize={12}>
                    This week
                  </Text>
                  <XStack items="center" gap={6}>
                    <Text color="green-500" fontSize={13} fontWeight="700">
                      {showBalance
                        ? `+ ${formatCompactCurrencyDelta(dashboardMetrics.weekCashFlowTotals.income)}`
                        : "+ ***"}
                    </Text>
                    <Text color="placeholder-color" fontSize={13}>
                      |
                    </Text>
                    <Text color="red" fontSize={13} fontWeight="700">
                      {showBalance
                        ? `- ${formatCompactCurrencyDelta(dashboardMetrics.weekCashFlowTotals.expense)}`
                        : "- ***"}
                    </Text>
                  </XStack>
                </YStack>
              </XStack>
            }
          />
        ) : (
          <Card
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
            p={16}
            rounded={12}
            gap={10}
            onPress={handleOpenAccounts}
          >
            <Text
              color="placeholder-color"
              fontSize={12}
              letterSpacing={1.1}
              fontWeight="600"
            >
              GET STARTED
            </Text>
            <Text
              color="color"
              fontSize={22}
              fontWeight="800"
              letterSpacing={-0.3}
            >
              No bank accounts added yet.
            </Text>
            <Paragraph color="placeholder-color" fontSize={14}>
              Tap this card to open Accounts and add your bank accounts.
            </Paragraph>
            <Pressable
              accessibilityRole="button"
              onPress={handleOpenAccounts}
              style={{ alignSelf: "flex-start", paddingTop: 4 }}
            >
              <XStack items="center" gap={6}>
                <Text color="color" fontSize={13} fontWeight="800">
                  Open Accounts
                </Text>
                <Text color="color" fontSize={14} fontWeight="800">
                  →
                </Text>
              </XStack>
            </Pressable>
          </Card>
        )}

        {hasAddedBankAccounts ? (
          <XStack gap={12}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cash Expense"
              onPress={() => setCashSheetMode("DEBIT")}
              style={{ flex: 1 }}
            >
              <Card
                bg="background-hover"
                borderColor="border-color"
                borderWidth={1}
                py={14}
                px={12}
                rounded={12}
                items="center"
                justify="center"
              >
                <XStack items="center" gap={8}>
                  <SymbolView
                    name={{
                      ios: "arrow.up.circle",
                      android: "upload",
                      web: "upload",
                    }}
                    size={18}
                    tintColor=""
                  />
                  <Text color="color" fontSize={15} fontWeight="600">
                    Expense
                  </Text>
                </XStack>
              </Card>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cash Income"
              onPress={() => setCashSheetMode("CREDIT")}
              style={{ flex: 1 }}
            >
              <Card
                bg="background-hover"
                borderColor="border-color"
                borderWidth={1}
                py={14}
                px={12}
                rounded={12}
                items="center"
                justify="center"
              >
                <XStack items="center" gap={8}>
                  <SymbolView
                    name={{
                      ios: "arrow.down.circle",
                      android: "download",
                      web: "download",
                    }}
                    size={18}
                    tintColor={theme["green-500"]?.val}
                  />
                  <Text color="color" fontSize={15} fontWeight="600">
                    Income
                  </Text>
                </XStack>
              </Card>
            </Pressable>
          </XStack>
        ) : null}

        <YStack gap={10}>
          <XStack justify="space-between" items="center">
            <Text color="color" fontSize={16} fontWeight="700">
              Today ({todayTransactions.length})
            </Text>
            {hasAddedBankAccounts ? (
              <XStack items="center" gap={12}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push("/money")}
                >
                  <Text
                    color="placeholder-color"
                    fontSize={13}
                    fontWeight="600"
                  >
                    See all
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Refresh today SMS"
                  disabled={isRefreshingToday}
                  onPress={() => void handleRefreshTodaySms()}
                >
                  <YStack
                    w={34}
                    h={34}
                    rounded={8}
                    bg="background-hover"
                    borderColor="border-color"
                    borderWidth={1}
                    items="center"
                    justify="center"
                  >
                    <SymbolView
                      name={{
                        ios: "arrow.clockwise",
                        android: "refresh",
                        web: "refresh",
                      }}
                      size={16}
                      tintColor={theme.color?.val}
                    />
                  </YStack>
                </Pressable>
              </XStack>
            ) : null}
          </XStack>

          {refreshError ? (
            <Card
              bg="background-hover"
              borderColor="border-color"
              borderWidth={1}
              p={12}
              rounded={12}
              testID="home-refresh-sms-error"
            >
              <XStack items="center" justify="space-between" gap={8}>
                <Text color="orange" fontSize={12} fontWeight="600" flex={1}>
                  {refreshError}
                </Text>
                <XStack items="center" gap={10}>
                  {refreshPermissionDenied ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Open device settings for SMS permission"
                      onPress={() => void handleOpenSystemSettings()}
                      testID="home-open-settings-button"
                    >
                      <Text color="color" fontSize={12} fontWeight="700">
                        Open Settings
                      </Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Dismiss SMS refresh error"
                    onPress={() => {
                      setRefreshError(null);
                      setRefreshPermissionDenied(false);
                    }}
                  >
                    <Text
                      color="placeholder-color"
                      fontSize={12}
                      fontWeight="600"
                    >
                      Dismiss
                    </Text>
                  </Pressable>
                </XStack>
              </XStack>
            </Card>
          ) : null}

          {todayTransactions.length === 0 ? (
            <Card
              bg="background-hover"
              borderColor="border-color"
              borderWidth={1}
              p={20}
              rounded={12}
              items="center"
              gap={6}
            >
              <Text color="color" fontSize={15} fontWeight="600">
                No transactions today
              </Text>
              <Text color="placeholder-color" fontSize={13} text="center">
                New transactions will appear here as they come in.
              </Text>
            </Card>
          ) : (
            <YStack gap={8}>
              {todayTransactions
                .slice(0, HOME_TODAY_PREVIEW_LIMIT)
                .map((tx) => {
                  const isCredit = isCreditTransaction(tx);
                  const counterparty = getTransactionCounterparty(tx);
                  const effectiveDate = getEffectiveTransactionDate(tx);
                  const timeLabel = effectiveDate
                    ? effectiveDate.toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "";

                  return (
                    <Pressable
                      key={tx.id}
                      onPress={() => setDetailsTransactionId(tx.id)}
                    >
                      <Card
                        bg="background-hover"
                        borderColor="border-color"
                        borderWidth={1}
                        p={12}
                        rounded={12}
                        gap={4}
                      >
                        <XStack justify="space-between" items="center" gap={8}>
                          <Text
                            color="placeholder-color"
                            fontSize={12}
                            fontWeight="600"
                          >
                            {getBankShortLabel(tx.bank_id)}
                          </Text>
                          <Text color="placeholder-color" fontSize={12}>
                            {timeLabel}
                          </Text>
                        </XStack>
                        <XStack justify="space-between" items="center" gap={8}>
                          <Text
                            color="color"
                            fontSize={14}
                            fontWeight="600"
                            flex={1}
                          >
                            {counterparty}
                          </Text>
                          <EtbAmount
                            amount={Math.abs(tx.amount ?? 0)}
                            prefix={isCredit ? "+ " : "- "}
                            masked={!showBalance}
                            color={isCredit ? "green-500" : "red"}
                            fontSize={14}
                            fontWeight="700"
                            logoSize={13}
                          />
                        </XStack>
                      </Card>
                    </Pressable>
                  );
                })}
              {todayTransactions.length > HOME_TODAY_PREVIEW_LIMIT ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push("/money")}
                >
                  <Card
                    bg="background-hover"
                    borderColor="border-color"
                    borderWidth={1}
                    p={10}
                    rounded={12}
                    items="center"
                  >
                    <Text
                      color="placeholder-color"
                      fontSize={12}
                      fontWeight="600"
                    >
                      {`View all ${todayTransactions.length} transactions`}
                    </Text>
                  </Card>
                </Pressable>
              ) : null}
            </YStack>
          )}
        </YStack>

        {hasAddedBankAccounts ? (
          <IncomeVsExpenseChart
            weekSeries={dashboardMetrics.weekTrendSeries}
            monthSeries={dashboardMetrics.monthTrendSeries}
            showAmounts={showBalance}
          />
        ) : null}

        {__DEV__ && (
          <Button
            bg="background-hover"
            borderColor="red"
            borderWidth={1}
            color="red"
            fontWeight="700"
            onPress={handleClearMmkvData}
          >
            Clear MMKV Data
          </Button>
        )}
      </ScrollView>

      <CashTransactionSheet
        open={cashSheetMode !== null}
        mode={cashSheetMode ?? "DEBIT"}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setCashSheetMode(null);
        }}
      />

      <TransactionDetailsSheet
        open={detailsTransactionId !== null}
        transactionId={detailsTransactionId}
        onOpenChange={(open) => {
          if (!open) setDetailsTransactionId(null);
        }}
        onRequestCategorize={(tx) => setCategorizeTarget(tx)}
      />

      <CategorizeTransactionSheet
        open={categorizeTarget !== null}
        transaction={categorizeTarget}
        onOpenChange={(open) => {
          if (!open) setCategorizeTarget(null);
        }}
      />
    </SafeAreaView>
  );
});
