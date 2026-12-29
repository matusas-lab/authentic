import { SymbolView } from "expo-symbols";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Text, YStack, useTheme } from "tamagui";
import { AuthenticBrandLogo } from "./authentic-brand-logo";

export interface FinanceLockSurfaceProps {
  readonly statusText: string;
  readonly onUnlockPress?: () => void;
  readonly unlockPromptText?: string;
  readonly showProgressIndicator?: boolean;
  readonly testID?: string;
}

/**
 * Side-effect-free startup loading and biometric lock surface,
 * mirroring Totals' `FinanceLockSurface`.
 */
export function FinanceLockSurface({
  statusText,
  onUnlockPress,
  unlockPromptText,
  showProgressIndicator = false,
  testID = "finance-lock-surface",
}: FinanceLockSurfaceProps) {
  const theme = useTheme();

  return (
    <YStack flex={1} bg="background" testID={testID}>
      <Pressable
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: 32,
        }}
        disabled={!onUnlockPress}
        accessibilityRole={onUnlockPress ? "button" : undefined}
        accessibilityLabel={unlockPromptText ?? statusText}
        onPress={onUnlockPress}
      >
        <YStack items="center" gap={24}>
          <YStack
            w={96}
            h={96}
            // rounded={24}
            // bg="background-hover"
            // borderColor="border-color"
            borderWidth={1}
            items="center"
            justify="center"
          >
            <AuthenticBrandLogo />
          </YStack>

          <Text
            fontSize={14}
            fontWeight="600"
            color="placeholder-color"
            text="center"
            accessibilityLiveRegion="polite"
          >
            {statusText}
          </Text>

          {unlockPromptText ? (
            <YStack
              px={20}
              py={10}
              rounded={999}
              bg="background-hover"
              borderColor="border-color"
              borderWidth={1}
              mt={24}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <SymbolView
                  name={{
                    ios: "faceid",
                    android: "fingerprint",
                    web: "lock",
                  }}
                  size={18}
                  tintColor={theme.color?.val}
                />
                <Text fontSize={13} fontWeight="600" color="color">
                  {unlockPromptText}
                </Text>
              </View>
            </YStack>
          ) : showProgressIndicator ? (
            <YStack mt={24}>
              <ActivityIndicator size="small" color={theme.color?.val} />
            </YStack>
          ) : null}
        </YStack>
      </Pressable>
    </YStack>
  );
}
