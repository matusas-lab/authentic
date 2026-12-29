import { observer } from "@legendapp/state/react";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "tamagui";

import { AddAccountSheet } from "@/components/accounts/add-account-sheet";
import { BankDetailView } from "@/components/accounts/bank-detail-view";
import {
  showBalance$,
  toggleShowBalance,
} from "@/providers/ui_preferences_provider";
import { logTransactionProviderDiagnostics } from "@/utils/transaction_diagnostics";

export default observer(function BankDetailScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ bankId?: string }>();
  const parsedBankId = Number(params.bankId);
  const bankId = Number.isFinite(parsedBankId) ? parsedBankId : 0;

  const showBalance = showBalance$.get();
  const [addSheetBankId, setAddSheetBankId] = useState<number | null>(null);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background?.val }}>
      <BankDetailView
        bankId={bankId}
        showBalance={showBalance}
        onToggleBalance={toggleShowBalance}
        onSelectBank={(nextBankId) =>
          router.replace({
            pathname: "/bank/[bankId]",
            params: { bankId: String(nextBankId) },
          })
        }
        onBackToOverview={() => router.back()}
        onAddAccountForBank={(targetBankId) => setAddSheetBankId(targetBankId)}
        onOpenAccountTransactions={(account) =>
          router.push({
            pathname: "/account/[accountId]",
            params: { accountId: account.id },
          })
        }
      />

      <AddAccountSheet
        open={addSheetBankId !== null}
        onOpenChange={(open) => {
          if (!open) setAddSheetBankId(null);
        }}
        initialBankId={addSheetBankId ?? undefined}
        onAccountAdded={() => {
          logTransactionProviderDiagnostics();
        }}
      />
    </SafeAreaView>
  );
});
