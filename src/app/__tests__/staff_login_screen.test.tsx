import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { signInWithStaffCredentials } from "@/services/auth_service";
import StaffLoginScreen from "../staff-login";

jest.mock("tamagui", () => {
  const mockRN = jest.requireActual<typeof import("react-native")>(
    "react-native",
  );
  return {
    useTheme: () => ({
      background: { val: "#000000" },
      color: { val: "#ffffff" },
      "placeholder-color": { val: "#a1a1aa" },
    }),
    View: ({
      children,
      testID,
    }: {
      children?: React.ReactNode;
      testID?: string;
    }) => <mockRN.View testID={testID}>{children}</mockRN.View>,
    YStack: ({
      children,
      testID,
    }: {
      children?: React.ReactNode;
      testID?: string;
    }) => <mockRN.View testID={testID}>{children}</mockRN.View>,
    XStack: ({
      children,
      testID,
    }: {
      children?: React.ReactNode;
      testID?: string;
    }) => <mockRN.View testID={testID}>{children}</mockRN.View>,
    ScrollView: ({
      children,
      testID,
    }: {
      children?: React.ReactNode;
      testID?: string;
    }) => <mockRN.ScrollView testID={testID}>{children}</mockRN.ScrollView>,
    Card: ({
      children,
      testID,
    }: {
      children?: React.ReactNode;
      testID?: string;
    }) => <mockRN.View testID={testID}>{children}</mockRN.View>,
    Text: ({
      children,
      testID,
    }: {
      children?: React.ReactNode;
      testID?: string;
    }) => <mockRN.Text testID={testID}>{children}</mockRN.Text>,
    Input: ({
      value,
      onChangeText,
      onBlur,
      placeholder,
      secureTextEntry,
      testID,
    }: {
      value?: string;
      onChangeText?: (text: string) => void;
      onBlur?: () => void;
      placeholder?: string;
      secureTextEntry?: boolean;
      testID?: string;
    }) => (
      <mockRN.TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        onBlur={onBlur}
        placeholder={placeholder}
        secureTextEntry={secureTextEntry}
      />
    ),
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

jest.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  router: {
    back: jest.fn(),
  },
}));

jest.mock("expo-symbols", () => ({
  SymbolView: () => null,
}));

jest.mock("@/services/auth_service", () => ({
  signInWithStaffCredentials: jest.fn(async () => ({
    status: "signed_in",
    session: { access_token: "tok" },
  })),
}));

describe("StaffLoginScreen (M5T3)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("validates Staff Email and Password fields before submitting", async () => {
    const screen = await render(<StaffLoginScreen />);

    await fireEvent.press(screen.getByTestId("staff-login-submit-button"));

    await waitFor(() => {
      expect(screen.getByText("Staff email is required")).toBeTruthy();
      expect(screen.getByText("Password is required")).toBeTruthy();
    });
    expect(signInWithStaffCredentials).not.toHaveBeenCalled();

    await fireEvent.changeText(
      screen.getByTestId("staff-email-input"),
      "not-an-email",
    );
    await fireEvent.press(screen.getByTestId("staff-login-submit-button"));

    await waitFor(() => {
      expect(
        screen.getByText("Enter a valid staff email (e.g. name@shop.com)"),
      ).toBeTruthy();
    });
    expect(signInWithStaffCredentials).not.toHaveBeenCalled();
  });

  it("submits valid Odoo-style Staff Email + Password and displays friendly error on failure", async () => {
    jest.mocked(signInWithStaffCredentials).mockResolvedValueOnce({
      status: "error",
      message:
        "Invalid staff email or password. Please check your credentials and try again.",
    });

    const screen = await render(<StaffLoginScreen />);

    await fireEvent.changeText(
      screen.getByTestId("staff-email-input"),
      "abel@merkatoshop.com",
    );
    await fireEvent.changeText(
      screen.getByTestId("staff-password-input"),
      "TempPass123!",
    );
    await fireEvent.press(screen.getByTestId("staff-login-submit-button"));

    await waitFor(() => {
      expect(signInWithStaffCredentials).toHaveBeenCalledWith({
        staffEmail: "abel@merkatoshop.com",
        password: "TempPass123!",
      });
      expect(screen.getByTestId("staff-login-error-card")).toBeTruthy();
      expect(
        screen.getByText(
          "Invalid staff email or password. Please check your credentials and try again.",
        ),
      ).toBeTruthy();
    });
  });
});
