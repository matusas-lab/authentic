import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { createBranch } from "@/models/branch";
import { createBusiness } from "@/models/business";
import { businessProvider$ } from "@/providers/business_provider";
import {
  businessContextBridgeState$,
  clearBusinessContextOnSignOut,
} from "@/services/business_context_bridge";
import { onboardOwnerBusiness } from "@/services/business_onboarding_service";
import OnboardingScreen from "../onboarding";

jest.mock("tamagui", () => {
  const mockRN = jest.requireActual<typeof import("react-native")>(
    "react-native",
  );
  return {
    useTheme: () => ({
      background: { val: "#111315" },
      color: { val: "#F1F3F5" },
      textSecondary: { val: "#9CA3AF" },
    }),
    YStack: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.View>{children}</mockRN.View>
    ),
    XStack: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.View>{children}</mockRN.View>
    ),
    Card: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.View>{children}</mockRN.View>
    ),
    ScrollView: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.ScrollView>{children}</mockRN.ScrollView>
    ),
    Text: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.Text>{children}</mockRN.Text>
    ),
    Input: ({
      value,
      onChangeText,
      placeholder,
      testID,
    }: {
      value?: string;
      onChangeText?: (text: string) => void;
      placeholder?: string;
      testID?: string;
    }) => (
      <mockRN.TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        testID={testID}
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

jest.mock("expo-router", () => ({
  Stack: { Screen: () => null },
}));

jest.mock("@/services/business_onboarding_service", () => {
  const actual = jest.requireActual(
    "@/services/business_onboarding_service",
  );
  return {
    ...actual,
    onboardOwnerBusiness: jest.fn(),
  };
});

jest.mock("@/services/business_context_bridge", () => {
  const actual = jest.requireActual("@/services/business_context_bridge");
  return {
    ...actual,
    clearBusinessContextOnSignOut: jest.fn(async () => ({
      ok: true,
      errorMessage: null,
    })),
    setActiveBusinessContextFromAuth: jest.fn(
      async (businessId: string, branchId: string | null) => {
        actual.businessContextBridgeState$.set({
          status: "restored",
          needsOnboarding: false,
          lastError: null,
        });
        return { businessId, branchId };
      },
    ),
  };
});

describe("OnboardingScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    businessProvider$.set({
      businesses: {},
      branches: {},
      activeBusinessId: null,
      activeBranchId: null,
    });
    businessContextBridgeState$.set({
      status: "needs_onboarding",
      needsOnboarding: true,
      lastError: null,
    });
  });

  it("validates required business name and submits onboarding to clear needsOnboarding", async () => {
    const biz = createBusiness({
      id: "11111111-1111-4111-8111-111111111111",
      name: "Abyssinia Coffee",
      created_by: "user-1",
    });
    const branch = createBranch({
      id: "22222222-2222-4222-8222-222222222222",
      business_id: biz.id,
      name: "Main Branch",
      is_main: true,
      is_active: true,
    });

    jest.mocked(onboardOwnerBusiness).mockResolvedValueOnce({
      status: "ok",
      userId: "user-1",
      businessId: biz.id,
      branchId: branch.id,
      alreadyExisted: false,
    });

    const screen = await render(<OnboardingScreen />);

    // Business code is auto-generated, not a fillable form field
    expect(screen.queryByTestId("onboarding-business-code-input")).toBeNull();

    // Submitting empty form shows validation error without calling service
    await fireEvent.press(screen.getByTestId("onboarding-submit-button"));
    await waitFor(() => {
      expect(screen.getByText("Business name is required")).toBeTruthy();
      expect(screen.getByText("Select at least one business type")).toBeTruthy();
    });
    expect(onboardOwnerBusiness).not.toHaveBeenCalled();

    // Fill business name without business type -> still blocked
    await fireEvent.changeText(
      screen.getByTestId("onboarding-business-name-input"),
      "Abyssinia Coffee",
    );
    await fireEvent.press(screen.getByTestId("onboarding-submit-button"));
    await waitFor(() => {
      expect(screen.getByText("Select at least one business type")).toBeTruthy();
    });
    expect(onboardOwnerBusiness).not.toHaveBeenCalled();

    // Select multiple business types + optional city & staff size and submit
    await fireEvent.press(
      screen.getByTestId("onboarding-business-type-wholesale"),
    );
    await fireEvent.press(
      screen.getByTestId("onboarding-business-type-retail_shop"),
    );
    await fireEvent.changeText(
      screen.getByTestId("onboarding-city-input"),
      "Addis Ababa",
    );
    await fireEvent.press(screen.getByTestId("onboarding-staff-size-2-5"));
    await fireEvent.press(screen.getByTestId("onboarding-submit-button"));

    await waitFor(() => {
      expect(onboardOwnerBusiness).toHaveBeenCalledWith(
        expect.objectContaining({
          businessName: "Abyssinia Coffee",
          businessTypes: ["wholesale", "retail_shop"],
          city: "Addis Ababa",
          staffSize: "2-5",
        }),
      );
      expect(businessContextBridgeState$.needsOnboarding.peek()).toBe(false);
    });
  });

  it("displays service errors and allows signing out", async () => {
    jest.mocked(onboardOwnerBusiness).mockResolvedValueOnce({
      status: "error",
      message: "Business creation failed",
    });

    const screen = await render(<OnboardingScreen />);

    await waitFor(() => {
      expect(
        screen.getByTestId("onboarding-business-name-input"),
      ).toBeTruthy();
    });

    await fireEvent.changeText(
      screen.getByTestId("onboarding-business-name-input"),
      "Abyssinia Coffee",
    );
    await fireEvent.press(
      screen.getByTestId("onboarding-business-type-retail_shop"),
    );
    await fireEvent.press(screen.getByTestId("onboarding-submit-button"));

    await waitFor(() => {
      expect(screen.getByText("Business creation failed")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("onboarding-signout-button"));
    await waitFor(() => {
      expect(clearBusinessContextOnSignOut).toHaveBeenCalledTimes(1);
    });
  });
});
