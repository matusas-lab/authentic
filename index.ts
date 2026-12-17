// index.ts - Custom Expo Router Entry Point
import "expo-router/entry";
import type { SmsBackgroundTaskData } from "expo-sms-listener";
import { AppRegistry } from "react-native";
import { bootstrapCoreStorage } from "./src/bootstrap/app_bootstrap";
import { initializeDefaultBusinessContext } from "./src/repositories/business_repository";
import { onBackgroundMessage } from "./src/services/sms_service";

// headless SMS when the app is FULLY CLOSED (deep sleep / killed by OS)
AppRegistry.registerHeadlessTask(
  "ExpoSmsListenerBackground",
  () => async (data: SmsBackgroundTaskData) => {
    bootstrapCoreStorage();
    initializeDefaultBusinessContext();
    await onBackgroundMessage(data);
  },
);
