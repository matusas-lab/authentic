import { useState } from "react";
import { Sheet, Text, YStack } from "tamagui";

import { PasswordRotationForm } from "@/components/login/password-rotation-form";

export interface ChangePasswordSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onPasswordChanged?: () => void;
}

export function ChangePasswordSheet({
  open,
  onOpenChange,
  onPasswordChanged,
}: ChangePasswordSheetProps) {
  const [formKey, setFormKey] = useState(0);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setFormKey((prev) => prev + 1);
    }
    onOpenChange(nextOpen);
  };

  return (
    <Sheet
      modal
      open={open}
      onOpenChange={handleOpenChange}
      snapPointsMode="fit"
      dismissOnSnapToBottom
    >
      <Sheet.Overlay bg="background" opacity={0.75} />
      <Sheet.Handle bg="border-color" />
      <Sheet.Container
        bg="background"
        borderColor="border-color"
        borderTopWidth={1}
        p="4"
        gap="4"
      >
        <YStack gap="1">
          <Text fontFamily="heading" color="color" fontSize="6" fontWeight="800">
            Change Password
          </Text>
          <Text fontFamily="body" color="placeholder-color" fontSize="2">
            Update the password you use to sign in to Authentic.
          </Text>
        </YStack>

        <PasswordRotationForm
          key={formKey}
          testIdPrefix="change-password"
          submitLabel="Update Password"
          submittingLabel="Updating..."
          inputBg="background-hover"
          showSuccessBanner
          onSuccess={onPasswordChanged}
        />
      </Sheet.Container>
    </Sheet>
  );
}
