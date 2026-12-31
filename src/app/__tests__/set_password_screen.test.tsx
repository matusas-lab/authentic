import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { updateStaffPassword } from "@/services/auth_service";
import { clearBusinessContextOnSignOut } from "@/services/business_context_bridge";
import SetPasswordScreen from "../set-password";

jest.mock("tamagui", () => {
  const mockRN = jest.requireActual<typeof import("react-native")>(
    "react-native",
  );
  return {
    useTheme: () => ({
      background: { val: "#000000" },
      color: { val: "#ffffff" },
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
}));

jest.mock("@/services/auth_service", () => ({
  updateStaffPassword: jest.fn(async () => ({
    ok: true,
    errorMessage: null,
  })),
}));

jest.mock("@/services/business_context_bridge", () => ({
  clearBusinessContextOnSignOut: jest.fn(async () => ({
    ok: true,
    errorMessage: null,
  })),
}));

describe("SetPasswordScreen (M5T3)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("validates minimum length and password confirmation match", async () => {
    const screen = await render(<SetPasswordScreen />);

    await fireEvent.changeText(
      screen.getByTestId("set-password-new-input"),
      "123",
    );
    await fireEvent.changeText(
      screen.getByTestId("set-password-confirm-input"),
      "456",
    );
    await fireEvent.press(screen.getByTestId("set-password-submit-button"));

    await waitFor(() => {
      expect(
        screen.getByText("Password must be at least 6 characters"),
      ).toBeTruthy();
      expect(screen.getByText("Passwords do not match")).toBeTruthy();
    });
    expect(updateStaffPassword).not.toHaveBeenCalled();
  });

  it("calls updateStaffPassword with clearMustChangePassword=true on valid submit", async () => {
    const screen = await render(<SetPasswordScreen />);

    await fireEvent.changeText(
      screen.getByTestId("set-password-new-input"),
      "NewStrongPass1!",
    );
    await fireEvent.changeText(
      screen.getByTestId("set-password-confirm-input"),
      "NewStrongPass1!",
    );
    await fireEvent.press(screen.getByTestId("set-password-submit-button"));

    await waitFor(() => {
      expect(updateStaffPassword).toHaveBeenCalledWith({
        newPassword: "NewStrongPass1!",
        clearMustChangePassword: true,
      });
    });
  });

  it("allows signing out instead of rotating password", async () => {
    const screen = await render(<SetPasswordScreen />);

    await fireEvent.press(screen.getByTestId("set-password-sign-out-button"));
    await waitFor(() => {
      expect(clearBusinessContextOnSignOut).toHaveBeenCalledTimes(1);
    });
  });
});
