import * as LocalAuthentication from "expo-local-authentication";
import { Platform } from "react-native";
import { recordDiagnostic } from "../utils/device_diagnostics";

export interface LocalAuthPort {
  readonly hasHardwareAsync: () => Promise<boolean>;
  readonly isEnrolledAsync: () => Promise<boolean>;
  readonly getEnrolledLevelAsync: () => Promise<LocalAuthentication.SecurityLevel>;
  readonly supportedAuthenticationTypesAsync: () => Promise<
    LocalAuthentication.AuthenticationType[]
  >;
  readonly authenticateAsync: (
    options?: LocalAuthentication.LocalAuthenticationOptions,
  ) => Promise<LocalAuthentication.LocalAuthenticationResult>;
}

const defaultLocalAuthPort: LocalAuthPort = {
  hasHardwareAsync: LocalAuthentication.hasHardwareAsync,
  isEnrolledAsync: LocalAuthentication.isEnrolledAsync,
  getEnrolledLevelAsync: LocalAuthentication.getEnrolledLevelAsync,
  supportedAuthenticationTypesAsync:
    LocalAuthentication.supportedAuthenticationTypesAsync,
  authenticateAsync: LocalAuthentication.authenticateAsync,
};

export interface BiometricSupportInfo {
  readonly isHardwareAvailable: boolean;
  readonly isEnrolled: boolean;
  readonly isDeviceLockEnrolled: boolean;
  readonly securityLevel: LocalAuthentication.SecurityLevel;
  readonly supportedTypes: readonly LocalAuthentication.AuthenticationType[];
}

export type StartupUnlockReason =
  | "authenticated"
  | "not_configured"
  | "bypassed"
  | "web";

export type StartupAuthresult =
  | {
      readonly status: "unlocked";
      readonly reason: StartupUnlockReason;
      readonly support?: BiometricSupportInfo;
    }
  | {
      readonly status: "locked";
      readonly errorCode: string;
      readonly message: string;
      readonly support?: BiometricSupportInfo;
    };

let _inFlightUnlockPromise: Promise<StartupAuthresult> | null = null;

export function resetBiometricAuthForTests(): void {
  _inFlightUnlockPromise = null;
}

/**
 * Mirrors Totals `_shouldBypassSecurity`: Android/iOS devices with no configured
 * biometrics or screen lock must never permanently lock out the user.
 */
export function shouldBypassLockError(errorCode?: string | null): boolean {
  if (!errorCode) return false;
  const normalized = errorCode.toLowerCase();
  return (
    normalized.includes("not_available") ||
    normalized.includes("notavailable") ||
    normalized.includes("not_enrolled") ||
    normalized.includes("notenrolled") ||
    normalized.includes("passcode_not_set") ||
    normalized.includes("passcodenotset")
  );
}

function readableAuthFailureMessage(errorCode?: string | null): string {
  switch (errorCode) {
    case "user_cancel":
    case "app_cancel":
    case "system_cancel":
      return "Unlock canceled. Tap below to try again.";
    case "lockout":
      return "Too many attempts. Wait a moment or use your device passcode.";
    case "authentication_failed":
      return "Authentication failed. Tap below to try again.";
    default:
      return "Could not verify identity. Tap below to try again.";
  }
}

export async function checkBiometricSupport(
  port: LocalAuthPort = defaultLocalAuthPort,
): Promise<BiometricSupportInfo> {
  if (Platform.OS === "web") {
    return {
      isHardwareAvailable: false,
      isEnrolled: false,
      isDeviceLockEnrolled: false,
      securityLevel: LocalAuthentication.SecurityLevel.NONE,
      supportedTypes: [],
    };
  }

  try {
    const [isHardwareAvailable, isEnrolled, securityLevel, supportedTypes] =
      await Promise.all([
        port.hasHardwareAsync(),
        port.isEnrolledAsync(),
        port.getEnrolledLevelAsync(),
        port.supportedAuthenticationTypesAsync(),
      ]);

    const enrolled = Boolean(isEnrolled);
    return {
      isHardwareAvailable: Boolean(isHardwareAvailable),
      isEnrolled: enrolled,
      isDeviceLockEnrolled:
        enrolled || securityLevel !== LocalAuthentication.SecurityLevel.NONE,
      securityLevel,
      supportedTypes,
    };
  } catch (error) {
    recordDiagnostic({
      category: "security",
      severity: "warn",
      code: "BIOMETRIC_SUPPORT_CHECK_FAILED",
      message: "Failed to check device biometric hardware support.",
      error,
    });
    return {
      isHardwareAvailable: false,
      isEnrolled: false,
      isDeviceLockEnrolled: false,
      securityLevel: LocalAuthentication.SecurityLevel.NONE,
      supportedTypes: [],
    };
  }
}

/**
 * Prompts biometric/device-passcode unlock at app startup, matching Totals
 * `_authenticateIfAvailable()` in `redesign_shell.dart`.
 */
export async function authenticateForAppUnlock({
  port = defaultLocalAuthPort,
  support: precheckedSupport,
  promptMessage = "Authenticate to access Authentic",
  fallbackLabel = "Enter passcode",
}: {
  readonly port?: LocalAuthPort;
  readonly support?: BiometricSupportInfo;
  readonly promptMessage?: string;
  readonly fallbackLabel?: string;
} = {}): Promise<StartupAuthresult> {
  if (_inFlightUnlockPromise) {
    return _inFlightUnlockPromise;
  }

  if (Platform.OS === "web") {
    return { status: "unlocked", reason: "web" };
  }

  _inFlightUnlockPromise = (async (): Promise<StartupAuthresult> => {
    try {
      const support = precheckedSupport ?? (await checkBiometricSupport(port));
      if (!support.isDeviceLockEnrolled) {
        return {
          status: "unlocked",
          reason: "not_configured",
          support,
        };
      }

      const outcome = await port.authenticateAsync({
        promptMessage,
        fallbackLabel,
        disableDeviceFallback: false,
      });

      if (outcome.success) {
        return {
          status: "unlocked",
          reason: "authenticated",
          support,
        };
      }

      if (shouldBypassLockError(outcome.error)) {
        return {
          status: "unlocked",
          reason: "bypassed",
          support,
        };
      }

      if (
        outcome.error &&
        outcome.error !== "user_cancel" &&
        outcome.error !== "app_cancel" &&
        outcome.error !== "system_cancel" &&
        outcome.error !== "authentication_failed"
      ) {
        recordDiagnostic({
          category: "security",
          severity: "warn",
          code: "BIOMETRIC_PROMPT_ERROR",
          message: `Biometric prompt ended with error: ${outcome.error}`,
          context: { errorCode: outcome.error },
        });
      }

      return {
        status: "locked",
        errorCode: outcome.error ?? "unknown",
        message: readableAuthFailureMessage(outcome.error),
        support,
      };
    } catch (error) {
      const rawCode =
        typeof (error as { code?: unknown })?.code === "string"
          ? (error as { code: string }).code
          : null;
      if (shouldBypassLockError(rawCode)) {
        return { status: "unlocked", reason: "bypassed" };
      }

      recordDiagnostic({
        category: "security",
        severity: "error",
        code: "BIOMETRIC_AUTH_EXCEPTION",
        message: "Biometric unlock threw an unexpected error.",
        error,
      });

      return {
        status: "locked",
        errorCode: rawCode ?? "error",
        message: readableAuthFailureMessage(rawCode),
      };
    } finally {
      _inFlightUnlockPromise = null;
    }
  })();

  return _inFlightUnlockPromise;
}
