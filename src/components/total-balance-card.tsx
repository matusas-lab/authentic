import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { Pressable } from "react-native";
import { Card, Separator, Text, XStack, YStack, useTheme } from "tamagui";
import { EtbAmount } from "./etb-currency-logo-white";

export interface TotalBalanceCardProps {
  readonly title?: string;
  readonly totalBalance: number;
  readonly showBalance: boolean;
  readonly onToggleBalance: () => void;
  readonly subtitle?: string;
  readonly totalCredit?: number;
  readonly totalDebit?: number;
  readonly headerLeft?: ReactNode;
  readonly footer?: ReactNode;
}

/**
 * Reusable balance summary card modeled after Totals' `TotalBalanceCard`
 * for Home, Accounts overview, and bank-specific detail views.
 */
export function TotalBalanceCard({
  title = "Bank BALANCE",
  totalBalance,
  showBalance,
  onToggleBalance,
  subtitle,
  totalCredit,
  totalDebit,
  headerLeft,
  footer,
}: TotalBalanceCardProps) {
  const theme = useTheme();
  const hasCreditDebitFooter =
    totalCredit !== undefined && totalDebit !== undefined;

  return (
    <Card
      bg="background"
      borderColor="border-color"
      borderWidth={1}
      p="4"
      rounded="1"
      gap="2.5"
    >
      <XStack items="center" justify="space-between" gap="2">
        <XStack items="center" gap="2" flex={1}>
          {headerLeft}
          <Text
            fontFamily="body"
            color="placeholder-color"
            fontSize="2"
            letterSpacing={1.1}
            fontWeight="600"
          >
            {title}
          </Text>
        </XStack>
      </XStack>

      <XStack justify="space-between" items="center">
        <EtbAmount
          amount={totalBalance}
          masked={!showBalance}
          fontFamily="heading"
          color="color"
          fontSize="10"
          fontWeight="800"
          letterSpacing={-0.5}
          logoSize={80}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Toggle balance visibility"
          onPress={onToggleBalance}
          hitSlop={8}
        >
          <YStack p="1.5">
            <SymbolView
              name={{
                ios: showBalance ? "eye" : "eye.slash",
                android: showBalance ? "visibility" : "visibility_off",
                web: showBalance ? "visibility" : "visibility_off",
              }}
              size={22}
              tintColor={theme["placeholder-color"]?.val}
            />
          </YStack>
        </Pressable>
      </XStack>

      {subtitle ? (
        <Text fontFamily="body" color="placeholder-color" fontSize="3">
          {subtitle}
        </Text>
      ) : null}

      {footer || hasCreditDebitFooter ? (
        <>
          <Separator borderColor="border-color" />
          {footer ?? (
            <XStack items="center" gap="2">
              <EtbAmount
                amount={totalCredit ?? 0}
                prefix="+"
                masked={!showBalance}
                fontFamily="body"
                color="green-500"
                fontSize="3"
                fontWeight="700"
                logoSize={12}
              />
              <Text fontFamily="body" color="placeholder-color" fontSize="3">
                |
              </Text>
              <EtbAmount
                amount={totalDebit ?? 0}
                prefix="-"
                masked={!showBalance}
                fontFamily="body"
                color="red"
                fontSize="3"
                fontWeight="700"
                logoSize={12}
              />
            </XStack>
          )}
        </>
      ) : null}
    </Card>
  );
}
