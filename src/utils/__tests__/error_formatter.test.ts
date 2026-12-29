import {
  OFFLINE_ERROR_MESSAGE,
  PERMISSION_DENIED_ERROR_MESSAGE,
  SESSION_EXPIRED_ERROR_MESSAGE,
  STORAGE_FULL_ERROR_MESSAGE,
  formatUserFriendlyError,
} from "../error_formatter";

describe("formatUserFriendlyError", () => {
  it("maps canceled fetch, offline, and timeout errors to a plain-language network message", () => {
    expect(
      formatUserFriendlyError(
        new Error("fetch failed: Fetch request has been canceled"),
      ),
    ).toBe(OFFLINE_ERROR_MESSAGE);
    expect(formatUserFriendlyError("Network request failed")).toBe(
      OFFLINE_ERROR_MESSAGE,
    );
    expect(formatUserFriendlyError({ message: "Request timed out" })).toBe(
      OFFLINE_ERROR_MESSAGE,
    );
  });

  it("maps session, permission, and storage errors to readable messages", () => {
    expect(formatUserFriendlyError("JWT expired")).toBe(
      SESSION_EXPIRED_ERROR_MESSAGE,
    );
    expect(
      formatUserFriendlyError("new row violates row-level security policy"),
    ).toBe(PERMISSION_DENIED_ERROR_MESSAGE);
    expect(formatUserFriendlyError("ENOSPC: no space left on device")).toBe(
      STORAGE_FULL_ERROR_MESSAGE,
    );
  });

  it("masks technical runtime/database jargon with the provided fallback", () => {
    expect(
      formatUserFriendlyError(
        new TypeError("Cannot read properties of undefined (reading 'id')"),
        "Could not save your changes. Please try again.",
      ),
    ).toBe("Could not save your changes. Please try again.");
    expect(
      formatUserFriendlyError("PGRST116: JSON object requested", "Try again."),
    ).toBe("Try again.");
  });

  it("preserves already human-readable messages and uses fallback for empty/null errors", () => {
    expect(formatUserFriendlyError("Business name is required")).toBe(
      "Business name is required",
    );
    expect(formatUserFriendlyError(null, "Fallback message")).toBe(
      "Fallback message",
    );
  });
});
