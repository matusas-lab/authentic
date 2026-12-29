import * as LocalAuthentication from "expo-local-authentication";
import {
  listDiagnostics,
  resetDiagnosticsForTests,
} from "../../utils/device_diagnostics";
import {
  __mockLocalAuthState,
  __resetLocalAuthenticationMock,
  __setLocalAuthenticationMock,
} from "../__mocks__/expo-local-authentication";
import {
  authenticateForAppUnlock,
  checkBiometricSupport,
  resetBiometricAuthForTests,
  shouldBypassLockError,
} from "../biometric_auth_service";

describe("biometric_auth_service (Totals startup lock parity)", () => {
  beforeEach(() => {
    resetBiometricAuthForTests();
    resetDiagnosticsForTests();
    __resetLocalAuthenticationMock();
  });

  afterEach(() => {
    resetBiometricAuthForTests();
    resetDiagnosticsForTests();
    __resetLocalAuthenticationMock();
  });

  it("checks hardware & enrolled support and handles hardware check exceptions cleanly", async () => {
    __setLocalAuthenticationMock({
      hasHardware: true,
      isEnrolled: true,
      securityLevel: LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG,
      supportedTypes: [LocalAuthentication.AuthenticationType.FINGERPRINT],
    });

    const support = await checkBiometricSupport();
    expect(support).toEqual({
      isHardwareAvailable: true,
      isEnrolled: true,
      isDeviceLockEnrolled: true,
      securityLevel: LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG,
      supportedTypes: [LocalAuthentication.AuthenticationType.FINGERPRINT],
    });

    const failing = await checkBiometricSupport({
      hasHardwareAsync: async () => {
        throw new Error("Biometric HAL unavailable");
      },
      isEnrolledAsync: async () => false,
      getEnrolledLevelAsync: async () => LocalAuthentication.SecurityLevel.NONE,
      supportedAuthenticationTypesAsync: async () => [],
      authenticateAsync: async () => ({
        success: false,
        error: "not_available",
      }),
    });
    expect(failing.isHardwareAvailable).toBe(false);
    expect(listDiagnostics()[0]?.code).toBe("BIOMETRIC_SUPPORT_CHECK_FAILED");
  });

  it("unlocks automatically when device has no configured biometrics or passcode", async () => {
    __setLocalAuthenticationMock({
      hasHardware: false,
      isEnrolled: false,
      securityLevel: LocalAuthentication.SecurityLevel.NONE,
    });

    const outcome = await authenticateForAppUnlock();
    expect(outcome.status).toBe("unlocked");
    if (outcome.status === "unlocked") {
      expect(outcome.reason).toBe("not_configured");
    }
    expect(__mockLocalAuthState.authenticateCalls).toHaveLength(0);
  });

  it("prompts biometric/device-passcode on startup and unlocks on success", async () => {
    __setLocalAuthenticationMock({
      hasHardware: true,
      isEnrolled: true,
      securityLevel: LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG,
      nextResult: { success: true },
    });

    const outcome = await authenticateForAppUnlock();
    expect(outcome.status).toBe("unlocked");
    if (outcome.status === "unlocked") {
      expect(outcome.reason).toBe("authenticated");
    }
    expect(__mockLocalAuthState.authenticateCalls[0]).toEqual({
      promptMessage: "Authenticate to access Authentic",
      fallbackLabel: "Enter passcode",
      disableDeviceFallback: false,
    });
  });

  it("stays locked on user cancel and bypasses cleanly on not_enrolled / not_available errors", async () => {
    __setLocalAuthenticationMock({
      hasHardware: true,
      isEnrolled: true,
      securityLevel: LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG,
      nextResult: { success: false, error: "user_cancel" },
    });

    const canceled = await authenticateForAppUnlock();
    expect(canceled.status).toBe("locked");
    if (canceled.status === "locked") {
      expect(canceled.errorCode).toBe("user_cancel");
      expect(canceled.message).toContain("canceled");
    }

    __setLocalAuthenticationMock({
      nextResult: { success: false, error: "not_enrolled" },
    });
    const bypassed = await authenticateForAppUnlock();
    expect(bypassed.status).toBe("unlocked");
    if (bypassed.status === "unlocked") {
      expect(bypassed.reason).toBe("bypassed");
    }

    expect(shouldBypassLockError("not_available")).toBe(true);
    expect(shouldBypassLockError("passcode_not_set")).toBe(true);
    expect(shouldBypassLockError("user_cancel")).toBe(false);
  });

  it("coalesces concurrent unlock prompts to a single native authenticateAsync call", async () => {
    let callCount = 0;
    let resolvePrompt!: (
      res: LocalAuthentication.LocalAuthenticationResult,
    ) => void;

    const port = {
      hasHardwareAsync: async () => true,
      isEnrolledAsync: async () => true,
      getEnrolledLevelAsync: async () =>
        LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG,
      supportedAuthenticationTypesAsync: async () => [
        LocalAuthentication.AuthenticationType.FINGERPRINT,
      ],
      authenticateAsync: () => {
        callCount += 1;
        return new Promise<LocalAuthentication.LocalAuthenticationResult>(
          (resolve) => {
            resolvePrompt = resolve;
          },
        );
      },
    };

    const p1 = authenticateForAppUnlock({ port });
    const p2 = authenticateForAppUnlock({ port });
    await new Promise((r) => setTimeout(r, 0));
    expect(callCount).toBe(1);

    resolvePrompt({ success: true });
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.status).toBe("unlocked");
    expect(r2.status).toBe("unlocked");
  });
});
