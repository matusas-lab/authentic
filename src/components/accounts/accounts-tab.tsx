import { TotalBalanceCard } from "@/components/total-balance-card";
import { CASH_CONSTANTS } from "@/constants/cash_constants";
import type { Bank } from "@/models/bank";
import {
  type BankSummary,
  accountsOverviewSummary$,
  bankSummaries$,
} from "@/providers/transaction_selectors";
import {
  showBalance$,
  toggleShowBalance,
} from "@/providers/ui_preferences_provider";
import {
  type DetectedBank,
  detectUnregisteredBanks,
} from "@/services/bank_detection_service";
import type { SmsIngestionPorts } from "@/services/sms_service";
import { EtbAmount } from "@/components/etb-currency-logo-white";
import { getBankShortLabel } from "@/utils/formatters";
import { logTransactionProviderDiagnostics } from "@/utils/transaction_diagnostics";
import { observer } from "@legendapp/state/react";
import { router } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable } from "react-native";
import { Card, ScrollView, Text, XStack, YStack } from "tamagui";
import { AddAccountSheet } from "./add-account-sheet";
import { BankLogoAvatar } from "./bank-logo-avatar";

export interface AccountsTabPorts {
  readonly inboxReader?: SmsIngestionPorts["inboxReader"];
}

export interface AccountsTabProps {
  readonly ports?: AccountsTabPorts;
  readonly onBankTap?: (bankId: number) => void;
}

interface AddSheetDraft {
  readonly open: boolean;
  readonly initialBankId?: number | null;
  readonly initialBank?: Bank | null;
  readonly accountHolderNameSuggestion?: string | null;
}

function formatCompactCount(
  count: number,
  singular: string,
  plural: string,
): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

type GridItem =
  | { kind: "configured"; summary: BankSummary }
  | { kind: "detected"; detected: DetectedBank }
  | { kind: "add" };

