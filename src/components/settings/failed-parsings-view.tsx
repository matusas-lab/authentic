import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { FlatList, Pressable, Share } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Input, Text, XStack, YStack, useTheme } from "tamagui";

import { activeBusiness$, calendarMode$ } from "@/providers/business_provider";
import {
  type FailedParseEntry,
  failedParseList$,
} from "@/providers/failed_parse_provider";
import {
  deleteFailedParse,
  deleteFailedParsesByIds,
} from "@/repositories/failed_parse_repository";
import {
  reparseFailedParses,
  retrySingleFailedParse,
} from "@/services/account_transaction_reparse_service";
import { formatCalendarDateTime } from "@/utils/date_formatter";
import {
  formatDeviceLine,
  getDeviceContextSummary,
} from "@/utils/device_diagnostics";
import { runUiAction } from "@/utils/ui_action_outcome";

export interface FailedParsingsViewProps {
  readonly onBack: () => void;
}

function formatReceivedAt(
  receivedAt: string,
  calendarMode: "gc" | "ec",
): string {
  const parsed = Date.parse(receivedAt);
  if (!Number.isFinite(parsed)) {
    return receivedAt;
  }
  return formatCalendarDateTime(new Date(parsed), calendarMode);
}

export const FailedParsingsView = observer(function FailedParsingsView({
  onBack,
}: FailedParsingsViewProps) {
  const theme = useTheme();
  const activeBusiness = activeBusiness$.get();
  const calendarMode = calendarMode$.get();
  const allFailedParses = failedParseList$.get();

  const [searchQuery, setSearchQuery] = useState("");
  const [retryingAll, setRetryingAll] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [feedback, setFeedback] = useState<{
    readonly message: string;
    readonly isError: boolean;
  } | null>(null);

  const businessId = activeBusiness?.id;
  const scopedItems = allFailedParses.filter(
    (entry) =>
      !businessId || !entry.business_id || entry.business_id === businessId,
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleItems = normalizedQuery
    ? scopedItems.filter(
        (entry) =>
          entry.sender.toLowerCase().includes(normalizedQuery) ||
          entry.body.toLowerCase().includes(normalizedQuery) ||
          (entry.reason ?? "").toLowerCase().includes(normalizedQuery),
      )
    : scopedItems;

  const handleRetryAll = async () => {
    if (retryingAll || scopedItems.length === 0) return;
    setRetryingAll(true);
    setFeedback(null);
    try {
      const outcome = await runUiAction({
        fn: () => reparseFailedParses({ businessId }),
        category: "sms_ingestion",
        code: "FAILED_PARSINGS_RETRY_ALL_FAILED",
        fallbackMessage: "Failed to retry unparsed SMS messages.",
      });
      if (!outcome.ok || !outcome.data) {
        setFeedback({
          message:
            outcome.errorMessage ?? "Failed to retry unparsed SMS messages.",
          isError: true,
        });
        return;
      }
      const summary = outcome.data;
      setFeedback({
        message: `Scanned ${summary.scannedFailedParses} • Resolved ${summary.resolvedFailedParses} • Imported ${summary.importedTransactions}`,
        isError: false,
      });
    } finally {
      setRetryingAll(false);
    }
  };

  const handleRetrySingle = async (entry: FailedParseEntry) => {
    if (retryingId || retryingAll) return;
    setRetryingId(entry.client_id);
    setFeedback(null);
    try {
      const outcome = await runUiAction({
        fn: () => retrySingleFailedParse(entry),
        category: "sms_ingestion",
        code: "FAILED_PARSING_RETRY_SINGLE_FAILED",
        fallbackMessage: `Failed to retry message from ${entry.sender}.`,
        context: { sender: entry.sender },
      });
      if (!outcome.ok || !outcome.data) {
        setFeedback({
          message:
            outcome.errorMessage ??
            `Failed to retry message from ${entry.sender}.`,
          isError: true,
        });
        return;
      }
      const result = outcome.data;
      if (result.resolved) {
        setFeedback({
          message: `Resolved message from ${entry.sender}`,
          isError: false,
        });
      } else {
        setFeedback({
          message: result.reason
            ? `Still unparsed: ${result.reason}`
            : `Could not parse message from ${entry.sender}`,
          isError: false,
        });
      }
    } finally {
      setRetryingId(null);
    }
  };

  const handleClearSingle = async (entry: FailedParseEntry) => {
    const outcome = await runUiAction({
      fn: () => deleteFailedParse(entry.client_id),
      code: "FAILED_PARSING_CLEAR_SINGLE_FAILED",
      fallbackMessage: `Could not clear message from ${entry.sender}.`,
    });
    if (!outcome.ok) {
      setFeedback({
        message: outcome.errorMessage ?? "Could not clear message.",
        isError: true,
      });
      return;
    }
    setFeedback({
      message: `Cleared message from ${entry.sender}`,
      isError: false,
    });
  };

  const handleConfirmClearAll = async () => {
    const outcome = await runUiAction({
      fn: () =>
        deleteFailedParsesByIds(scopedItems.map((item) => item.client_id)),
      code: "FAILED_PARSING_CLEAR_ALL_FAILED",
      fallbackMessage: "Could not clear failed parsings.",
    });
    setConfirmClearAll(false);
    if (!outcome.ok) {
      setFeedback({
        message: outcome.errorMessage ?? "Could not clear failed parsings.",
        isError: true,
      });
      return;
    }
    setFeedback({ message: "Cleared all failed parsings", isError: false });
  };

  const handleShareEntries = async (entries: readonly FailedParseEntry[]) => {
    if (entries.length === 0) return;
    const outcome = await runUiAction({
      fn: () => {
        const deviceLine = formatDeviceLine(getDeviceContextSummary());
        const header = [
          "Authentic Failed Bank SMS Sample",
          `Device: ${deviceLine}`,
          `Count: ${entries.length}`,
        ];
        const blocks = entries
          .slice(0, 25)
          .map((item, idx) =>
            [
              `--- #${idx + 1} ---`,
              `Sender: ${item.sender}`,
              `Received: ${item.received_at}`,
              `Reason: ${item.reason ?? "Unknown parse error"}`,
              `Parser: ${item.parser_version ?? "unknown"}`,
              `Body: ${item.body}`,
            ].join("\n"),
          );
        return Share.share({
          title: "Authentic Failed Bank SMS",
          message: [...header, "", ...blocks].join("\n"),
        });
      },
      code: "FAILED_PARSING_SHARE_FAILED",
      fallbackMessage: "Could not share failed SMS sample.",
    });
    if (!outcome.ok) {
      setFeedback({
        message: outcome.errorMessage ?? "Could not share failed SMS sample.",
        isError: true,
      });
    }
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.background?.val }}
      testID="failed-parsings-safe-area"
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
            accessibilityLabel="Back to Tools"
            testID="failed-parsings-back-button"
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
              Failed Parsings
            </Text>
            <Text fontFamily="body" color="placeholder-color" fontSize="2">
              {`${scopedItems.length} unparsed bank SMS ${scopedItems.length === 1 ? "message" : "messages"}`}
            </Text>
          </YStack>
        </XStack>

        <FlatList<FailedParseEntry>
          style={{ flex: 1 }}
          data={visibleItems}
          keyExtractor={(entry) => entry.client_id}
          showsVerticalScrollIndicator={false}
          initialNumToRender={10}
          maxToRenderPerBatch={8}
          windowSize={5}
          removeClippedSubviews
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
          ListHeaderComponent={
            <YStack gap="3">
              <Input
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search sender, message, or reason..."
                bg="background-hover"
                borderColor="border-color"
                borderWidth={1}
                rounded="4"
                color="color"
                placeholderTextColor="placeholder-color"
                testID="failed-parsings-search-input"
              />

              {scopedItems.length > 0 ? (
                <YStack gap="2">
                  <XStack gap="2">
                    <Button
                      flex={1}
                      bg="accent-background"
                      disabled={retryingAll || retryingId !== null}
                      onPress={() => void handleRetryAll()}
                      testID="failed-parsings-retry-all-button"
                    >
                      <Text color="accent-color" fontWeight="700" fontSize="3">
                        {retryingAll ? "Retrying..." : "Retry All"}
                      </Text>
                    </Button>
                    <Button
                      bg="background-hover"
                      borderColor="border-color"
                      borderWidth={1}
                      disabled={visibleItems.length === 0}
                      onPress={() => void handleShareEntries(visibleItems)}
                      testID="failed-parsings-share-all-button"
                    >
                      <Text color="color" fontWeight="700" fontSize="3">
                        Share
                      </Text>
                    </Button>
                    {confirmClearAll ? (
                      <XStack flex={1} gap="2">
                        <Button
                          flex={1}
                          bg="background-hover"
                          borderColor="border-color"
                          borderWidth={1}
                          onPress={() => setConfirmClearAll(false)}
                          testID="failed-parsings-cancel-clear-button"
                        >
                          <Text
                            color="placeholder-color"
                            fontWeight="600"
                            fontSize="3"
                          >
                            Cancel
                          </Text>
                        </Button>
                        <Button
                          flex={1}
                          bg="red"
                          onPress={() => void handleConfirmClearAll()}
                          testID="failed-parsings-confirm-clear-button"
                        >
                          <Text
                            color="white"
                            fontWeight="700"
                            fontSize="3"
                          >
                            Confirm
                          </Text>
                        </Button>
                      </XStack>
                    ) : (
                      <Button
                        flex={1}
                        bg="background-hover"
                        borderColor="border-color"
                        borderWidth={1}
                        onPress={() => setConfirmClearAll(true)}
                        testID="failed-parsings-clear-all-button"
                      >
                        <Text color="red" fontWeight="700" fontSize="3">
                          Clear All
                        </Text>
                      </Button>
                    )}
                  </XStack>
                </YStack>
              ) : null}

              {feedback ? (
                <Card
                  bg="background-hover"
                  borderColor={feedback.isError ? "red" : "border-color"}
                  borderWidth={1}
                  rounded="4"
                  p="3"
                  testID="failed-parsings-feedback"
                >
                  <Text
                    fontFamily="body"
                    color={feedback.isError ? "red" : "placeholder-color"}
                    fontSize="2"
                  >
                    {feedback.message}
                  </Text>
                </Card>
              ) : null}
            </YStack>
          }
          ListEmptyComponent={
            <Card
              bg="background-hover"
              borderColor="border-color"
              borderWidth={1}
              rounded="5"
              p="5"
              testID="failed-parsings-empty-state"
            >
              <YStack items="center" gap="2">
                <Text
                  fontFamily="heading"
                  color="color"
                  fontSize="5"
                  fontWeight="700"
                >
                  {scopedItems.length === 0
                    ? "No failed parsings"
                    : "No matching failed parsings"}
                </Text>
                <Text
                  fontFamily="body"
                  color="placeholder-color"
                  fontSize="2"
                  text="center"
                >
                  {scopedItems.length === 0
                    ? "All captured bank SMS messages parsed cleanly."
                    : "Try clearing or changing your search filter."}
                </Text>
              </YStack>
            </Card>
          }
          renderItem={({ item: entry }) => {
            const isRetryingThis = retryingId === entry.client_id;
            return (
              <Card
                bg="background-hover"
                borderColor="border-color"
                borderWidth={1}
                rounded="5"
                p="3.5"
                gap="2.5"
                testID={`failed-parse-card-${entry.client_id}`}
              >
                <XStack items="center" justify="space-between" gap="2">
                  <Text
                    fontFamily="heading"
                    color="color"
                    fontSize="4"
                    fontWeight="700"
                  >
                    {entry.sender}
                  </Text>
                  <Text fontFamily="body" color="placeholder-color" fontSize="1">
                    {formatReceivedAt(entry.received_at, calendarMode)}
                  </Text>
                </XStack>

                <XStack items="center" justify="space-between" gap="2">
                  <XStack
                    bg="background-hover"
                    px="2.5"
                    py="1"
                    rounded="2"
                    shrink={1}
                  >
                    <Text
                      fontFamily="body"
                      color="orange"
                      fontSize="1"
                      fontWeight="700"
                    >
                      {entry.reason ?? "Unknown parse error"}
                    </Text>
                  </XStack>
                  {entry.parser_version ? (
                    <Text fontFamily="body" color="placeholder-color" fontSize="1">
                      {`v${entry.parser_version}`}
                    </Text>
                  ) : null}
                </XStack>

                <YStack
                  bg="background"
                  borderColor="border-color"
                  borderWidth={1}
                  rounded="3"
                  p="2.5"
                >
                  <Text fontFamily="body" color="placeholder-color" fontSize="2">
                    {entry.body}
                  </Text>
                </YStack>

                <XStack gap="2">
                  <Button
                    flex={1}
                    size="sm"
                    bg="accent-background"
                    disabled={retryingAll || retryingId !== null}
                    onPress={() => void handleRetrySingle(entry)}
                    testID={`failed-parse-retry-${entry.client_id}`}
                  >
                    <Text color="accent-color" fontWeight="700" fontSize="2">
                      {isRetryingThis ? "Retrying..." : "Retry"}
                    </Text>
                  </Button>
                  <Button
                    size="sm"
                    bg="background-hover"
                    borderColor="border-color"
                    borderWidth={1}
                    onPress={() => void handleShareEntries([entry])}
                    testID={`failed-parse-share-${entry.client_id}`}
                  >
                    <Text color="color" fontWeight="700" fontSize="2">
                      Share
                    </Text>
                  </Button>
                  <Button
                    flex={1}
                    size="sm"
                    bg="background-hover"
                    borderColor="border-color"
                    borderWidth={1}
                    disabled={retryingAll || isRetryingThis}
                    onPress={() => void handleClearSingle(entry)}
                    testID={`failed-parse-clear-${entry.client_id}`}
                  >
                    <Text color="red" fontWeight="700" fontSize="2">
                      Clear
                    </Text>
                  </Button>
                </XStack>
              </Card>
            );
          }}
        />
      </YStack>
    </SafeAreaView>
  );
});
