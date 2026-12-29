import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text, XStack, YStack, useTheme } from "tamagui";

import {
  AccountsTab,
  type AccountsTabPorts,
} from "@/components/accounts/accounts-tab";
import { ActivityTab } from "@/components/money/activity-tab";

export type MoneySubTab = "activity" | "accounts";

export interface MoneyScreenProps {
  readonly ports?: AccountsTabPorts;
}

export default function MoneyScreen({ ports }: MoneyScreenProps = {}) {
  const theme = useTheme();
  const params = useLocalSearchParams<{ tab?: string }>();
  const requestedTab: MoneySubTab =
    params.tab === "accounts" ? "accounts" : "activity";
  const [selection, setSelection] = useState<{
    forParam: string | undefined;
    tab: MoneySubTab;
  } | null>(null);

  const activeTab: MoneySubTab =
    selection && selection.forParam === params.tab
      ? selection.tab
      : requestedTab;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background?.val }}>
      <YStack flex={1} bg="background" p={16} gap={16}>
          <XStack
            borderBottomWidth={1}
            borderBottomColor="border-color"
          >
            {(
              [
                { key: "activity", label: "Activity" },
                { key: "accounts", label: "Accounts" },
              ] as const
            ).map((item) => {
              const selected = activeTab === item.key;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() =>
                    setSelection({ forParam: params.tab, tab: item.key })
                  }
                  style={{
                    flex: 1,
                    alignItems: "center",
                    paddingVertical: 12,
                    borderBottomWidth: 2,
                    borderBottomColor: selected
                      ? theme.color?.val
                      : "transparent",
                  }}
                >
                  <Text
                    fontSize={15}
                    fontWeight={selected ? "700" : "500"}
                    color={selected ? "color" : "placeholder-color"}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </XStack>

          {activeTab === "accounts" ? (
            <AccountsTab ports={ports} />
          ) : (
            <ActivityTab />
          )}
      </YStack>
    </SafeAreaView>
  );
}
