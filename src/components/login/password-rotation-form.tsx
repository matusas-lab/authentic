import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Pressable } from "react-native";
import { Button, Card, Input, Text, XStack, YStack } from "tamagui";

import {
  type SetPasswordFormValues,
  setPasswordFormSchema,
} from "@/models/business_member";
import { updateStaffPassword } from "@/services/auth_service";

export interface PasswordRotationFormProps {
  readonly testIdPrefix: string;
  readonly submitLabel: string;
  readonly submittingLabel: string;
  readonly inputBg?: "background" | "background-hover";
  readonly disabled?: boolean;
  readonly showSuccessBanner?: boolean;
  readonly onSuccess?: () => void;
}

export function PasswordRotationForm({
  testIdPrefix,
  submitLabel,
  submittingLabel,
  inputBg = "background",
  disabled = false,
  showSuccessBanner = false,
  onSuccess,
}: PasswordRotationFormProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SetPasswordFormValues>({
    resolver: zodResolver(setPasswordFormSchema),
    defaultValues: {
      newPassword: "",
      confirmPassword: "",
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null);
    setSuccessMessage(null);
    const result = await updateStaffPassword({
      newPassword: values.newPassword,
      clearMustChangePassword: true,
    });
    if (!result.ok) {
      setSubmitError(
        result.errorMessage ?? "Unable to update your password right now.",
      );
      return;
    }
    if (showSuccessBanner) {
      setSuccessMessage("Password updated successfully.");
    }
    onSuccess?.();
  });

  return (
    <YStack gap="3">
      <YStack gap="1.5">
        <XStack items="center" justify="space-between">
          <Text fontFamily="body" color="color" fontSize="3" fontWeight="700">
            New Password
          </Text>
          <Pressable
            onPress={() => setShowPassword((prev) => !prev)}
            testID={`${testIdPrefix}-toggle`}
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
          name="newPassword"
          render={({ field: { onChange, onBlur, value } }) => (
            <Input
              testID={`${testIdPrefix}-new-input`}
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              placeholder="At least 6 characters"
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              bg={inputBg}
              borderColor={errors.newPassword ? "red" : "border-color"}
              color="color"
              fontFamily="body"
              size="md"
            />
          )}
        />
        {errors.newPassword?.message ? (
          <Text
            testID={`${testIdPrefix}-new-error`}
            fontFamily="body"
            color="red"
            fontSize="2"
          >
            {errors.newPassword.message}
          </Text>
        ) : null}
      </YStack>

      <YStack gap="1.5">
        <Text fontFamily="body" color="color" fontSize="3" fontWeight="700">
          Confirm Password
        </Text>
        <Controller
          control={control}
          name="confirmPassword"
          render={({ field: { onChange, onBlur, value } }) => (
            <Input
              testID={`${testIdPrefix}-confirm-input`}
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              placeholder="Re-enter your new password"
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              bg={inputBg}
              borderColor={errors.confirmPassword ? "red" : "border-color"}
              color="color"
              fontFamily="body"
              size="md"
            />
          )}
        />
        {errors.confirmPassword?.message ? (
          <Text
            testID={`${testIdPrefix}-confirm-error`}
            fontFamily="body"
            color="red"
            fontSize="2"
          >
            {errors.confirmPassword.message}
          </Text>
        ) : null}
      </YStack>

      {submitError ? (
        <Card
          testID={`${testIdPrefix}-error-card`}
          bg={inputBg}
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

      {successMessage ? (
        <Card
          testID={`${testIdPrefix}-success-card`}
          bg={inputBg}
          borderColor="green-500"
          borderWidth={1}
          rounded="4"
          p="3"
        >
          <Text fontFamily="body" color="green-500" fontSize="2">
            {successMessage}
          </Text>
        </Card>
      ) : null}

      <Button
        testID={`${testIdPrefix}-submit-button`}
        size="lg"
        bg="accent-background"
        color="accent-color"
        fontFamily="body"
        fontWeight="700"
        disabled={isSubmitting || disabled}
        onPress={() => void onSubmit()}
      >
        {isSubmitting ? submittingLabel : submitLabel}
      </Button>
    </YStack>
  );
}
