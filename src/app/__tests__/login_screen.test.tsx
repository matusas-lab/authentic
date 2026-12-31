import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import * as WebBrowser from "expo-web-browser";
import { signInWithGoogle } from "@/services/auth_service";
import {
  SUSPENDED_STAFF_MESSAGE,
  businessContextBridgeState$,
} from "@/services/business_context_bridge";
import LoginScreen from "../login";

jest.mock("tamagui", () => {
  const mockRN = jest.requireActual<typeof import("react-native")>(
    "react-native",
  );
  return {
    useTheme: () => ({
      background: { val: "#000000" },
      color: { val: "#ffffff" },
    }),
    Theme: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
    View: ({
      children,
      testID,
    }: {
      children?: React.ReactNode;
      testID?: string;
    }) => <mockRN.View testID={testID}>{children}</mockRN.View>,
    YStack: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.View>{children}</mockRN.View>
    ),
    XStack: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.View>{children}</mockRN.View>
    ),
    Card: ({
      children,
      testID,
    }: {
      children?: React.ReactNode;
      testID?: string;
    }) => <mockRN.View testID={testID}>{children}</mockRN.View>,
    Text: ({
      children,
      onPress,
    }: {
      children?: React.ReactNode;
      onPress?: () => void;
    }) => <mockRN.Text onPress={onPress}>{children}</mockRN.Text>,
    Button: ({
      children,
      onPress,
      disabled,
      testID,
    }: {
      children?: React.ReactNode;
      onPress?: () => void;
      disabled?: boolean;
      testID?: string;
    }) => (
      <mockRN.Pressable testID={testID} onPress={onPress} disabled={disabled}>
        {typeof children === "string" ? (
          <mockRN.Text>{children}</mockRN.Text>
        ) : (
          children
        )}
      </mockRN.Pressable>
    ),
  };
});

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock("expo-router", () => {
  const mockRN = jest.requireActual<typeof import("react-native")>(
    "react-native",
  );
  return {
    Stack: { Screen: () => null },
    Link: ({
      children,
      href,
      onPress,
      disabled,
      testID,
      accessibilityRole,
    }: {
      children?: React.ReactNode;
      href?: string;
      onPress?: () => void;
      disabled?: boolean;
      testID?: string;
      accessibilityRole?: "button" | "link";
    }) => (
      <mockRN.Pressable
        testID={testID}
        accessibilityHint={href}
        onPress={onPress}
        disabled={disabled}
        accessibilityRole={accessibilityRole}
      >
        {children}
      </mockRN.Pressable>
    ),
  };
});

jest.mock("expo-image", () => {
  const mockRN = jest.requireActual<typeof import("react-native")>(
    "react-native",
  );
  return {
    Image: (props: Record<string, unknown>) => <mockRN.View {...props} />,
  };
});

jest.mock("expo-web-browser", () => ({
  maybeCompleteAuthSession: jest.fn(),
  warmUpAsync: jest.fn(async () => ({})),
  coolDownAsync: jest.fn(async () => ({})),
  openBrowserAsync: jest.fn(async () => ({ type: "opened" })),
}));

jest.mock("@/services/auth_service", () => ({
  signInWithGoogle: jest.fn(async () => ({
    status: "canceled",
  })),
}));

describe("LoginScreen (M4T6)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    businessContextBridgeState$.set({
      status: "idle",
      needsOnboarding: false,
      lastError: null,
    });
  });

  it("renders Authentic Brand logo, hero copy, and triggers signInWithGoogle from Continue with Google", async () => {
    const screen = await render(<LoginScreen />);

    expect(screen.getByTestId("authentic-brand-logo")).toBeTruthy();
    expect(screen.getAllByText("Authentic").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Your\s+(Business|Digital)\s+Money\./i)).toBeTruthy();
    expect(screen.getByText(/Under\s+Control\./i)).toBeTruthy();

    const googleBtn = screen.getByText("Continue with Google");
    await fireEvent.press(googleBtn);

    await waitFor(() => {
      expect(signInWithGoogle).toHaveBeenCalledTimes(1);
    });
  });

  it("links Sign in here CTA to /staff-login without triggering Google sign-in", async () => {
    const screen = await render(<LoginScreen />);

    const link = screen.getByTestId("sign-in-link-button");
    expect(link.props.accessibilityHint).toBe("/staff-login");

    await fireEvent.press(screen.getByText("Sign in here"));
    expect(signInWithGoogle).not.toHaveBeenCalled();
  });

  it("opens legal links in WebBrowser", async () => {
    const screen = await render(<LoginScreen />);

    await fireEvent.press(screen.getByText("Terms of Service"));
    await fireEvent.press(screen.getByText("Privacy Policy"));
    await fireEvent.press(screen.getByText("Security"));

    expect(WebBrowser.openBrowserAsync).toHaveBeenNthCalledWith(
      1,
      "https://authentic.et/terms",
    );
    expect(WebBrowser.openBrowserAsync).toHaveBeenNthCalledWith(
      2,
      "https://authentic.et/privacy",
    );
    expect(WebBrowser.openBrowserAsync).toHaveBeenNthCalledWith(
      3,
      "https://authentic.et/security",
    );
  });

  it("disables sign-in CTAs and shows Signing in... while sign-in is in flight", async () => {
    let resolveSignIn: (value: { status: "canceled" }) => void = () => {};
    jest.mocked(signInWithGoogle).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSignIn = resolve;
        }),
    );

    const screen = await render(<LoginScreen />);
    const googleButton = screen.getByText("Continue with Google");
    void fireEvent.press(googleButton);

    await waitFor(() => {
      expect(screen.getByText("Signing in...")).toBeTruthy();
      expect(screen.getByTestId("google-sign-in-button")).toBeDisabled();
      expect(screen.getByTestId("sign-in-link-button")).toBeDisabled();
    });

    resolveSignIn({ status: "canceled" });

    await waitFor(() => {
      expect(screen.getByText("Continue with Google")).toBeTruthy();
    });
  });

  it("displays a plain-language offline message when signInWithGoogle fails due to Wi-Fi drop", async () => {
    jest
      .mocked(signInWithGoogle)
      .mockRejectedValueOnce(
        new Error("fetch failed: Fetch request has been canceled"),
      );

    const screen = await render(<LoginScreen />);
    await fireEvent.press(screen.getByText("Continue with Google"));

    await waitFor(() => {
      expect(
        screen.getByText(
          "No internet connection. Please check your Wi-Fi or mobile data and try again.",
        ),
      ).toBeTruthy();
    });
  });

  it("displays a friendly message when signInWithGoogle returns a technical error", async () => {
    jest.mocked(signInWithGoogle).mockResolvedValueOnce({
      status: "error",
      message: "Google Play Services unavailable",
    });

    const screen = await render(<LoginScreen />);
    await fireEvent.press(screen.getByText("Continue with Google"));

    await waitFor(() => {
      expect(
        screen.getByText(
          "We couldn't complete Google sign-in right now. Please try again in a moment.",
        ),
      ).toBeTruthy();
    });
  });

  it("displays the suspended-member banner when bridge status is suspended", async () => {
    businessContextBridgeState$.set({
      status: "suspended",
      needsOnboarding: false,
      lastError: SUSPENDED_STAFF_MESSAGE,
    });

    const screen = await render(<LoginScreen />);
    expect(screen.getByTestId("login-error-card")).toBeTruthy();
    expect(screen.getByText(SUSPENDED_STAFF_MESSAGE)).toBeTruthy();
  });
});
