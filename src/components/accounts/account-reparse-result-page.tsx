import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import {
  Button,
  Card,
  ScrollView,
  Separator,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

import type { Transaction } from "@/models/transaction";
import { calendarMode$ } from "@/providers/business_provider";
import type { AccountReparseAuditSummary } from "@/providers/reparse_audit_provider";
import { getTransactionSourceSmsByReference } from "@/repositories/transaction_source_sms_repository";
import {
  getEffectiveTransactionDate,
  getTransactionCounterparty,
} from "@/utils/account_detail_selectors";
import { formatCalendarDate } from "@/utils/date_formatter";
import { EtbAmount } from "@/components/etb-currency-logo-white";
import { getBankShortLabel } from "@/utils/formatters";
import { transactionDebitOutflow } from "@/utils/transaction_amounts";

export type { AccountReparseAuditSummary };

export interface AccountReparseResultPageProps {
  readonly summary: AccountReparseAuditSummary;
  readonly onBack: () => void;
}

const TransactionAuditCard = observer(function TransactionAuditCard({
  tx,
}: {
  readonly tx: Transaction;
}) {
  const calendarMode = calendarMode$.get();
  const isCredit = (tx.type ?? "").toUpperCase() === "CREDIT";
  const amountValue = isCredit
    ? Math.abs(tx.amount)
    : transactionDebitOutflow(tx);
  const counterparty = getTransactionCounterparty(tx);
  const txDate = getEffectiveTransactionDate(tx);
  const sourceSms = tx.reference
    ? getTransactionSourceSmsByReference(tx.reference)
    : null;

  return (
    <Card
      bg="background-hover"
      borderColor="border-color"
      borderWidth={1}
      p={14}
      gap={10}
      rounded={12}
    >
      <XStack justify="space-between" items="center" gap={8}>
        <Text
          color="color"
          fontSize={14}
          fontWeight="700"
          flex={1}
          numberOfLines={1}
        >
          {counterparty}
        </Text>
        <EtbAmount
          amount={amountValue}
          prefix={isCredit ? "+ " : "- "}
          color={isCredit ? "green-500" : "red"}
          fontSize={14}
          fontWeight="700"
          logoSize={13}
        />
      </XStack>

      <XStack gap={6} flexWrap="wrap">
        <XStack
          bg="background-hover"
          borderColor="border-color"
          borderWidth={1}
          px={8}
          py={3}
          rounded={999}
        >
          <Text color="placeholder-color" fontSize={11} fontWeight="600">
            {(tx.type ?? "UNKNOWN").toUpperCase()}
          </Text>
        </XStack>
        {txDate ? (
          <XStack
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
            px={8}
            py={3}
            rounded={999}
          >
            <Text color="placeholder-color" fontSize={11}>
              {formatCalendarDate(txDate, calendarMode)}
            </Text>
          </XStack>
        ) : null}
        {tx.current_balance != null ? (
          <XStack
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
            px={8}
            py={3}
            rounded={999}
            items="center"
          >
            <EtbAmount
              amount={tx.current_balance}
              prefix="Balance "
              color="placeholder-color"
              fontSize={11}
              logoSize={10}
            />
          </XStack>
        ) : null}
        {tx.owner_account_number ? (
          <XStack
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
            px={8}
            py={3}
            rounded={999}
          >
            <Text color="placeholder-color" fontSize={11}>
              {`Owner ${tx.owner_account_number}`}
            </Text>
          </XStack>
        ) : null}
      </XStack>

      <YStack gap={4}>
        <Text color="placeholder-color" fontSize={12}>
          {`Reference: ${tx.reference ?? "N/A"}`}
        </Text>
        <Text color="placeholder-color" fontSize={11} numberOfLines={3}>
          {`SMS source: ${sourceSms?.body ?? tx.source_message_id ?? "Unavailable"}`}
        </Text>
      </YStack>
    </Card>
  );
});

export function AccountReparseResultPage({
  summary,
  onBack,
}: AccountReparseResultPageProps) {
  const theme = useTheme();
  const { outcome } = summary;
  const imported = outcome.importedTransactionDetails;
  const removed = outcome.removedDuplicateTransactionDetails;
  const bankLabel = getBankShortLabel(summary.bankId);

  return (
    <YStack flex={1} gap={14}>
      <XStack items="center" gap={10}>
        <Button
          circular
          size="sm"
          bg="background-hover"
          borderColor="border-color"
          borderWidth={1}
          accessibilityLabel="Back from Reparse details"
          onPress={onBack}
        >
          <SymbolView
            name={{
              ios: "chevron.left",
              android: "arrow_back",
              web: "arrow_back",
            }}
            size={18}
            tintColor={theme.color?.val}
          />
        </Button>
        <Text color="color" fontSize={18} fontWeight="700">
          Reparse details
        </Text>
      </XStack>

      <ScrollView flex={1} showsVerticalScrollIndicator={false}>
        <YStack gap={16} pb={24}>
          <Card
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
            p={16}
            gap={10}
            rounded={14}
          >
            <Text
              color={
                outcome.permissionDenied || outcome.errorMessage
                  ? "orange"
                  : "color"
              }
              fontSize={15}
              fontWeight="700"
            >
              {outcome.errorMessage
                ? outcome.errorMessage
                : outcome.permissionDenied
                  ? "SMS permission is required to reparse bank messages."
                  : `Reparsed ${summary.selectionCount} ${summary.selectionCount === 1 ? "selection" : "selections"}. ${outcome.importedTransactions} imported, ${outcome.removedDuplicateTransactions} duplicates removed.`}
            </Text>
            <Separator borderColor="border-color" />
            <XStack justify="space-between">
              <Text color="placeholder-color" fontSize={12}>
                Account
              </Text>
              <Text color="color" fontSize={12} fontWeight="600">
                {`${bankLabel} • ${summary.selectionLabel}`}
              </Text>
            </XStack>
            <XStack justify="space-between">
              <Text color="placeholder-color" fontSize={12}>
                Completed
              </Text>
              <Text color="color" fontSize={12} fontWeight="600">
                {summary.completedAt}
              </Text>
            </XStack>
            <XStack justify="space-between">
              <Text color="placeholder-color" fontSize={12}>
                Scanned / Parsed
              </Text>
              <Text color="color" fontSize={12} fontWeight="600">
                {`${outcome.scannedMessages} / ${outcome.parsedMessages}`}
              </Text>
            </XStack>
          </Card>

          <YStack gap={8}>
            <Text color="color" fontSize={15} fontWeight="700">
              {`Imported (${imported.length})`}
            </Text>
            {imported.length === 0 ? (
              <Card
                bg="background-hover"
                borderColor="border-color"
                borderWidth={1}
                p={16}
                rounded={12}
              >
                <Text color="placeholder-color" fontSize={13}>
                  No new transactions imported.
                </Text>
              </Card>
            ) : (
              imported.map((tx) => <TransactionAuditCard key={tx.id} tx={tx} />)
            )}
          </YStack>

          <YStack gap={8}>
            <Text color="color" fontSize={15} fontWeight="700">
              {`Removed duplicates (${removed.length})`}
            </Text>
            {removed.length === 0 ? (
              <Card
                bg="background-hover"
                borderColor="border-color"
                borderWidth={1}
                p={16}
                rounded={12}
              >
                <Text color="placeholder-color" fontSize={13}>
                  No duplicate transactions removed.
                </Text>
              </Card>
            ) : (
              removed.map((tx) => <TransactionAuditCard key={tx.id} tx={tx} />)
            )}
          </YStack>
        </YStack>
      </ScrollView>
    </YStack>
  );
}
