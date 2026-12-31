import { useState } from "react";
import { KeyboardAvoidingView, Platform } from "react-native";
import { Button, Card, ScrollView, Text, YStack } from "tamagui";

import { PasswordRotationForm } from "@/components/login/password-rotation-form";
import { ScreenShell } from "@/components/ui/screen-shell";
import { clearBusinessContextOnSignOut } from "@/services/business_context_bridge";

export interface SetPasswordViewProps {
  readonly onCompleted?: () => void;
}

export function SetPasswordView({ onCompleted }: SetPasswordViewProps) {
  const [isSigningOut, setIsSigningOut] = useState(false);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await clearBusinessContextOnSignOut();
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <ScreenShell testID="set-password-safe-area" includeBottomInset>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          flex={1}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "center",
            paddingBottom: 24,
          }}
        >
          <YStack gap="5" maxW={440} w="100%" self="center">
            <YStack gap="1.5">
              <Text
                fontFamily="heading"
                color="color"
                fontSize="8"
                fontWeight="800"
              >
                Set Your Password
              </Text>
              <Text fontFamily="body" color="placeholder-color" fontSize="3">
                For your security, please set a new personal password before
                continuing to your workspace.
              </Text>
            </YStack>

            <Card
              bg="background-hover"
              borderColor="border-color"
              borderWidth={1}
              rounded="6"
              p="4"
            >
              <PasswordRotationForm
                testIdPrefix="set-password"
                submitLabel="Save Password"
                submittingLabel="Saving password..."
                inputBg="background"
                disabled={isSigningOut}
                onSuccess={onCompleted}
              />
            </Card>

            <Button
              testID="set-password-sign-out-button"
              bg="transparent"
              color="placeholder-color"
              fontFamily="body"
              disabled={isSigningOut}
              onPress={() => void handleSignOut()}
            >
              {isSigningOut ? "Signing out..." : "Sign out instead"}
            </Button>
          </YStack>
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenShell>
  );
}
