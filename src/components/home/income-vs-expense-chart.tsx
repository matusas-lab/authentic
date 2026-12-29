import { useState } from "react";
import { Pressable } from "react-native";
import { Card, Text, XStack, YStack } from "tamagui";
import type { TransactionTrendSeries } from "@/providers/transaction_selectors";
import { formatCompactCurrencyDelta } from "@/utils/formatters";

export type ChartRange = "7D" | "30D";

export interface IncomeVsExpenseChartProps {
  readonly weekSeries: TransactionTrendSeries;
  readonly monthSeries: TransactionTrendSeries;
  readonly showAmounts?: boolean;
}

const CHART_HEIGHT = 84;

export function IncomeVsExpenseChart({
  weekSeries,
  monthSeries,
  showAmounts = true,
}: IncomeVsExpenseChartProps) {
  const [range, setRange] = useState<ChartRange>("7D");
  const activeSeries = range === "7D" ? weekSeries : monthSeries;
  const maxVal = activeSeries.maxValue > 0 ? activeSeries.maxValue : 1;

  return (
    <Card
      bg="background-hover"
      borderColor="border-color"
      borderWidth={1}
      p={16}
      rounded={12}
      gap={12}
    >
      <XStack justify="space-between" items="center">
        <Text
          color="color"
          fontSize={16}
          fontWeight="700"
        >
          Income vs Expense
        </Text>

        <XStack
          bg="background"
          borderColor="border-color"
          borderWidth={1}
          rounded={8}
          p={2}
          gap={2}
        >
          {(["7D", "30D"] as const).map((option) => {
            const selected = range === option;
            return (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setRange(option)}
              >
                <YStack
                  px={10}
                  py={4}
                  rounded={6}
                  bg={selected ? "accent-background" : "transparent"}
                >
                  <Text
                    fontSize={12}
                    fontWeight="700"
                    color={selected ? "accent-color" : "placeholder-color"}
                  >
                    {option}
                  </Text>
                </YStack>
              </Pressable>
            );
          })}
        </XStack>
      </XStack>

      <XStack items="center" gap={12}>
        <Text color="green-500" fontSize={13} fontWeight="700">
          {showAmounts
            ? `+${formatCompactCurrencyDelta(activeSeries.totalIncome)}`
            : "+***"}
        </Text>
        <Text color="placeholder-color" fontSize={13}>
          |
        </Text>
        <Text color="red" fontSize={13} fontWeight="700">
          {showAmounts
            ? `-${formatCompactCurrencyDelta(activeSeries.totalExpense)}`
            : "-***"}
        </Text>
        <Text color="placeholder-color" fontSize={12}>
          {range === "7D" ? "Last 7 days" : "Last 30 days"}
        </Text>
      </XStack>

      {activeSeries.maxValue <= 0 ? (
        <YStack h={CHART_HEIGHT} items="center" justify="center">
          <Text color="placeholder-color" fontSize={13}>
            No activity in the last {range === "7D" ? "7" : "30"} days.
          </Text>
        </YStack>
      ) : (
        <XStack
          h={CHART_HEIGHT}
          items="flex-end"
          justify="space-between"
          gap={range === "7D" ? 8 : 2}
        >
          {activeSeries.incomePoints.map((incomeVal, idx) => {
            const expenseVal = activeSeries.expensePoints[idx] ?? 0;
            const incomeHeight =
              incomeVal > 0
                ? Math.max(4, Math.round((incomeVal / maxVal) * CHART_HEIGHT))
                : 2;
            const expenseHeight =
              expenseVal > 0
                ? Math.max(4, Math.round((expenseVal / maxVal) * CHART_HEIGHT))
                : 2;
            return (
              <XStack
                key={`bar-${range}-${idx}`}
                flex={1}
                items="flex-end"
                justify="center"
                gap={2}
                h={CHART_HEIGHT}
              >
                <YStack
                  flex={1}
                  h={incomeHeight}
                  bg={incomeVal > 0 ? "green-500" : "border-color"}
                  rounded={2}
                />
                <YStack
                  flex={1}
                  h={expenseHeight}
                  bg={expenseVal > 0 ? "red" : "border-color"}
                  rounded={2}
                />
              </XStack>
            );
          })}
        </XStack>
      )}
    </Card>
  );
}
