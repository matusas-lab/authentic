import type {
  OtpExtractOptions,
  OtpListenerOptions,
  OtpListenerResult,
  RequestPermissionResult,
  SmsFilterOptions,
  SmsMessage,
} from "expo-sms-listener";

export async function requestSmsPermissionAsync(): Promise<RequestPermissionResult> {
  return { granted: false };
}

export async function checkSmsPermissionAsync(): Promise<RequestPermissionResult> {
  return { granted: false };
}

export async function startSmsListenerServiceAsync(): Promise<void> {}

export async function stopSmsListenerServiceAsync(): Promise<void> {}

export function addSmsListener(
  _callback: (message: SmsMessage) => void,
): { remove: () => void } {
  return { remove: () => {} };
}

export function useSmsListener(
  _onMessage: (message: SmsMessage) => void,
): void {}

export function useSmsFilter(
  _filter: SmsFilterOptions,
  _onMessage: (message: SmsMessage) => void,
): void {}

export function extractOtp(
  _body: string,
  _options?: OtpExtractOptions,
): string | null {
  return null;
}

export function useOtpListener(
  _options?: OtpListenerOptions,
): OtpListenerResult {
  return { otp: null, clear: () => {} };
}

const ExpoSmsListenerModule = {
  requestPermissionAsync: requestSmsPermissionAsync,
  checkPermissionAsync: checkSmsPermissionAsync,
  startBackgroundForegroundService: startSmsListenerServiceAsync,
  stopBackgroundForegroundService: stopSmsListenerServiceAsync,
  addListener: (_event: string, cb: (message: SmsMessage) => void) =>
    addSmsListener(cb),
};

export default ExpoSmsListenerModule;
