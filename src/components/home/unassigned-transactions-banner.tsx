import { observer } from "@legendapp/state/react";
import { useRouter } from "expo-router";
import { Button, Card, Paragraph, Text, XStack } from "tamagui";
import { unassignedTransactions$ } from "@/providers/transaction_provider";

/**
 * Alert banner shown on the Home dashboard when Bank SMS without an explicit
 * account number are held locally pending Owner confirmation (ADR 0007).
 */
export const UnassignedTransactionsBanner = observer(() => {
  const router = useRouter();
  const unassigned = unassignedTransactions$.get();

  if (unassigned.length === 0) {
    return null;
  }

  const count = unassigned.length;
  const label =
    count === 1
      ? "1 Unassigned Transaction"
      : `${count} Unassigned Transactions`;

  return (
    <Card
      testID="unassigned-transactions-banner"
      borderWidth={1}
      bg="background-hover"
      borderColor="orange"
      rounded="4"
      p="3"
      gap="2"
    >
      <XStack justify="space-between" items="center" gap="2">
        <Text color="color" fontSize="4" fontWeight="700">
          {label}
        </Text>
      </XStack>
      <Paragraph color="placeholder-color" fontSize="2">
        Bank SMS without an account number are held locally. They are excluded
        from financial totals and cloud sync until you assign an account or
        dismiss them.
      </Paragraph>
      <Button
        testID="unassigned-transactions-link"
        bg="accent-background"
        color="accent-color"
        onPress={() => router.push("/unassigned-transactions")}
      >
        Review unassigned transactions
      </Button>
    </Card>
  );
});
