import { businessAccountList$ } from "@/providers/account_provider";
import { unassignedTransactions$ } from "@/providers/transaction_provider";
import { deleteTransaction } from "@/repositories/transaction_repository";
import { getTransactionSourceSmsByReference } from "@/repositories/transaction_source_sms_repository";
import {
  assignUnassignedTransaction,
  dismissUnassignedTransaction,
} from "@/services/sms_service";
import { EtbAmount } from "@/components/etb-currency-logo-white";
import { getBankShortLabel } from "@/utils/formatters";
import { observer } from "@legendapp/state/react";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Button,
  Card,
  Paragraph,
  ScrollView,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

/**
 * Owner review queue for Unassigned Transactions (ADR 0007).
 * Allows assigning each held SMS to a registered Account of the same Bank
 * or dismissing it as non-business (retaining its local fingerprint).
 */
export const UnassignedTransactionsView = observer(() => {
  const theme = useTheme();
  const router = useRouter();
  const unassigned = unassignedTransactions$.get();
  const accounts = businessAccountList$.get();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background?.val }}>
      <ScrollView
        flex={1}
        bg="background"
        contentContainerStyle={{ padding: 16, gap: 16 }}
      >
        <XStack justify="space-between" items="center" gap="3">
          <YStack flex={1} gap="1">
            <Text color="color" fontSize="6" fontWeight="700">
              Unassigned Transactions
            </Text>
            <Paragraph color="placeholder-color" fontSize="2">
              Confirm which registered account each SMS belongs to, or dismiss
              personal/non-business messages.
            </Paragraph>
          </YStack>
          <Button
            bg="background-hover"
            color="color"
            onPress={() => router.back()}
          >
            Back
          </Button>
        </XStack>

        {unassigned.length === 0 ? (
          <Card
            borderWidth={1}
            bg="background-hover"
            borderColor="border-color"
            p="4"
          >
            <Text color="color" fontSize="4" fontWeight="600">
              All caught up
            </Text>
            <Paragraph color="placeholder-color" fontSize="2" mt="1">
              There are no unassigned transactions waiting for review.
            </Paragraph>
          </Card>
        ) : (
          <YStack gap="3">
            {unassigned.map((tx) => {
              const bankLabel = getBankShortLabel(tx.bank_id);
              const bankAccounts = accounts.filter(
                (acc) => acc.bank_id === tx.bank_id && acc.is_active,
              );
              const amountColor = tx.type === "CREDIT" ? "green-500" : "red";
              const sourceSmsBody = tx.reference
                ? (getTransactionSourceSmsByReference(tx.reference)?.body?.trim() ??
                  null)
                : null;

              return (
                <Card
                  key={tx.id}
                  testID={`unassigned-tx-card-${tx.id}`}
                  borderWidth={1}
                  bg="background-hover"
                  borderColor="border-color"
                  rounded="4"
                  p="3"
                  gap="3"
                >
                  <XStack justify="space-between" items="center">
                    <YStack flex={1} gap="1">
                      <Text color="color" fontSize="4" fontWeight="700">
                        {bankLabel}
                      </Text>
                      <Text color="placeholder-color" fontSize="2">
                        {tx.reference ?? "No reference"}
                      </Text>
                    </YStack>
                    <EtbAmount
                      amount={tx.amount}
                      prefix={tx.type === "CREDIT" ? "+" : "-"}
                      color={amountColor}
                      fontSize="4"
                      fontWeight="700"
                      logoSize={13}
                    />
                  </XStack>

                  {sourceSmsBody ? (
                    <Card
                      testID={`unassigned-tx-sms-${tx.id}`}
                      bg="background"
                      borderColor="border-color"
                      borderWidth={1}
                      rounded="3"
                      p="2"
                    >
                      <Paragraph color="placeholder-color" fontSize="2">
                        {sourceSmsBody}
                      </Paragraph>
                    </Card>
                  ) : null}

                  <YStack gap="2">
                    <Text color="placeholder-color" fontSize="2">
                      Assign to registered account:
                    </Text>
                    {bankAccounts.length === 0 ? (
                      <Text color="placeholder-color" fontSize="2">
                        No active accounts found for this bank.
                      </Text>
                    ) : (
                      <XStack flexWrap="wrap" gap="2">
                        {bankAccounts.map((acc) => (
                          <Button
                            key={acc.id}
                            testID={`assign-tx-${tx.id}-to-${acc.id}`}
                            bg="accent-background"
                            color="accent-color"
                            onPress={() =>
                              assignUnassignedTransaction({
                                transactionId: tx.id,
                                accountId: acc.id,
                              })
                            }
                          >
                            {`${acc.account_holder_name} (${acc.account_number_masked})`}
                          </Button>
                        ))}
                      </XStack>
                    )}
                  </YStack>

                  <XStack gap="2">
                    <Button
                      testID={`dismiss-tx-${tx.id}`}
                      flex={1}
                      bg="background"
                      borderColor="border-color"
                      borderWidth={1}
                      color="color"
                      onPress={() => dismissUnassignedTransaction(tx.id)}
                    >
                      Dismiss (Not Business)
                    </Button>
                    <Button
                      testID={`delete-tx-${tx.id}`}
                      bg="background"
                      borderColor="border-color"
                      borderWidth={1}
                      color="red"
                      onPress={() => deleteTransaction(tx.id)}
                    >
                      Delete
                    </Button>
                  </XStack>
                </Card>
              );
            })}
          </YStack>
        )}
      </ScrollView>
    </SafeAreaView>
  );
});
