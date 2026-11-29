import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Spacing } from "@/constants/theme";
import {
  persistSmsStatus,
  smsStore$,
  trackHistoricalSms,
  trackIncomingSms,
} from "@/providers/sms_compatibility";
import { when } from "@legendapp/state";
import { Memo, observer } from "@legendapp/state/react";
import {
  requestSmsPermissionAsync,
  startSmsListenerServiceAsync,
  useSmsListener,
} from "expo-sms-listener";
import { useEffect, useState } from "react";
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
import { getInboxSms } from "../../modules/sms-reader";
import config from "../../tamagui.config";

export default observer(function HomeScreen() {
  const [messages, setMessages] = useState([]);
  const [parsedTransactions, setParsedTransactions] = useState([]);
  // console.log("Banks Json: ", BANKS);

  // 1. Listen to incoming SMS while app is in foreground / active
  useSmsListener((msg) => {
    console.log(
      "📩 [Foreground] SMS received:",
      msg.originatingAddress,
      msg.body,
    );
    trackIncomingSms(msg);
  });

  // 2. Hydrate local storage & start Android foreground service
  useEffect(() => {
    (async () => {
      // Wait for AsyncStorage to load saved SMS
      await when(persistSmsStatus.state.isLoadedLocal);
      console.log("✅ SMS Store hydrated successfully!");

      // Request runtime SMS permissions and start persistent foreground service
      const { granted } = await requestSmsPermissionAsync();
      if (granted) {
        await startSmsListenerServiceAsync();
        console.log("🚀 SMS Foreground Service started");
      }
      const rawHistorical = await getInboxSms();
      console.log("raw historical sms", rawHistorical);
      trackHistoricalSms(rawHistorical);
    })();
  }, []);

  // Quick simulation helper to test state without needing another phone
  const addSimulatedSms = () => {
    const timestamp = Date.now();
    trackIncomingSms({
      originatingAddress: "Telebirr",
      body: `You received 4500 ETB at ${new Date(timestamp).toLocaleTimeString()}`,
      timestamp,
    });
  };

  const clearMessages = () => {
    smsStore$.messages.set({});
    console.log("🗑️ Cleared SMS messages");
  };

  return (
    <TamaguiProvider config={config} defaultTheme="light">
      <SafeAreaView style={styles.container}>
        <ThemedView style={styles.card}>
          {/* <ThemedText type="title">Incoming SMS Tracker</ThemedText> */}

          {/* Reactive Hydration Status */}
          <Memo>
            {() => {
              const isLoaded = persistSmsStatus.state.isLoadedLocal.get();
              return (
                <ThemedText style={{ color: isLoaded ? "#4CAF50" : "#FF9800" }}>
                  Storage Hydrated: {isLoaded ? "YES ✅" : "NO ⏳"}
                </ThemedText>
              );
            }}
          </Memo>

          {/* Action Buttons */}
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={styles.btnPrimary}
              onPress={addSimulatedSms}
            >
              <ThemedText style={styles.btnText}>+ Simulate SMS</ThemedText>
            </TouchableOpacity>
            <Button theme="yellow_level2" style={{ borderRadius: 0 }}>
              Tamagui Button
            </Button>
            <TouchableOpacity style={styles.btnDanger} onPress={clearMessages}>
              <ThemedText style={styles.btnText}>Clear</ThemedText>
            </TouchableOpacity>
          </View>

          {/* List of Incoming SMS */}
          <ThemedText style={{ marginTop: Spacing.one }}>
            Tracked SMS:
          </ThemedText>
          <ScrollView style={styles.list} contentContainerStyle={{ gap: 2 }}>
            <Memo>
              {() => {
                const messagesMap = smsStore$.messages.get();
                const list = Object.values(messagesMap ?? {}).sort(
                  (a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0),
                );

                if (list.length === 0) {
                  return (
                    <Text>
                      No SMS tracked yet. Send an SMS to this device or tap
                      Simulate.
                    </Text>
                  );
                }

                return (
                  <>
                    {list.map((sms) => (
                      <Card
                        key={sms.id}
                        size="sm"
                        backgroundColor="black"
                        rounded={4}
                        color="whitesmoke"
                        // rounded={2} // set to 0 for razor-sharp 90° corners
                      >
                        <Card.Header p="3" gap="2">
                          <XStack justify="space-between" items="center">
                            <Text color="white" fontWeight="bold">
                              {sms.originatingAddress}
                            </Text>
                            <Text color="white" fontSize="sm" opacity={0.6}>
                              {new Date(
                                sms.timestamp ?? Date.now(),
                              ).toLocaleTimeString()}
                            </Text>
                          </XStack>

                          <Paragraph size="sm" color="white">
                            {sms.body}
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
  item: {
    padding: 12,
    marginVertical: 4,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  itemHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
});
