// index.ts - Custom Expo Router Entry Point
import "expo-router/entry";
import type { SmsBackgroundTaskData } from "expo-sms-listener";
import { AppRegistry } from "react-native";
import { runHeadlessSmsBackgroundTask } from "./src/bootstrap/headless_sms_task";
import { installGlobalErrorHandlers } from "./src/utils/device_diagnostics";

installGlobalErrorHandlers();

// Headless SMS when the app is FULLY CLOSED (deep sleep / killed by OS)
AppRegistry.registerHeadlessTask(
  "ExpoSmsListenerBackground",
  () => async (data: SmsBackgroundTaskData) => {
    await runHeadlessSmsBackgroundTask(data);
  },
);
