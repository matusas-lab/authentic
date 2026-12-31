import { zodResolver } from "@hookform/resolvers/zod";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { KeyboardAvoidingView, Platform, Pressable } from "react-native";
import {
  Button,
  Card,
  Input,
  ScrollView,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

import { ScreenShell } from "@/components/ui/screen-shell";
import {
  type StaffLoginFormValues,
  staffLoginFormSchema,
} from "@/models/business_member";
import { signInWithStaffCredentials } from "@/services/auth_service";

export interface StaffLoginViewProps {
  readonly onSuccess?: () => void;
}

export function StaffLoginView({ onSuccess }: StaffLoginViewProps) {
  const theme = useTheme();
  const [showPassword, setShowPassword] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<StaffLoginFormValues>({
    resolver: zodResolver(staffLoginFormSchema),
    defaultValues: {
      staffEmail: "",
      password: "",
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null);
    const result = await signInWithStaffCredentials({
      staffEmail: values.staffEmail,
      password: values.password,
    });
    if (result.status === "error") {
      setSubmitError(result.message);
      return;
    }
    onSuccess?.();
  });

  return (
    <ScreenShell testID="staff-login-safe-area" includeBottomInset>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          flex={1}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, justifyContent: "center", paddingBottom: 24 }}
        >
          <YStack gap="5" maxW={440} w="100%" self="center">
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Back to login"
              testID="staff-login-back-button"
            >
              <XStack items="center" gap="1.5">
                <SymbolView
                  name={{
                    ios: "chevron.left",
                    android: "arrow_back",
                    web: "arrow_back",
                  }}
                  size={16}
                  tintColor={theme["placeholder-color"]?.val}
                />
                <Text fontFamily="body" color="placeholder-color" fontSize="3">
                  Back to main login
                </Text>
              </XStack>
            </Pressable>

            <YStack gap="1.5">
              <Text
                fontFamily="heading"
                color="color"
                fontSize="8"
                fontWeight="800"
              >
                Staff Sign In
              </Text>
              <Text fontFamily="body" color="placeholder-color" fontSize="3">
                Sign in with the Staff Email and password provided by your
                business owner.
              </Text>
            </YStack>

            <Card
              bg="background-hover"
              borderColor="border-color"
              borderWidth={1}
              rounded="6"
              p="4"
              gap="4"
            >
              <YStack gap="1.5">
                <Text
                  fontFamily="body"
                  color="color"
                  fontSize="3"
                  fontWeight="700"
                >
                  Staff Email
                </Text>
                <Controller
                  control={control}
                  name="staffEmail"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <Input
                      testID="staff-email-input"
                      value={value}
                      onChangeText={onChange}
                      onBlur={onBlur}
                      placeholder="e.g. abel@merkatoshop.com"
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      textContentType="emailAddress"
                      bg="background"
                      borderColor={errors.staffEmail ? "red" : "border-color"}
                      color="color"
                      fontFamily="body"
                      size="md"
                    />
                  )}
                />
                {errors.staffEmail?.message ? (
                  <Text
                    testID="staff-email-error"
                    fontFamily="body"
                    color="red"
                    fontSize="2"
                  >
                    {errors.staffEmail.message}
                  </Text>
                ) : null}
              </YStack>

              <YStack gap="1.5">
                <XStack items="center" justify="space-between">
                  <Text
                    fontFamily="body"
                    color="color"
                    fontSize="3"
                    fontWeight="700"
                  >
                    Password
                  </Text>
                  <Pressable
                    onPress={() => setShowPassword((prev) => !prev)}
                    testID="staff-password-toggle"
                    accessibilityRole="button"
                  >
                    <Text
                      fontFamily="body"
                      color="accent-color"
                      fontSize="2"
                      fontWeight="600"
                    >
                      {showPassword ? "Hide" : "Show"}
                    </Text>
                  </Pressable>
                </XStack>
                <Controller
                  control={control}
                  name="password"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <Input
                      testID="staff-password-input"
                      value={value}
                      onChangeText={onChange}
                      onBlur={onBlur}
                      placeholder="Enter your password"
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      textContentType="password"
                      bg="background"
                      borderColor={errors.password ? "red" : "border-color"}
                      color="color"
                      fontFamily="body"
                      size="md"
                    />
                  )}
                />
                {errors.password?.message ? (
                  <Text
                    testID="staff-password-error"
                    fontFamily="body"
                    color="red"
                    fontSize="2"
                  >
                    {errors.password.message}
                  </Text>
                ) : null}
              </YStack>

              {submitError ? (
                <Card
                  testID="staff-login-error-card"
                  bg="background"
                  borderColor="red"
                  borderWidth={1}
                  rounded="4"
                  p="3"
                >
                  <Text fontFamily="body" color="red" fontSize="2">
                    {submitError}
                  </Text>
                </Card>
              ) : null}

              <Button
                testID="staff-login-submit-button"
                size="lg"
                bg="accent-background"
                color="accent-color"
                fontFamily="body"
                fontWeight="700"
                disabled={isSubmitting}
                onPress={() => void onSubmit()}
              >
                {isSubmitting ? "Signing in..." : "Sign In"}
              </Button>
            </Card>
          </YStack>
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenShell>
  );
}
