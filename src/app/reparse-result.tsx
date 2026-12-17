import { observer } from "@legendapp/state/react";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Text, YStack, useTheme } from "tamagui";

import { AccountReparseResultPage } from "@/components/accounts/account-reparse-result-page";
import { lastReparseResult$ } from "@/providers/reparse_audit_provider";

export default observer(function AccountReparseResultScreen() {
  const theme = useTheme();
  const summary = lastReparseResult$.get();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background.val }}>
      {summary ? (
        <AccountReparseResultPage
          summary={summary}
          onBack={() => router.back()}
        />
      ) : (
        <YStack flex={1} bg="background" p={16} justify="center">
          <Card
            bg="surface"
            borderColor="borderColor"
            borderWidth={1}
            p={20}
            gap={12}
          >
            <Text color="color" fontSize={16} fontWeight="700">
              No reparse summary available
            </Text>
            <Button bg="ctaLight" onPress={() => router.back()} self="flex-start">
              <Text color="ctaLightText" fontWeight="700">
                Back
              </Text>
            </Button>
          </Card>
        </YStack>
      )}
    </SafeAreaView>
  );
});
