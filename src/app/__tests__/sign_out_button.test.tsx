import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import SignOutButton from "../../components/social-auth-buttons/sign-out-button";
import {
  clearBusinessContextOnSignOut,
  prepareSignOut,
} from "../../services/business_context_bridge";

jest.mock("tamagui", () => {
  const mockRN = jest.requireActual<typeof import("react-native")>(
    "react-native",
  );
  const SheetComp = ({
    children,
    open,
  }: {
    children?: React.ReactNode;
    open?: boolean;
  }) => (open ? <mockRN.View testID="sign-out-confirm-sheet">{children}</mockRN.View> : null);
  function SheetOverlay() {
    return null;
  }
  function SheetHandle() {
    return null;
  }
  function SheetContainer({ children }: { children?: React.ReactNode }) {
    return <mockRN.View>{children}</mockRN.View>;
  }
  function SheetBackground() {
    return null;
  }
  SheetComp.Overlay = SheetOverlay;
  SheetComp.Handle = SheetHandle;
  SheetComp.Container = SheetContainer;
  SheetComp.Background = SheetBackground;

  return {
    Sheet: SheetComp,
    Separator: () => null,
    YStack: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.View>{children}</mockRN.View>
    ),
    XStack: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.View>{children}</mockRN.View>
    ),
    Text: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.Text>{children}</mockRN.Text>
    ),
    Paragraph: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.Text>{children}</mockRN.Text>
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
      <mockRN.Pressable onPress={onPress} disabled={disabled} testID={testID}>
        {typeof children === "string" ? (
          <mockRN.Text>{children}</mockRN.Text>
        ) : (
          children
        )}
      </mockRN.Pressable>
    ),
  };
});

jest.mock("@/services/business_context_bridge", () => ({
  prepareSignOut: jest.fn(),
  clearBusinessContextOnSignOut: jest.fn(),
}));

describe("SignOutButton offline unsynced guard", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("signs out immediately when there are no unsynced changes", async () => {
    jest.mocked(prepareSignOut).mockResolvedValueOnce({
      hasUnsyncedChanges: false,
      pendingCount: 0,
    });
    jest.mocked(clearBusinessContextOnSignOut).mockResolvedValueOnce({
      ok: true,
      errorMessage: null,
    });

    const view = await render(<SignOutButton />);
    await fireEvent.press(view.getByText("Sign out"));

    await waitFor(() => {
      expect(clearBusinessContextOnSignOut).toHaveBeenCalledTimes(1);
    });
    expect(view.queryByTestId("sign-out-confirm-sheet")).toBeNull();
  });

  it("opens the Tamagui confirmation sheet when offline unsynced changes exist and proceeds only if confirmed", async () => {
    jest.mocked(prepareSignOut).mockResolvedValueOnce({
      hasUnsyncedChanges: true,
      pendingCount: 2,
    });
    jest.mocked(clearBusinessContextOnSignOut).mockResolvedValueOnce({
      ok: true,
      errorMessage: null,
    });

    const view = await render(<SignOutButton />);
    await fireEvent.press(view.getByText("Sign out"));

    await waitFor(() => {
      expect(view.getByTestId("sign-out-confirm-sheet")).toBeTruthy();
    });
    expect(view.getByText(/2 unsynced offline changes/i)).toBeTruthy();
    expect(clearBusinessContextOnSignOut).not.toHaveBeenCalled();

    // Cancel closes the sheet without signing out
    await fireEvent.press(view.getByTestId("sign-out-cancel-button"));
    expect(view.queryByTestId("sign-out-confirm-sheet")).toBeNull();
    expect(clearBusinessContextOnSignOut).not.toHaveBeenCalled();

    // Re-open and confirm
    jest.mocked(prepareSignOut).mockResolvedValueOnce({
      hasUnsyncedChanges: true,
      pendingCount: 2,
    });
    await fireEvent.press(view.getByText("Sign out"));
    await waitFor(() => {
      expect(view.getByTestId("sign-out-confirm-sheet")).toBeTruthy();
    });
    await fireEvent.press(view.getByTestId("sign-out-confirm-button"));

    await waitFor(() => {
      expect(clearBusinessContextOnSignOut).toHaveBeenCalledTimes(1);
    });
  });
});
