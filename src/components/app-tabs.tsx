import { Tabs } from "expo-router";
import { SymbolView } from "expo-symbols";
import type { ComponentProps } from "react";
import { Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text, XStack, YStack, useTheme } from "tamagui";

export type AppTabBarProps = Parameters<
  NonNullable<ComponentProps<typeof Tabs>["tabBar"]>
>[0];

export const AUTHENTIC_TABS = [
  {
    name: "index",
    label: "Home",
    accessibilityLabel: "Home",
    icon: { ios: "house.fill", android: "home", web: "home" },
  },
  {
    name: "money",
    label: "Money",
    accessibilityLabel: "Money",
    icon: {
      ios: "wallet.bifold.fill",
      android: "account_balance_wallet",
      web: "account_balance_wallet",
    },
  },
  {
    name: "settings",
    label: "You",
    accessibilityLabel: "Business Settings",
    icon: { ios: "person.fill", android: "person", web: "person" },
  },
] as const;

const SETTINGS_SUBROUTES = new Set([
  "tools",
  "categories",
  "notifications",
  "failed-parsings",
]);

const TAB_BY_NAME = new Map<string, (typeof AUTHENTIC_TABS)[number]>(
  AUTHENTIC_TABS.map((tab) => [tab.name, tab]),
);

export function DarkTabBar({ state, descriptors, navigation }: AppTabBarProps) {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const activeRoute = state.routes[state.index];

  return (
    <XStack
      bg="background"
      borderTopWidth={1}
      borderTopColor="border-color"
      pt="2"
      pb={Math.max(insets.bottom, 10)}
      px="3"
      justify="space-around"
      items="center"
      accessibilityRole="tablist"
    >
      {state.routes
        .filter((route) => TAB_BY_NAME.has(route.name))
        .map((route) => {
          const descriptor = descriptors[route.key];
          const options = descriptor?.options;
          const tabConfig = TAB_BY_NAME.get(route.name);
          const label =
            typeof options?.title === "string"
              ? options.title
              : (tabConfig?.label ?? route.name);
          const accessibilityLabel =
            options?.tabBarAccessibilityLabel ??
            tabConfig?.accessibilityLabel ??
            label;
          const isFocused =
            activeRoute?.key === route.key ||
            (route.name === "settings" &&
              SETTINGS_SUBROUTES.has(activeRoute?.name ?? ""));
          const colorToken = isFocused ? "color" : "placeholder-color";
          const tintColor = isFocused
            ? theme.color?.val
            : theme["placeholder-color"]?.val;

          const onPress = () => {
            const event = navigation.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name, route.params);
            }
          };

          const onLongPress = () => {
            navigation.emit({
              type: "tabLongPress",
              target: route.key,
            });
          };

          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: isFocused }}
              accessibilityLabel={accessibilityLabel}
              onPress={onPress}
              onLongPress={onLongPress}
              style={{ flex: 1, alignItems: "center" }}
            >
              <YStack items="center" gap="1" py="1">
                {tabConfig ? (
                  <SymbolView
                    name={tabConfig.icon}
                    size={20}
                    tintColor={tintColor}
                  />
                ) : null}
                <Text
                  fontFamily="body"
                  fontSize="2"
                  fontWeight={isFocused ? "700" : "500"}
                  color={colorToken}
                >
                  {label}
                </Text>
                <YStack
                  w="1"
                  h="1"
                  rounded={999}
                  bg={isFocused ? "color" : "transparent"}
                />
              </YStack>
            </Pressable>
          );
        })}
    </XStack>
  );
}

export default function AppTabs() {
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <DarkTabBar {...props} />}
    >
      {AUTHENTIC_TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.label,
            tabBarAccessibilityLabel: tab.accessibilityLabel,
          }}
        />
      ))}
    </Tabs>
  );
}
