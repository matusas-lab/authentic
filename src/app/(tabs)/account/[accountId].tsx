import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "tamagui";

import { AccountDetailPage } from "@/components/accounts/account-detail-page";

export default function AccountDetailScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ accountId?: string }>();
  const accountId = typeof params.accountId === "string" ? params.accountId : "";

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background?.val }}>
      <AccountDetailPage
        accountId={accountId}
        onBack={() => router.back()}
      />
    </SafeAreaView>
  );
}
