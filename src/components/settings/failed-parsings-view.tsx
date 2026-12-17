import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Button,
  Card,
  Input,
  ScrollView,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

import {
  activeBusiness$,
  calendarMode$,
} from "@/providers/business_provider";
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
  const [feedback, setFeedback] = useState<string | null>(null);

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
      const summary = await reparseFailedParses({ businessId });
      setFeedback(
        `Scanned ${summary.scannedFailedParses} • Resolved ${summary.resolvedFailedParses} • Imported ${summary.importedTransactions}`,
      );
    } finally {
      setRetryingAll(false);
    }
  };

  const handleRetrySingle = async (entry: FailedParseEntry) => {
    if (retryingId || retryingAll) return;
    setRetryingId(entry.client_id);
    setFeedback(null);
    try {
      const result = await retrySingleFailedParse(entry);
      if (result.resolved) {
        setFeedback(`Resolved message from ${entry.sender}`);
      } else {
        setFeedback(
          result.reason
            ? `Still unparsed: ${result.reason}`
            : `Could not parse message from ${entry.sender}`,
        );
      }
    } finally {
      setRetryingId(null);
    }
  };

  const handleClearSingle = (entry: FailedParseEntry) => {
    deleteFailedParse(entry.client_id);
    setFeedback(`Cleared message from ${entry.sender}`);
  };

  const handleConfirmClearAll = () => {
    deleteFailedParsesByIds(scopedItems.map((item) => item.client_id));
    setConfirmClearAll(false);
    setFeedback("Cleared all failed parsings");
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.background.val }}
      testID="failed-parsings-safe-area"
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
            accessibilityLabel="Back to Tools"
            testID="failed-parsings-back-button"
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
              Failed Parsings
            </Text>
            <Text fontFamily="body" color="textSecondary" fontSize="2">
              {`${scopedItems.length} unparsed bank SMS ${scopedItems.length === 1 ? "message" : "messages"}`}
            </Text>
          </YStack>
        </XStack>

        <ScrollView
          flex={1}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
        >
          <Input
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search sender, message, or reason..."
            bg="surface"
            borderColor="borderColor"
            borderWidth={1}
            rounded="4"
            color="color"
            placeholderTextColor="textMuted"
            testID="failed-parsings-search-input"
          />

          {scopedItems.length > 0 ? (
            <YStack gap="2">
              <XStack gap="2">
                <Button
                  flex={1}
                  bg="ctaLight"
                  disabled={retryingAll || retryingId !== null}
                  onPress={() => void handleRetryAll()}
                  testID="failed-parsings-retry-all-button"
                >
                  <Text color="ctaLightText" fontWeight="700" fontSize="3">
                    {retryingAll ? "Retrying..." : "Retry All"}
                  </Text>
                </Button>
                {confirmClearAll ? (
                  <XStack flex={1} gap="2">
                    <Button
                      flex={1}
                      bg="surface"
                      borderColor="borderColor"
                      borderWidth={1}
                      onPress={() => setConfirmClearAll(false)}
                      testID="failed-parsings-cancel-clear-button"
                    >
                      <Text color="textSecondary" fontWeight="600" fontSize="3">
                        Cancel
                      </Text>
                    </Button>
                    <Button
                      flex={1}
                      bg="expense"
                      onPress={handleConfirmClearAll}
                      testID="failed-parsings-confirm-clear-button"
                    >
                      <Text color="expenseText" fontWeight="700" fontSize="3">
                        Confirm
                      </Text>
                    </Button>
                  </XStack>
                ) : (
                  <Button
                    flex={1}
                    bg="surface"
                    borderColor="borderColor"
                    borderWidth={1}
                    onPress={() => setConfirmClearAll(true)}
                    testID="failed-parsings-clear-all-button"
                  >
                    <Text color="expense" fontWeight="700" fontSize="3">
                      Clear All
                    </Text>
                  </Button>
                )}
              </XStack>
            </YStack>
          ) : null}

          {feedback ? (
            <Card
              bg="surface"
              borderColor="borderColor"
              borderWidth={1}
              rounded="4"
              p="3"
              testID="failed-parsings-feedback"
            >
              <Text fontFamily="body" color="textSecondary" fontSize="2">
                {feedback}
              </Text>
            </Card>
          ) : null}

          {visibleItems.length === 0 ? (
            <Card
              bg="surface"
              borderColor="borderColor"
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
                  color="textSecondary"
                  fontSize="2"
                  text="center"
                >
                  {scopedItems.length === 0
                    ? "All captured bank SMS messages parsed cleanly."
                    : "Try clearing or changing your search filter."}
                </Text>
              </YStack>
            </Card>
          ) : (
            visibleItems.map((entry) => {
              const isRetryingThis = retryingId === entry.client_id;
              return (
                <Card
                  key={entry.client_id}
                  bg="surface"
                  borderColor="borderColor"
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
                    <Text fontFamily="body" color="textMuted" fontSize="1">
                      {formatReceivedAt(entry.received_at, calendarMode)}
                    </Text>
                  </XStack>

                  <XStack items="center" justify="space-between" gap="2">
                    <XStack
                      bg="warningBadgeBg"
                      px="2.5"
                      py="1"
                      rounded="2"
                      shrink={1}
                    >
                      <Text
                        fontFamily="body"
                        color="warning"
                        fontSize="1"
                        fontWeight="700"
                      >
                        {entry.reason ?? "Unknown parse error"}
                      </Text>
                    </XStack>
                    {entry.parser_version ? (
                      <Text fontFamily="body" color="textMuted" fontSize="1">
                        {`v${entry.parser_version}`}
                      </Text>
                    ) : null}
                  </XStack>

                  <YStack
                    bg="background"
                    borderColor="borderColor"
                    borderWidth={1}
                    rounded="3"
                    p="2.5"
                  >
                    <Text fontFamily="body" color="textSecondary" fontSize="2">
                      {entry.body}
                    </Text>
                  </YStack>

                  <XStack gap="2">
                    <Button
                      flex={1}
                      size="sm"
                      bg="ctaLight"
                      disabled={retryingAll || retryingId !== null}
                      onPress={() => void handleRetrySingle(entry)}
                      testID={`failed-parse-retry-${entry.client_id}`}
                    >
                      <Text color="ctaLightText" fontWeight="700" fontSize="2">
                        {isRetryingThis ? "Retrying..." : "Retry"}
                      </Text>
                    </Button>
                    <Button
                      flex={1}
                      size="sm"
                      bg="surface"
                      borderColor="borderColor"
                      borderWidth={1}
                      disabled={retryingAll || isRetryingThis}
                      onPress={() => handleClearSingle(entry)}
                      testID={`failed-parse-clear-${entry.client_id}`}
                    >
                      <Text color="expense" fontWeight="700" fontSize="2">
                        Clear
                      </Text>
                    </Button>
                  </XStack>
                </Card>
              );
            })
          )}
        </ScrollView>
      </YStack>
    </SafeAreaView>
  );
});
