import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import { Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, ScrollView, Text, XStack, YStack, useTheme } from "tamagui";

import { activeBusiness$ } from "@/providers/business_provider";
import { failedParseList$ } from "@/providers/failed_parse_provider";

export interface ToolsViewProps {
  readonly onBack: () => void;
  readonly onOpenFailedParsings: () => void;
}

export const ToolsView = observer(function ToolsView({
  onBack,
  onOpenFailedParsings,
}: ToolsViewProps) {
  const theme = useTheme();
  const activeBusiness = activeBusiness$.get();
  const allFailedParses = failedParseList$.get();

  const failedCount = allFailedParses.filter(
    (entry) =>
      !activeBusiness?.id ||
      !entry.business_id ||
      entry.business_id === activeBusiness.id,
  ).length;

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.background.val }}
      testID="tools-safe-area"
    >
      <YStack flex={1} bg="background">
        <XStack
          items="center"
          gap="3"
          px="4"
          py="3"
          borderBottomColor="borderColor"
          borderBottomWidth={1}
        >
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Back to Business Settings"
            testID="tools-back-button"
          >
            <XStack
              w="9"
              h="9"
              rounded="3"
              bg="surface"
              borderColor="borderColor"
              borderWidth={1}
              items="center"
              justify="center"
            >
              <SymbolView
                name={{
                  ios: "chevron.left",
                  android: "arrow_back",
                  web: "arrow_back",
                }}
                size={18}
                tintColor={theme.color.val}
              />
            </XStack>
          </Pressable>
          <YStack flex={1} gap="0.5">
            <Text
              fontFamily="heading"
              color="color"
              fontSize="7"
              fontWeight="800"
            >
              Tools
            </Text>
            <Text fontFamily="body" color="textSecondary" fontSize="2">
              Handy utilities at your fingertips.
            </Text>
          </YStack>
        </XStack>

        <ScrollView
          flex={1}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
        >
          <Pressable
            onPress={onOpenFailedParsings}
            accessibilityRole="button"
            accessibilityLabel="Failed Parsings"
            testID="tools-failed-parsings-row"
          >
            <Card
              bg="surface"
              borderColor="borderColor"
              borderWidth={1}
              rounded="5"
              p="3.5"
            >
              <XStack items="center" gap="3">
                <YStack
                  w="9"
                  h="9"
                  rounded="3"
                  bg="warningBadgeBg"
                  items="center"
                  justify="center"
                >
                  <SymbolView
                    name={{
                      ios: "exclamationmark.triangle.fill",
                      android: "warning",
                      web: "warning",
                    }}
                    size={18}
                    tintColor={theme.warning.val}
                  />
                </YStack>
                <YStack flex={1} gap="0.5">
                  <Text
                    fontFamily="body"
                    color="color"
                    fontSize="5"
                    fontWeight="700"
                  >
                    Failed Parsings
                  </Text>
                  <Text fontFamily="body" color="textSecondary" fontSize="2">
                    Inspect unparsed bank SMS messages, retry reparsing, or
                    clear resolved items
                  </Text>
                </YStack>
                <XStack items="center" gap="2">
                  {failedCount > 0 ? (
                    <XStack
                      bg="warningBadgeBg"
                      px="2.5"
                      py="1"
                      rounded="pill"
                      testID="tools-failed-parsings-count"
                    >
                      <Text
                        fontFamily="body"
                        color="warning"
                        fontSize="1"
                        fontWeight="700"
                      >
                        {failedCount}
                      </Text>
                    </XStack>
                  ) : null}
                  <SymbolView
                    name={{
                      ios: "chevron.right",
                      android: "chevron_right",
                      web: "chevron_right",
                    }}
                    size={16}
                    tintColor={theme.textSecondary.val}
                  />
                </XStack>
              </XStack>
            </Card>
          </Pressable>
        </ScrollView>
      </YStack>
    </SafeAreaView>
  );
});
