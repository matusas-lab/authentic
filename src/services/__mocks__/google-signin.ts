export const statusCodes = {
  SIGN_IN_CANCELLED: "SIGN_IN_CANCELLED",
  IN_PROGRESS: "IN_PROGRESS",
  PLAY_SERVICES_NOT_AVAILABLE: "PLAY_SERVICES_NOT_AVAILABLE",
  SIGN_IN_REQUIRED: "SIGN_IN_REQUIRED",
  NULL_PRESENTER: "NULL_PRESENTER",
} as const;

export const isErrorWithCode = (
  error: unknown,
): error is { code: string } =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  typeof (error as { code?: unknown }).code === "string";

export const isCancelledResponse = (response: { type?: string }): boolean =>
  response?.type === "cancelled";

export const isSuccessResponse = (response: { type?: string }): boolean =>
  response?.type === "success";

export const GoogleSignin = {
  configure: jest.fn(),
  hasPlayServices: jest.fn(async () => true),
  signIn: jest.fn(async () => ({ type: "cancelled" as const, data: null })),
  signOut: jest.fn(async () => null),
};
