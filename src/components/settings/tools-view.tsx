import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable, Share } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Button,
  Card,
  ScrollView,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

import { activeBusiness$ } from "@/providers/business_provider";
import { failedParseList$ } from "@/providers/failed_parse_provider";
import {
  clearDiagnostics,
  clearQuarantinedTables,
  diagnosticCount$,
  diagnosticRevision$,
  formatDeviceLine,
  getDeviceContextSummary,
  listDiagnostics,
  listQuarantinedTables,
  quarantinedCount$,
} from "@/utils/device_diagnostics";
import { buildFullDeviceDiagnosticReport } from "@/utils/transaction_diagnostics";
import { runUiAction } from "@/utils/ui_action_outcome";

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
  const diagCount = diagnosticCount$.get();
  const quarantineCount = quarantinedCount$.get();
  // Subscribe to monotonic revision so UI refreshes even once ring capacity is full
  void diagnosticRevision$.get();
  const [diagnosticFeedback, setDiagnosticFeedback] = useState<string | null>(
    null,
  );

  const failedCount = allFailedParses.filter(
    (entry) =>
      !activeBusiness?.id ||
      !entry.business_id ||
      entry.business_id === activeBusiness.id,
  ).length;

  const deviceLine = formatDeviceLine(getDeviceContextSummary());
  const recentDiagnostics = listDiagnostics().slice(0, 5);
  const quarantinedTables = listQuarantinedTables();
  const totalAlertCount = diagCount + quarantineCount;

  const handleShareDiagnostics = async () => {
    setDiagnosticFeedback(null);
    const outcome = await runUiAction({
      fn: () => {
        const report = buildFullDeviceDiagnosticReport();
        return Share.share({
          title: "Authentic Device Diagnostic Report",
          message: report,
        });
      },
      code: "TOOLS_DIAGNOSTICS_SHARE_FAILED",
      fallbackMessage: "Could not open share sheet for diagnostics.",
    });
    if (!outcome.ok) {
      setDiagnosticFeedback(outcome.errorMessage);
    }
  };

  const handleClearDiagnostics = () => {
    clearDiagnostics();
    clearQuarantinedTables();
    setDiagnosticFeedback("Cleared diagnostic log");
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.background?.val }}
      testID="tools-safe-area"
    >
      <YStack flex={1} bg="background">
        <XStack
          items="center"
          gap="3"
          px="4"
          py="3"
          borderBottomColor="border-color"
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
              bg="background-hover"
              borderColor="border-color"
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
                tintColor={theme.color?.val}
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
            <Text fontFamily="body" color="placeholder-color" fontSize="2">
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
              bg="background-hover"
              borderColor="border-color"
              borderWidth={1}
              rounded="5"
              p="3.5"
            >
              <XStack items="center" gap="3">
                <YStack
                  w="9"
                  h="9"
                  rounded="3"
                  bg="background-hover"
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
                    tintColor={theme.orange?.val}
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
                  <Text fontFamily="body" color="placeholder-color" fontSize="2">
                    Inspect unparsed bank SMS messages, retry reparsing, or
                    clear resolved items
                  </Text>
                </YStack>
                <XStack items="center" gap="2">
                  {failedCount > 0 ? (
                    <XStack
                      bg="background-hover"
                      px="2.5"
                      py="1"
                      rounded={999}
                      testID="tools-failed-parsings-count"
                    >
                      <Text
                        fontFamily="body"
                        color="orange"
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
                    tintColor={theme["placeholder-color"]?.val}
                  />
                </XStack>
              </XStack>
            </Card>
          </Pressable>

          <Card
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
            rounded="5"
            p="3.5"
            gap="3"
            testID="tools-diagnostics-card"
          >
            <XStack items="center" gap="3">
              <YStack
                w="9"
                h="9"
                rounded="3"
                bg="background"
                borderColor="border-color"
                borderWidth={1}
                items="center"
                justify="center"
              >
                <SymbolView
                  name={{
                    ios: "ladybug.fill",
                    android: "bug_report",
                    web: "bug_report",
                  }}
                  size={18}
                  tintColor={
                    totalAlertCount > 0 ? theme.orange?.val : theme.color?.val
                  }
                />
              </YStack>
              <YStack flex={1} gap="0.5">
                <Text
                  fontFamily="body"
                  color="color"
                  fontSize="5"
                  fontWeight="700"
                >
                  Device Diagnostics
                </Text>
                <Text fontFamily="body" color="placeholder-color" fontSize="2">
                  {deviceLine}
                </Text>
              </YStack>
              {totalAlertCount > 0 ? (
                <XStack
                  bg="background-hover"
                  px="2.5"
                  py="1"
                  rounded={999}
                  testID="tools-diagnostics-count"
                >
                  <Text
                    fontFamily="body"
                    color="orange"
                    fontSize="1"
                    fontWeight="700"
                  >
                    {totalAlertCount}
                  </Text>
                </XStack>
              ) : null}
            </XStack>

            {quarantinedTables.length > 0 ? (
              <YStack
                bg="background-hover"
                rounded="3"
                p="2.5"
                gap="1"
                testID="tools-quarantine-warning"
              >
                <Text
                  fontFamily="body"
                  color="orange"
                  fontSize="2"
                  fontWeight="700"
                >
                  {`Quarantined storage tables: ${quarantinedTables.map((q) => q.table).join(", ")}`}
                </Text>
              </YStack>
            ) : null}

            {recentDiagnostics.length > 0 ? (
              <YStack
                bg="background"
                borderColor="border-color"
                borderWidth={1}
                rounded="3"
                p="2.5"
                gap="1.5"
              >
                {recentDiagnostics.map((entry) => (
                  <Text
                    key={entry.id}
                    fontFamily="body"
                    color="placeholder-color"
                    fontSize="1"
                    numberOfLines={2}
                  >
                    {`[${entry.category}/${entry.code}] ${entry.message}`}
                  </Text>
                ))}
              </YStack>
            ) : (
              <Text fontFamily="body" color="placeholder-color" fontSize="2">
                No crashes or storage warnings recorded on this device.
              </Text>
            )}

            {diagnosticFeedback ? (
              <Text
                fontFamily="body"
                color="placeholder-color"
                fontSize="2"
                testID="tools-diagnostics-feedback"
              >
                {diagnosticFeedback}
              </Text>
            ) : null}

            <XStack gap="2">
              <Button
                flex={1}
                size="sm"
                bg="accent-background"
                onPress={() => void handleShareDiagnostics()}
                testID="tools-share-diagnostics-button"
              >
                <Text color="accent-color" fontWeight="700" fontSize="2">
                  Share Report
                </Text>
              </Button>
              {totalAlertCount > 0 ? (
                <Button
                  flex={1}
                  size="sm"
                  bg="background"
                  borderColor="border-color"
                  borderWidth={1}
                  onPress={handleClearDiagnostics}
                  testID="tools-clear-diagnostics-button"
                >
                  <Text color="placeholder-color" fontWeight="700" fontSize="2">
                    Clear Log
                  </Text>
                </Button>
              ) : null}
            </XStack>
          </Card>
        </ScrollView>
      </YStack>
    </SafeAreaView>
  );
});
