import {
  clearBusinessContextOnSignOut,
  prepareSignOut,
} from "@/services/business_context_bridge";
import { recordDiagnostic } from "@/utils/device_diagnostics";
import { useState } from "react";
import {
  Button,
  Paragraph,
  Separator,
  Sheet,
  Text,
  XStack,
  YStack,
} from "tamagui";

export default function SignOutButton() {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [confirmPendingCount, setConfirmPendingCount] = useState<number | null>(
    null,
  );

  async function performSignOut() {
    setConfirmPendingCount(null);
    const { ok, errorMessage: err } = await clearBusinessContextOnSignOut();
    setIsSigningOut(false);

    if (!ok && err) {
      setErrorMessage(err);
      recordDiagnostic({
        category: "security",
        severity: "error",
        code: "SIGN_OUT_FAILED",
        message: err,
      });
    }
  }

  function handleDismissConfirm() {
    setConfirmPendingCount(null);
    setIsSigningOut(false);
  }

  async function onSignOutButtonPress() {
    if (isSigningOut) return;
    setErrorMessage(null);
    setIsSigningOut(true);

    let prep: { hasUnsyncedChanges: boolean; pendingCount: number };
    try {
      prep = await prepareSignOut();
    } catch (err) {
      recordDiagnostic({
        category: "security",
        severity: "warn",
        code: "SIGN_OUT_PREPARE_FAILED",
        error: err,
      });
      await performSignOut();
      return;
    }

    if (!prep.hasUnsyncedChanges) {
      await performSignOut();
      return;
    }

    setConfirmPendingCount(prep.pendingCount);
  }

  const pendingCount = confirmPendingCount ?? 0;

  return (
    <YStack gap={6}>
      <Button
        onPress={onSignOutButtonPress}
        disabled={isSigningOut}
        bg="background-hover"
        borderColor="border-color"
        borderWidth={1}
        color="color"
        rounded={0}
      >
        Sign out
      </Button>
      {errorMessage ? (
        <Text fontSize={13} color="red">
          {errorMessage}
        </Text>
      ) : null}

      <Sheet
        modal
        open={confirmPendingCount !== null}
        onOpenChange={(open: boolean) => {
          if (!open) handleDismissConfirm();
        }}
        snapPointsMode="fit"
        dismissOnSnapToBottom
      >
        <Sheet.Overlay bg="background" />
        <Sheet.Handle bg="border-color" />
        <Sheet.Container
          bg="background-hover"
          borderTopLeftRadius={20}
          borderTopRightRadius={20}
          borderColor="border-color"
          borderWidth={1}
          p={20}
        >
          <Sheet.Background bg="background-hover" />
          <YStack gap={12}>
            <YStack gap={4}>
              <Text color="color" fontSize={18} fontWeight="700">
                Unsynced offline changes
              </Text>
              <Paragraph color="placeholder-color" fontSize={13}>
                {`You have ${pendingCount} unsynced offline change${pendingCount === 1 ? "" : "s"}. Signing out now will discard them from this device.`}
              </Paragraph>
            </YStack>

            <Separator borderColor="border-color" />

            <XStack gap={10}>
              <Button
                testID="sign-out-cancel-button"
                flex={1}
                bg="background"
                borderColor="border-color"
                borderWidth={1}
                onPress={handleDismissConfirm}
              >
                <Text color="color" fontWeight="600">
                  Cancel
                </Text>
              </Button>
              <Button
                testID="sign-out-confirm-button"
                flex={1}
                bg="red"
                onPress={() => {
                  void performSignOut();
                }}
              >
                <Text color="white" fontWeight="700">
                  Sign out anyway
                </Text>
              </Button>
            </XStack>
          </YStack>
        </Sheet.Container>
      </Sheet>
    </YStack>
  );
}
