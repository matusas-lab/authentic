import type {
  AuthenticationType,
  LocalAuthenticationError,
  LocalAuthenticationOptions,
  LocalAuthenticationResult,
  SecurityLevel,
} from "expo-local-authentication";

export const AuthenticationTypeEnum = {
  FINGERPRINT: 1,
  FACIAL_RECOGNITION: 2,
  IRIS: 3,
} as const;

export const SecurityLevelEnum = {
  NONE: 0,
  SECRET: 1,
  BIOMETRIC_WEAK: 2,
  BIOMETRIC_STRONG: 3,
} as const;

export {
  AuthenticationTypeEnum as AuthenticationType,
  SecurityLevelEnum as SecurityLevel,
};

export const __mockLocalAuthState = {
  hasHardware: false,
  isEnrolled: false,
  securityLevel: 0 as SecurityLevel,
  supportedTypes: [] as AuthenticationType[],
  nextResult: { success: true } as LocalAuthenticationResult,
  authenticateCalls: [] as (LocalAuthenticationOptions | undefined)[],
};

export function __resetLocalAuthenticationMock(): void {
  __mockLocalAuthState.hasHardware = false;
  __mockLocalAuthState.isEnrolled = false;
  __mockLocalAuthState.securityLevel = 0 as SecurityLevel;
  __mockLocalAuthState.supportedTypes = [];
  __mockLocalAuthState.nextResult = { success: true };
  __mockLocalAuthState.authenticateCalls = [];
}

export function __setLocalAuthenticationMock(
  partial: Partial<typeof __mockLocalAuthState>,
): void {
  Object.assign(__mockLocalAuthState, partial);
}

export async function hasHardwareAsync(): Promise<boolean> {
  return __mockLocalAuthState.hasHardware;
}

export async function isEnrolledAsync(): Promise<boolean> {
  return __mockLocalAuthState.isEnrolled;
}

export async function getEnrolledLevelAsync(): Promise<SecurityLevel> {
  return __mockLocalAuthState.securityLevel;
}

export async function supportedAuthenticationTypesAsync(): Promise<
  AuthenticationType[]
> {
  return [...__mockLocalAuthState.supportedTypes];
}

export async function authenticateAsync(
  options?: LocalAuthenticationOptions,
): Promise<LocalAuthenticationResult> {
  __mockLocalAuthState.authenticateCalls.push(options);
  return __mockLocalAuthState.nextResult;
}

export async function cancelAuthenticate(): Promise<void> {
  return undefined;
}

export type {
  AuthenticationType as AuthenticationTypeType,
  LocalAuthenticationError,
  LocalAuthenticationOptions,
  LocalAuthenticationResult,
  SecurityLevel as SecurityLevelType,
};
