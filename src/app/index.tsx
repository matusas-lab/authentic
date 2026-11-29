import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Spacing } from "@/constants/theme";
import { transactionList$ } from "@/providers/transaction_provider";
import { clearTransactions } from "@/repositories/transaction_repository";
import { clearTransactionSourceSms } from "@/repositories/transaction_source_sms_repository";
import {
  processMessage,
  startSmsIngestion,
  syncMissedBankSmsSinceLastCatchup,
  syncTodayBankSms,
} from "@/services/sms_service";
import { Memo, observer } from "@legendapp/state/react";
import { useEffect } from "react";
import { ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Button,
  Card,
  Paragraph,
  TamaguiProvider,
  Text,
  XStack,
} from "tamagui";
import tamaguiConfig from "../../tamagui.config";

export default observer(function HomeScreen() {
  useEffect(() => {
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
        await syncMissedBankSmsSinceLastCatchup();
      }
    })();

    return () => {
      cancelled = true;
      stopIngestion?.();
    };
  }, []);

  const addSimulatedSms = async () => {
    const timestamp = Date.now();
    const body = `Dear Customer, you have received ETB 4,500.00 from account 1***8132 (Simulated Sender) to your account 1***4623. Your current balance is ETB 12,500.00. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/SIM${timestamp}`;
    await processMessage(body, "CBE", {
      messageDate: new Date(timestamp),
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
  };

  const refreshTodaySms = async () => {
    await syncTodayBankSms();
  };

  const clearMessages = () => {
    clearTransactions();
    clearTransactionSourceSms();
  };

  return (
    <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.card}>
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={styles.btnPrimary}
              onPress={() => {
                void addSimulatedSms();
              }}
            >
              <ThemedText style={styles.btnText}>+ Simulate SMS</ThemedText>
            </TouchableOpacity>
            <Button
              theme="yellow_level2"
              style={{ borderRadius: 0 }}
              onPress={() => {
                void refreshTodaySms();
              }}
            >
              Sync Today
            </Button>
            <TouchableOpacity style={styles.btnDanger} onPress={clearMessages}>
              <ThemedText style={styles.btnText}>Clear</ThemedText>
            </TouchableOpacity>
          </View>

          <ThemedText style={{ marginTop: Spacing.one }}>
            Transactions:
          </ThemedText>
          <ScrollView style={styles.list} contentContainerStyle={{ gap: 2 }}>
            <Memo>
              {() => {
                const list = transactionList$.get();

                if (list.length === 0) {
                  return (
                    <Text>
                      No transactions recorded yet. Send a bank SMS or tap
                      Simulate.
                    </Text>
                  );
                }

                return (
                  <>
                    {list.map((tx) => (
                      <Card
                        key={tx.id}
                        size="sm"
                        backgroundColor="black"
                        rounded={4}
                        color="whitesmoke"
                      >
                        <Card.Header p="3" gap="2">
                          <XStack justify="space-between" items="center">
                            <Text color="white" fontWeight="bold">
                              {tx.creditor ?? tx.receiver ?? tx.reference ?? "Bank SMS"}
                            </Text>
                            <Text color="white" fontSize="sm" opacity={0.6}>
                              {new Date(
                                tx.transaction_at ?? tx.captured_at,
                              ).toLocaleTimeString()}
                            </Text>
                          </XStack>

                          <Paragraph size="sm" color="white">
                            {`${tx.type ?? "TX"} ${tx.currency_code} ${tx.amount.toFixed(2)} • Ref: ${tx.reference ?? "N/A"}`}
                          </Paragraph>
                        </Card.Header>
                      </Card>
                    ))}
                  </>
                );
              }}
            </Memo>
          </ScrollView>
        </ThemedView>
      </SafeAreaView>
    </TamaguiProvider>
  );
});

const styles = StyleSheet.create({
  container: { flex: 1, padding: Spacing.three },
  card: { flex: 1, gap: Spacing.four, padding: Spacing.three },
  buttonRow: {
    flexDirection: "row",
    gap: Spacing.three,
    marginTop: Spacing.two,
  },
  btnPrimary: { backgroundColor: "#90abc7ff", padding: 12, borderRadius: 2 },
  btnDanger: { backgroundColor: "#d86f69ff", padding: 12, borderRadius: 2 },
  btnText: { color: "#FFF", fontWeight: "bold" },
  list: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    marginTop: Spacing.three,
    gap: Spacing.five,
  },
});
