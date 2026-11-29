// index.ts - Custom Expo Router Entry Point
import "expo-router/entry";
import { AppRegistry } from "react-native";
import { bootstrapCoreStorage } from "./src/bootstrap/app_bootstrap";
import { trackIncomingSms } from "./src/providers/sms_compatibility";

// Handles SMS when the app is FULLY CLOSED (deep sleep / killed by OS)
AppRegistry.registerHeadlessTask(
  "ExpoSmsListenerBackground",
  () => async (data: any) => {
    bootstrapCoreStorage();
    console.log("📱 [HeadlessJS] SMS received while app closed:", data);
    trackIncomingSms(data);
  },
);
