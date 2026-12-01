import { CASH_CONSTANTS } from "@/constants/cash_constants";
import { getAllBanks } from "@/data/all_banks_from_assets";
import { createAccount } from "@/models/account";
import { accountList$, accountProvider$ } from "@/providers/account_provider";
import {
  failedParseList$,
  failedParseProvider$,
} from "@/providers/failed_parse_provider";
import {
  transactionList$,
  transactionProvider$,
} from "@/providers/transaction_provider";
import {
  clearAccounts,
  ensureCashAccount,
  getAccountsForBank,
  saveAccount,
} from "@/repositories/account_repository";
import {
  getActiveBranch,
  getActiveBusiness,
  initializeDefaultBusinessContext,
} from "@/repositories/business_repository";
import { clearFailedParses } from "@/repositories/failed_parse_repository";
import { clearTransactions } from "@/repositories/transaction_repository";
import { clearTransactionSourceSms } from "@/repositories/transaction_source_sms_repository";
import {
  reparseAccountTransactions,
  reparseFailedParses,
} from "@/services/account_transaction_reparse_service";
import {
  processMessage,
  startSmsIngestion,
  syncMissedBankSmsSinceLastCatchup,
  syncTodayBankSms,
} from "@/services/sms_service";
import { observer } from "@legendapp/state/react";
import { useEffect, useState } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Button,
  Card,
  H4,
  Paragraph,
  ScrollView,
  Separator,
  Text,
  Theme,
  XStack,
  YStack,
} from "tamagui";

const BANK_NAME_BY_ID = new Map<number, string>([
  ...getAllBanks().map(
    (bank) => [bank.id, bank.shortName || bank.name] as const,
  ),
  [CASH_CONSTANTS.BANK_ID, CASH_CONSTANTS.BANK_NAME],
]);

function getBankDisplayName(bankId: number | null | undefined): string {
  if (bankId == null) return "Unknown Bank";
  return BANK_NAME_BY_ID.get(bankId) ?? `Bank ${bankId}`;
}

function seedThreeTestAccounts(): void {
  const ctx =
    getActiveBusiness() && getActiveBranch()
      ? { business: getActiveBusiness()!, branch: getActiveBranch()! }
      : initializeDefaultBusinessContext();

  if (getAccountsForBank(1).length === 0) {
    saveAccount(
      createAccount({
        business_id: ctx.business.id,
        branch_id: ctx.branch.id,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000181714623",
        account_holder_name: "Matusala Abrha (CBE)",
        is_default: true,
      }),
    );
  }
  if (getAccountsForBank(1).length === 0) {
    saveAccount(
      createAccount({
        business_id: ctx.business.id,
        branch_id: ctx.branch.id,
        bank_id: 1,
        account_number_masked: "1***4557",
        account_match_key: "1000569214557",
        account_holder_name: "Merkeb (CBE)",
        is_default: true,
      }),
    );
  }
  if (getAccountsForBank(3).length === 0) {
    saveAccount(
      createAccount({
        business_id: ctx.business.id,
        branch_id: ctx.branch.id,
        bank_id: 1,
        account_number_masked: "1*****45",
        account_match_key: "",
        account_holder_name: "Merkeb (CBE)",
        is_default: true,
      }),
    );
  }

  if (getAccountsForBank(4).length === 0) {
    saveAccount(
      createAccount({
        business_id: ctx.business.id,
        branch_id: ctx.branch.id,
        bank_id: 4,
        account_number_masked: "2940****211",
        account_match_key: "2940****211",
        account_holder_name: "Feysel Sied (Dashen)",
        is_default: true,
      }),
    );
  }
  if (getAccountsForBank(4).length === 0) {
    saveAccount(
      createAccount({
        business_id: ctx.business.id,
        branch_id: ctx.branch.id,
        bank_id: 4,
        account_number_masked: "5916****011",
        account_match_key: "5916453838011",
        account_holder_name: "Matusala (Dashen)",
        is_default: true,
      }),
    );
  }

  if (getAccountsForBank(6).length === 0) {
    saveAccount(
      createAccount({
        business_id: ctx.business.id,
        branch_id: ctx.branch.id,
        bank_id: 6,
        account_number_masked: "0911223344",
        account_match_key: "0914220188",
        account_holder_name: "Matusala (Telebirr 127)",
        is_default: true,
      }),
    );
  }

  ensureCashAccount({
    businessId: ctx.business.id,
    branchId: ctx.branch.id,
  });

  console.log(
    "[M1 Test] Seeded Accounts:",
    Object.values(accountProvider$.byId.peek()),
  );
}