export const AccountsTab = observer(function AccountsTab({
  ports,
  onBankTap,
}: AccountsTabProps) {
  const summaries = bankSummaries$.get();
  const overview = accountsOverviewSummary$.get();

  const showBalance = showBalance$.get();
  const [detectedBanks, setDetectedBanks] = useState<DetectedBank[]>([]);
  const [detectionError, setDetectionError] = useState<string | null>(null);
  const [sheetDraft, setSheetDraft] = useState<AddSheetDraft>({ open: false });

  const loadDetectedBanks = useCallback(
    async (forceRefresh = false) => {
      try {
        const outcome = await detectUnregisteredBanks({
          forceRefresh,
          ports: ports?.inboxReader
            ? { inboxReader: ports.inboxReader }
            : undefined,
        });
        setDetectedBanks(outcome.detectedBanks);
        if (outcome.permissionDenied || outcome.errorMessage) {
          setDetectionError(
            outcome.errorMessage ??
              "SMS permission is required to detect bank accounts.",
          );
        } else {
          setDetectionError(null);
        }
      } catch (err) {
        setDetectionError(
          err instanceof Error
            ? err.message
            : "Could not scan SMS inbox for bank accounts.",
        );
      }
    },
    [ports?.inboxReader],
  );

  useEffect(() => {
    void loadDetectedBanks(false);
  }, [loadDetectedBanks, summaries.length]);

  useEffect(() => {
    logTransactionProviderDiagnostics();
  }, []);

  const openAddSheet = (draft?: Omit<AddSheetDraft, "open">) => {
    setSheetDraft({
      open: true,
      initialBankId: draft?.initialBankId,
      initialBank: draft?.initialBank,
      accountHolderNameSuggestion: draft?.accountHolderNameSuggestion,
    });
  };

  const gridItems: GridItem[] = [
    ...summaries.map((summary): GridItem => ({ kind: "configured", summary })),
    ...detectedBanks.map(
      (detected): GridItem => ({ kind: "detected", detected }),
    ),
    { kind: "add" },
  ];

  const rows: GridItem[][] = [];
  for (let i = 0; i < gridItems.length; i += 2) {
    rows.push(gridItems.slice(i, i + 2));
  }

  const reparsePorts = useMemo(
    () => (ports?.inboxReader ? { inboxReader: ports.inboxReader } : undefined),
    [ports?.inboxReader],
  );

  return (
    <>
      <ScrollView
        flex={1}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ gap: 14, paddingBottom: 24 }}
      >
        <TotalBalanceCard
          totalBalance={overview.totalBalance}
          showBalance={showBalance}
          onToggleBalance={toggleShowBalance}
          subtitle={`${formatCompactCount(overview.bankCount, "Bank", "Banks")} | ${formatCompactCount(overview.accountCount, "Account", "Accounts")} | ${formatCompactCount(overview.transactionCount, "Transaction", "Transactions")}`}
          totalCredit={overview.totalCredit}
          totalDebit={overview.totalDebit}
        />

        {detectionError ? (
          <Card
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
            p={12}
            rounded={12}
            testID="accounts-detection-error"
          >
            <XStack items="center" justify="space-between" gap={8}>
              <Text color="orange" fontSize={12} fontWeight="600" flex={1}>
                {detectionError}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry bank detection"
                onPress={() => void loadDetectedBanks(true)}
              >
                <Text color="color" fontSize={12} fontWeight="700">
                  Retry
                </Text>
              </Pressable>
            </XStack>
          </Card>
        ) : null}

        <YStack gap={12}>
          {rows.map((row, rowIndex) => (
            <XStack key={`row-${rowIndex}`} gap={12}>
              {row.map((item) => {
                if (item.kind === "configured") {
                  const { summary } = item;
                  const isCash = summary.bankId === CASH_CONSTANTS.BANK_ID;
                  const label = isCash
                    ? "Cash Wallet"
                    : getBankShortLabel(summary.bankId);
                  const subtitle = isCash
                    ? "On-hand cash"
                    : formatCompactCount(
                        summary.accountCount,
                        "Account",
                        "Accounts",
                      );
                  const hasTotal = summary.hasAccountsIncludedInTotalBalance;

                  return (
                    <Pressable
                      key={`bank-${summary.bankId}`}
                      style={{ flex: 1 }}
                      onPress={() => {
                        if (onBankTap) {
                          onBankTap(summary.bankId);
                        } else {
                          router.push({
                            pathname: "/bank/[bankId]",
                            params: { bankId: String(summary.bankId) },
                          });
                        }
                      }}
                    >
                      <Card
                        flex={1}
                        bg="background-hover"
                        borderColor="border-color"
                        borderWidth={1}
                        p={14}
                        rounded={12}
                        gap={8}
                      >
                        <XStack justify="space-between" items="flex-start">
                          <Text
                            flex={1}
                            color="color"
                            fontSize={16}
                            fontWeight="700"
                          >
                            {label}
                          </Text>
                          <BankLogoAvatar
                            bankId={summary.bankId}
                            label={label}
                            size={38}
                          />
                        </XStack>
                        <Text color="placeholder-color" fontSize={12}>
                          {subtitle}
                        </Text>
                        {!hasTotal ? (
                          <Text
                            color="placeholder-color"
                            fontSize={13}
                            fontWeight="600"
                          >
                            Not in total balance
                          </Text>
                        ) : showBalance ? (
                          <EtbAmount
                            amount={summary.totalBalance}
                            color="placeholder-color"
                            fontSize={13}
                            fontWeight="600"
                            logoSize={12}
                          />
                        ) : (
                          <Text
                            color="placeholder-color"
                            fontSize={13}
                            fontWeight="600"
                          >
                            *****
                          </Text>
                        )}
                      </Card>
                    </Pressable>
                  );
                }

                if (item.kind === "detected") {
                  const { detected } = item;

                  return (
                    <Pressable
                      key={`detected-${detected.bank.id}`}
                      style={{ flex: 1 }}
                      onPress={() =>
                        openAddSheet({
                          initialBankId: detected.bank.id,
                          initialBank: detected.bank,
                          accountHolderNameSuggestion:
                            detected.accountHolderSuggestions.join(" / "),
                        })
                      }
                    >
                      <Card
                        flex={1}
                        bg="background-hover"
                        borderColor="border-color"
                        borderWidth={1}
                        p={14}
                        rounded={12}
                        gap={8}
                      >
                        <XStack justify="space-between" items="flex-start">
                          <Text
                            flex={1}
                            color="placeholder-color"
                            fontSize={16}
                            fontWeight="700"
                          >
                            {detected.bank.short_name}
                          </Text>
                          <BankLogoAvatar
                            bankId={detected.bank.id}
                            label={detected.bank.short_name}
                            size={38}
                          />
                        </XStack>
                        <Text color="placeholder-color" fontSize={12}>
                          {formatCompactCount(
                            detected.messageCount,
                            "message",
                            "messages",
                          )}
                        </Text>
                        <XStack
                          self="flex-start"
                          bg="border-color"
                          px={8}
                          py={4}
                          rounded={6}
                          items="center"
                          gap={4}
                        >
                          <Text color="color" fontSize={11} fontWeight="700">
                            +
                          </Text>
                          <Text color="color" fontSize={11} fontWeight="600">
                            Tap to add
                          </Text>
                        </XStack>
                      </Card>
                    </Pressable>
                  );
                }

                return (
                  <Pressable
                    key="add-account-card"
                    style={{ flex: 1 }}
                    onPress={() => openAddSheet()}
                  >
                    <Card
                      flex={1}
                      bg="background-hover"
                      borderColor="border-color"
                      borderWidth={1}
                      p={14}
                      rounded={12}
                      gap={8}
                    >
                      <XStack justify="space-between" items="flex-start">
                        <Text
                          flex={1}
                          color="color"
                          fontSize={16}
                          fontWeight="700"
                        >
                          Add Account
                        </Text>
                        <YStack
                          w={38}
                          h={38}
                          rounded={999}
                          borderColor="border-color"
                          borderWidth={1}
                          items="center"
                          justify="center"
                        >
                          <Text
                            color="placeholder-color"
                            fontSize={20}
                            fontWeight="600"
                          >
                            +
                          </Text>
                        </YStack>
                      </XStack>
                      <Text color="placeholder-color" fontSize={12}>
                        Register new
                      </Text>
                      <Text
                        color="placeholder-color"
                        fontSize={13}
                        fontWeight="600"
                      >
                        Bank Account
                      </Text>
                    </Card>
                  </Pressable>
                );
              })}
              {row.length === 1 ? <YStack flex={1} /> : null}
            </XStack>
          ))}
        </YStack>
      </ScrollView>

      <AddAccountSheet
        open={sheetDraft.open}
        onOpenChange={(open) => setSheetDraft((prev) => ({ ...prev, open }))}
        initialBankId={sheetDraft.initialBankId}
        initialBank={sheetDraft.initialBank}
        accountHolderNameSuggestion={sheetDraft.accountHolderNameSuggestion}
        onAccountAdded={() => {
          void loadDetectedBanks(false);
        }}
        ports={reparsePorts}
      />
    </>
  );
});