export default observer(function HomeScreen() {
  const [lastAction, setLastAction] = useState<string>(
    "Ready — 3 test accounts (CBE, Dashen, Telebirr 127)",
  );

  const accounts = accountList$.get();
  const transactions = transactionList$.get();
  const failedParses = failedParseList$.get();

  useEffect(() => {
    seedThreeTestAccounts();

    let stopIngestion: (() => void) | undefined;
    let cancelled = false;

    (async () => {
      const ingestion = await startSmsIngestion();
      if (cancelled) {
        ingestion.stop();
        return;
      }
      stopIngestion = ingestion.stop;

      if (ingestion.granted) {
        const catchup = await syncMissedBankSmsSinceLastCatchup();
        console.log("[M1 Test] Startup catch-up:", catchup);
      }
    })();

    return () => {
      cancelled = true;
      stopIngestion?.();
    };
  }, []);

  const simulateCbeSms = async () => {
    const timestamp = Date.now();
    const ref = `SIMCBE${timestamp}`;
    const body = `Dear Matusala Abrha Alemayoh You have received ETB 2,500.00 from account 1***8132 (Simulated Sender) to your account 1***4623. Your current balance is ETB 12,500.00. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/${ref}`;
    const tx = await processMessage(body, "CBE", {
      messageDate: new Date(timestamp),
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
    console.log("[M1 Test] CBE SMS processed:", tx);
    setLastAction(`CBE SMS → ${tx?.reference ?? "failed/duplicate"}`);
  };

  const simulateDashenSms = async () => {
    const timestamp = Date.now();
    const ref = `C12LTWI${timestamp.toString().slice(-8)}`;
    const body = `Dear Feysel, you have successfully transferred ETB 2,000.00 from your account 2940****211 to Feysel Sied Ibrahim tele birr account +251986776393 on 2026-07-27 at 01:21:03 with transaction reference ${ref}. The service charge is ETB 5, VAT (15%) ETB 0.75 and DRRF (5%) ETB 0.25. Your current balance is ETB 21,244.48. Download receipt: = https://receipts.dashenbanksc.com/receipt/${ref}`;
    const tx = await processMessage(body, "DashenBank", {
      messageDate: new Date(timestamp),
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
    console.log("[M1 Test] Dashen SMS processed:", tx);
    setLastAction(`Dashen SMS → ${tx?.reference ?? "failed/duplicate"}`);
  };

  const simulateTelebirrSms = async () => {
    const timestamp = Date.now();
    const ref = `TB${timestamp.toString().slice(-6)}`;
    const body = `Dear Matusala You have received ETB 450.00 from Abebe Bikila (251911223344) on 20/11/2026 14:00:00. Your transaction number is ${ref}. Your current E-Money Account balance is ETB 1,950.00. Thank you for using telebirr.`;
    const tx = await processMessage(body, "127", {
      messageDate: new Date(timestamp),
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
    console.log("[M1 Test] Telebirr (127) SMS processed:", tx);
    setLastAction(
      `Telebirr (127) SMS → ${tx?.reference ?? "failed/duplicate"}`,
    );
  };

  const simulateFailedSms = async () => {
    const timestamp = Date.now();
    const body = `Dear Matusala, your account 1***4623 was debited ETB 150.00 via unrecognized format #${timestamp}.`;
    const tx = await processMessage(body, "CBE", {
      messageDate: new Date(timestamp),
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
    console.log("[M1 Test] Failed SMS result:", tx);
    console.log(
      "[M1 Test] Failed Parses store:",
      Object.values(failedParseProvider$.byId.peek()),
    );
    setLastAction(
      `Failed SMS recorded (${Object.keys(failedParseProvider$.byId.peek()).length} total)`,
    );
  };

  const refreshTodaySms = async () => {
    const syncResult = await syncTodayBankSms();
    console.log("[M1 Test] syncTodayBankSms:", syncResult);
    setLastAction(
      `Sync Today: ${syncResult.added} added / ${syncResult.processed} processed`,
    );
  };

  const runReparseAll = async () => {
    const failedRes = await reparseFailedParses();
    const cbeRes = await reparseAccountTransactions({
      bankId: 1,
      accountNumber: "1***4623",
    });
    const dashenRes = await reparseAccountTransactions({
      bankId: 4,
      accountNumber: "2940****211",
    });
    const telebirrRes = await reparseAccountTransactions({
      bankId: 6,
      accountNumber: "0911223344",
    });
    console.log("[M1 Test] reparseFailedParses:", failedRes);
    console.log("[M1 Test] Reparse CBE:", cbeRes);
    console.log("[M1 Test] Reparse Dashen:", dashenRes);
    console.log("[M1 Test] Reparse Telebirr:", telebirrRes);
    setLastAction(
      `Reparse done (CBE:${cbeRes.importedTransactions}, Dashen:${dashenRes.importedTransactions}, Telebirr:${telebirrRes.importedTransactions})`,
    );
  };

  const logFullState = () => {
    console.log("Accounts:", Object.values(accountProvider$.byId.peek()));
    console.log(
      "Transactions:",
      Object.values(transactionProvider$.byId.peek()),
    );
    console.log(
      "Failed Parses:",
      Object.values(failedParseProvider$.byId.peek()),
    );
    setLastAction("Logged full MMKV state to console");
  };

  const clearAll = () => {
    clearTransactions();
    clearTransactionSourceSms();
    clearFailedParses();
    clearAccounts();
    setLastAction("Cleared all local stores");
  };

  return (
    <Theme name="dark">
      <SafeAreaView style={{ flex: 1, backgroundColor: "#111315" }}>
        <ScrollView
          flex={1}
          bg="#111315"
          contentContainerStyle={{ padding: 16, gap: 16 }}
        >
          <YStack gap={6}>
            <H4 color="#F1F3F5">Milestone 1 Console Harness</H4>
            <Paragraph size="sm" color="#8E95A0">
              {lastAction}
            </Paragraph>
          </YStack>

          <Card
            bg="#191C20"
            borderColor="#2A2E35"
            borderWidth={1}
            p={12}
            gap={10}
          >
            <Text color="#F1F3F5" fontWeight="700" fontSize={15}>
              Simulate Bank SMS & Engine Actions
            </Text>
            <XStack flexWrap="wrap" gap={8}>
              <Button
                size="sm"
                bg="#22C55E"
                color="#111315"
                onPress={() => void simulateCbeSms()}
              >
                + CBE
              </Button>
              <Button
                size="sm"
                bg="#3B82F6"
                color="#F1F3F5"
                onPress={() => void simulateDashenSms()}
              >
                + Dashen
              </Button>
              <Button
                size="sm"
                bg="#06B6D4"
                color="#111315"
                onPress={() => void simulateTelebirrSms()}
              >
                + Telebirr (127)
              </Button>
              <Button
                size="sm"
                bg="#EF4444"
                color="#F1F3F5"
                onPress={() => void simulateFailedSms()}
              >
                + Failed SMS
              </Button>
            </XStack>
            <XStack flexWrap="wrap" gap={8} pt={4}>
              <Button
                size="sm"
                bg="#2A2E35"
                color="#F1F3F5"
                onPress={seedThreeTestAccounts}
              >
                Seed 3 Accounts
              </Button>
              <Button
                size="sm"
                bg="#2A2E35"
                color="#F1F3F5"
                onPress={() => void refreshTodaySms()}
              >
                Sync Today
              </Button>
              <Button
                size="sm"
                bg="#2A2E35"
                color="#F1F3F5"
                onPress={() => void runReparseAll()}
              >
                Reparse All
              </Button>
              <Button
                size="sm"
                bg="#2A2E35"
                color="#F1F3F5"
                onPress={logFullState}
              >
                Log State
              </Button>
              <Button size="sm" bg="#7F1D1D" color="#F1F3F5" onPress={clearAll}>
                Clear All
              </Button>
            </XStack>
          </Card>

          <YStack gap={8}>
            <Text color="#F1F3F5" fontWeight="700" fontSize={15}>
              Accounts ({accounts.length})
            </Text>
            {accounts.map((acc) => (
              <Card
                key={acc.id}
                bg="#191C20"
                borderColor="#2A2E35"
                borderWidth={1}
                p={12}
              >
                <XStack justify="space-between" items="center">
                  <YStack gap={4}>
                    <Text color="#F1F3F5" fontWeight="600">
                      {acc.account_holder_name}
                    </Text>
                    <Text color="#8E95A0" fontSize={12}>
                      {getBankDisplayName(acc.bank_id)} •{" "}
                      {acc.account_number_masked}
                    </Text>
                  </YStack>
                  <Text color="#22C55E" fontWeight="700">
                    {acc.currency_code} {acc.balance.toFixed(2)}
                  </Text>
                </XStack>
              </Card>
            ))}
          </YStack>

          <Separator borderColor="#2A2E35" />

          <YStack gap={8}>
            <Text color="#F1F3F5" fontWeight="700" fontSize={15}>
              Failed Parses ({failedParses.length})
            </Text>
            {failedParses.length === 0 ? (
              <Text color="#8E95A0" fontSize={12}>
                No failed parses captured.
              </Text>
            ) : (
              failedParses.map((fp) => (
                <Card
                  key={fp.client_id}
                  bg="#191C20"
                  borderColor="#7F1D1D"
                  borderWidth={1}
                  p={12}
                  gap={4}
                >
                  <Text color="#EF4444" fontWeight="600" fontSize={12}>
                    {fp.sender} • {fp.reason ?? "Unrecognized"}
                  </Text>
                  <Paragraph size="sm" color="#8E95A0" numberOfLines={2}>
                    {fp.body}
                  </Paragraph>
                </Card>
              ))
            )}
          </YStack>

          <Separator borderColor="#2A2E35" />

          <YStack gap={8} pb={24}>
            <Text color="#F1F3F5" fontWeight="700" fontSize={15}>
              Transactions ({transactions.length})
            </Text>
            {transactions.length === 0 ? (
              <Text color="#8E95A0" fontSize={12}>
                No transactions recorded yet. Tap a Simulate button above.
              </Text>
            ) : (
              transactions.map((tx) => {
                const isCredit = (tx.type ?? "").toUpperCase() === "CREDIT";
                return (
                  <Card
                    key={tx.id}
                    bg="#191C20"
                    borderColor="#2A2E35"
                    borderWidth={1}
                    p={12}
                    gap={4}
                  >
                    <XStack justify="space-between" items="center">
                      <H4 color="#8E95A0" fontSize={12}>
                        {getBankDisplayName(tx.bank_id)}
                      </H4>
                    </XStack>
                    <XStack justify="space-between" items="center">
                      <Text color="#F1F3F5" fontWeight="400" flex={1}>
                        {tx.creditor ??
                          tx.receiver ??
                          tx.reference ??
                          "Bank SMS"}
                      </Text>
                      <Text
                        color={isCredit ? "#22C55E" : "#EF4444"}
                        fontWeight="700"
                      >
                        {isCredit ? "+" : "-"}
                        {tx.currency_code} {tx.amount.toFixed(2)}
                      </Text>
                    </XStack>
                    <XStack justify="space-between" items="center">
                      <Text color="#8E95A0" fontSize={12}>
                        {new Date(
                          tx.transaction_at ?? tx.captured_at,
                        ).toLocaleTimeString()}
                      </Text>
                    </XStack>
                  </Card>
                );
              })
            )}
          </YStack>
        </ScrollView>
      </SafeAreaView>
    </Theme>
  );
});
