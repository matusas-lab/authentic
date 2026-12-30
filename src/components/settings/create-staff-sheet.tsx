import { zodResolver } from "@hookform/resolvers/zod";
import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Share } from "react-native";
import {
  Button,
  Card,
  Input,
  ScrollView,
  Sheet,
  Switch,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

import type { Branch } from "@/models/branch";
import {
  type CreatedStaffUserResult,
  type CreateStaffFormValues,
  STAFF_CREATABLE_ROLES,
  TRANSACTION_VISIBILITY_WINDOWS,
  createStaffFormSchema,
  formatStaffCredentialsSummary,
  formatStaffEmail,
  getStaffRoleLabel,
  getTransactionVisibilityWindowLabel,
  normalizeStaffDomainCode,
} from "@/models/business_member";
import {
  activeBranchId$,
  activeBusiness$,
  activeBusinessBranches$,
  getDefaultStaffBranchIds,
} from "@/providers/business_provider";
import { createStaffUser } from "@/services/staff_provisioning_service";
import { copyDiagnosticText, runUiAction } from "@/utils/ui_action_outcome";

export interface CreateStaffSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCreated?: (result: CreatedStaffUserResult) => void;
}

interface CreatedCredentialsState {
  readonly result: CreatedStaffUserResult;
  readonly temporaryPassword: string;
}

function buildDefaultValues(
  branches: readonly Branch[],
  activeBranchId: string | null,
): CreateStaffFormValues {
  return {
    displayName: "",
    username: "",
    temporaryPassword: "",
    role: "cashier",
    branchIds: getDefaultStaffBranchIds(branches, activeBranchId),
    transactionVisibilityWindow: "1_day",
    isSmsSource: false,
  };
}

function toggleBranchSelection(
  currentIds: readonly string[],
  branchId: string,
): string[] {
  return currentIds.includes(branchId)
    ? currentIds.filter((id) => id !== branchId)
    : [...currentIds, branchId];
}

export const CreateStaffSheet = observer(function CreateStaffSheet({
  open,
  onOpenChange,
  onCreated,
}: CreateStaffSheetProps) {
  const theme = useTheme();
  const activeBusiness = activeBusiness$.get();
  const branches = activeBusinessBranches$.get();
  const activeBranchId = activeBranchId$.get();

  const [showPassword, setShowPassword] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdCredentials, setCreatedCredentials] =
    useState<CreatedCredentialsState | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateStaffFormValues>({
    resolver: zodResolver(createStaffFormSchema),
    defaultValues: buildDefaultValues(branches, activeBranchId),
  });

  useEffect(() => {
    if (open) {
      resetSheetForm();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reset]);

  const watchedUsername = useWatch({ control, name: "username" });

  if (!open) {
    return null;
  }

  const businessCode =
    activeBusiness?.normalized_code ?? activeBusiness?.code ?? "";
  const domainPreview = normalizeStaffDomainCode(businessCode) || "business";
  const previewEmail = formatStaffEmail(watchedUsername ?? "", businessCode);

  function resetSheetForm() {
    setSubmitError(null);
    setActionFeedback(null);
    setCreatedCredentials(null);
    setShowPassword(false);
    reset(
      buildDefaultValues(
        activeBusinessBranches$.peek(),
        activeBranchId$.peek(),
      ),
    );
  }

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      setSubmitError(null);
      setActionFeedback(null);
      setCreatedCredentials(null);
    }
    onOpenChange(nextOpen);
  };

  const onSubmit = async (values: CreateStaffFormValues) => {
    setSubmitError(null);
    setActionFeedback(null);

    const businessId = activeBusiness?.id;
    if (!businessId) {
      setSubmitError("No active business selected.");
      return;
    }

    const outcome = await createStaffUser({
      businessId,
      displayName: values.displayName,
      username: values.username,
      temporaryPassword: values.temporaryPassword,
      role: values.role,
      branchIds: values.branchIds,
      transactionVisibilityWindow: values.transactionVisibilityWindow,
      isSmsSource: values.isSmsSource,
    });

    if (outcome.status === "error") {
      if (
        outcome.code === "STAFF_EMAIL_EXISTS" ||
        outcome.message.toLowerCase().includes("already exists")
      ) {
        setError("username", {
          type: "server",
          message: outcome.message,
        });
        return;
      }
      setSubmitError(outcome.message);
      return;
    }

    setCreatedCredentials({
      result: outcome.data,
      temporaryPassword: values.temporaryPassword,
    });
    onCreated?.(outcome.data);
  };

  const buildSummaryText = (creds: CreatedCredentialsState): string =>
    formatStaffCredentialsSummary({
      displayName: creds.result.displayName,
      staffEmail: creds.result.staffEmail,
      temporaryPassword: creds.temporaryPassword,
      role: creds.result.role,
      businessName: activeBusiness?.name,
    });

  const handleCopyCredentials = async () => {
    if (!createdCredentials) return;
    const outcome = await copyDiagnosticText(
      buildSummaryText(createdCredentials),
    );
    if (outcome.ok) {
      setActionFeedback("Credentials copied to clipboard.");
    } else {
      setActionFeedback(
        outcome.errorMessage ?? "Unable to copy credentials.",
      );
    }
  };

  const handleShareCredentials = async () => {
    if (!createdCredentials) return;
    const outcome = await runUiAction({
      fn: () =>
        Share.share({
          title: "Authentic Staff Credentials",
          message: buildSummaryText(createdCredentials),
        }),
      code: "STAFF_CREDENTIALS_SHARE_FAILED",
      fallbackMessage: "Unable to open the share sheet.",
    });
    if (!outcome.ok && outcome.errorMessage) {
      setActionFeedback(outcome.errorMessage);
    }
  };

  return (
    <Sheet
      modal
      open={open}
      onOpenChange={handleClose}
      snapPoints={[90]}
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
      >
        <ScrollView
          contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 32 }}
          keyboardShouldPersistTaps="handled"
        >
          {createdCredentials ? (
            <YStack gap="4" testID="create-staff-credentials-summary">
              <XStack items="center" gap="2.5">
                <SymbolView
                  name={{
                    ios: "checkmark.circle.fill",
                    android: "check_circle",
                    web: "check_circle",
                  }}
                  size={24}
                  tintColor={theme["green-500"]?.val}
                />
                <Text
                  fontFamily="heading"
                  color="color"
                  fontSize="8"
                  fontWeight="700"
                  testID="create-staff-success-title"
                >
                  Staff Account Created
                </Text>
              </XStack>

              <Text fontFamily="body" color="placeholder-color" fontSize="3">
                Share these credentials with{" "}
                {createdCredentials.result.displayName}. They will be prompted
                to change their password on first sign-in.
              </Text>

              <Card
                bg="background"
                borderColor="border-color"
                borderWidth={1}
                rounded="5"
                p="4"
                gap="3"
              >
                <YStack gap="1">
                  <Text
                    fontFamily="body"
                    color="placeholder-color"
                    fontSize="1"
                    fontWeight="700"
                  >
                    STAFF EMAIL
                  </Text>
                  <Text
                    fontFamily="body"
                    color="color"
                    fontSize="5"
                    fontWeight="700"
                    testID="create-staff-created-email"
                  >
                    {createdCredentials.result.staffEmail}
                  </Text>
                </YStack>

                <YStack gap="1">
                  <Text
                    fontFamily="body"
                    color="placeholder-color"
                    fontSize="1"
                    fontWeight="700"
                  >
                    TEMPORARY PASSWORD
                  </Text>
                  <Text
                    fontFamily="body"
                    color="color"
                    fontSize="5"
                    fontWeight="700"
                    testID="create-staff-created-password"
                  >
                    {createdCredentials.temporaryPassword}
                  </Text>
                </YStack>

                <XStack justify="space-between" items="center" pt="1">
                  <Text fontFamily="body" color="placeholder-color" fontSize="2">
                    Role: {getStaffRoleLabel(createdCredentials.result.role)}
                  </Text>
                  <Text fontFamily="body" color="placeholder-color" fontSize="2">
                    Visibility:{" "}
                    {getTransactionVisibilityWindowLabel(
                      createdCredentials.result.transactionVisibilityWindow,
                    )}
                  </Text>
                </XStack>
              </Card>

              {actionFeedback ? (
                <Text
                  fontFamily="body"
                  color="green-500"
                  fontSize="2"
                  testID="create-staff-action-feedback"
                >
                  {actionFeedback}
                </Text>
              ) : null}

              <XStack gap="2.5">
                <Button
                  flex={1}
                  bg="background"
                  borderColor="border-color"
                  borderWidth={1}
                  rounded="4"
                  color="color"
                  fontFamily="body"
                  fontWeight="600"
                  testID="create-staff-copy-button"
                  onPress={() => void handleCopyCredentials()}
                >
                  Copy Credentials
                </Button>
                <Button
                  flex={1}
                  bg="accent-background"
                  rounded="4"
                  color="accent-color"
                  fontFamily="body"
                  fontWeight="700"
                  testID="create-staff-share-button"
                  onPress={() => void handleShareCredentials()}
                >
                  Share
                </Button>
              </XStack>

              <XStack gap="2.5">
                <Button
                  flex={1}
                  bg="transparent"
                  borderColor="border-color"
                  borderWidth={1}
                  rounded="4"
                  color="placeholder-color"
                  fontFamily="body"
                  fontWeight="600"
                  testID="create-staff-another-button"
                  onPress={resetSheetForm}
                >
                  Create Another
                </Button>
                <Button
                  flex={1}
                  bg="color"
                  rounded="4"
                  color="background"
                  fontFamily="body"
                  fontWeight="700"
                  testID="create-staff-done-button"
                  onPress={() => handleClose(false)}
                >
                  Done
                </Button>
              </XStack>
            </YStack>
          ) : (
            <YStack gap="4">
              <YStack gap="1">
                <Text
                  fontFamily="heading"
                  color="color"
                  fontSize="8"
                  fontWeight="700"
                  testID="create-staff-sheet-title"
                >
                  Create Staff Account
                </Text>
                <Text fontFamily="body" color="placeholder-color" fontSize="3">
                  Provision a staff login for{" "}
                  {activeBusiness?.name?.trim() || "your business"}.
                </Text>
              </YStack>

              {/* Display Name */}
              <YStack gap="1.5">
                <Text fontFamily="body" color="color" fontSize="3" fontWeight="600">
                  Display Name
                </Text>
                <Controller
                  control={control}
                  name="displayName"
                  render={({ field: { onChange, value } }) => (
                    <Input
                      testID="create-staff-display-name-input"
                      value={value}
                      onChangeText={onChange}
                      placeholder="e.g. Abebe Kebede"
                      bg="background"
                      borderColor={
                        errors.displayName ? "red" : "border-color"
                      }
                      color="color"
                    />
                  )}
                />
                {errors.displayName?.message ? (
                  <Text
                    fontFamily="body"
                    color="red"
                    fontSize="2"
                    testID="create-staff-display-name-error"
                  >
                    {errors.displayName.message}
                  </Text>
                ) : null}
              </YStack>

              {/* Username & Live Staff Email Preview */}
              <YStack gap="1.5">
                <Text fontFamily="body" color="color" fontSize="3" fontWeight="600">
                  Username
                </Text>
                <Controller
                  control={control}
                  name="username"
                  render={({ field: { onChange, value } }) => (
                    <Input
                      testID="create-staff-username-input"
                      value={value}
                      onChangeText={onChange}
                      placeholder="e.g. abebe"
                      autoCapitalize="none"
                      autoCorrect={false}
                      bg="background"
                      borderColor={errors.username ? "red" : "border-color"}
                      color="color"
                    />
                  )}
                />
                <Text
                  fontFamily="body"
                  color="placeholder-color"
                  fontSize="2"
                  testID="create-staff-email-preview"
                >
                  Staff Email:{" "}
                  {previewEmail || `<username>@${domainPreview}.com`}
                </Text>
                {errors.username?.message ? (
                  <Text
                    fontFamily="body"
                    color="red"
                    fontSize="2"
                    testID="create-staff-username-error"
                  >
                    {errors.username.message}
                  </Text>
                ) : null}
              </YStack>

              {/* Temporary Password */}
              <YStack gap="1.5">
                <Text fontFamily="body" color="color" fontSize="3" fontWeight="600">
                  Temporary Password
                </Text>
                <XStack gap="2" items="center">
                  <Controller
                    control={control}
                    name="temporaryPassword"
                    render={({ field: { onChange, value } }) => (
                      <Input
                        flex={1}
                        testID="create-staff-password-input"
                        value={value}
                        onChangeText={onChange}
                        placeholder="At least 6 characters"
                        secureTextEntry={!showPassword}
                        autoCapitalize="none"
                        autoCorrect={false}
                        bg="background"
                        borderColor={
                          errors.temporaryPassword ? "red" : "border-color"
                        }
                        color="color"
                      />
                    )}
                  />
                  <Button
                    size="sm"
                    bg="background"
                    borderColor="border-color"
                    borderWidth={1}
                    color="placeholder-color"
                    testID="create-staff-password-toggle"
                    onPress={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </Button>
                </XStack>
                {errors.temporaryPassword?.message ? (
                  <Text
                    fontFamily="body"
                    color="red"
                    fontSize="2"
                    testID="create-staff-password-error"
                  >
                    {errors.temporaryPassword.message}
                  </Text>
                ) : null}
              </YStack>

              {/* Role Selector */}
              <YStack gap="1.5">
                <Text fontFamily="body" color="color" fontSize="3" fontWeight="600">
                  Role
                </Text>
                <Controller
                  control={control}
                  name="role"
                  render={({ field: { onChange, value } }) => (
                    <XStack flexWrap="wrap" gap="2">
                      {STAFF_CREATABLE_ROLES.map((roleOption) => {
                        const selected = value === roleOption;
                        return (
                          <Button
                            key={roleOption}
                            size="sm"
                            testID={`create-staff-role-${roleOption}`}
                            bg={selected ? "color" : "background"}
                            borderColor={selected ? "color" : "border-color"}
                            borderWidth={1}
                            color={selected ? "background" : "color"}
                            onPress={() => onChange(roleOption)}
                          >
                            {getStaffRoleLabel(roleOption)}
                          </Button>
                        );
                      })}
                    </XStack>
                  )}
                />
              </YStack>

              {/* Branch Assignment */}
              <YStack gap="1.5">
                <Text fontFamily="body" color="color" fontSize="3" fontWeight="600">
                  Branch Access
                </Text>
                {branches.length === 0 ? (
                  <Text
                    fontFamily="body"
                    color="red"
                    fontSize="2"
                    testID="create-staff-no-branches"
                  >
                    No active branches available for this business.
                  </Text>
                ) : (
                  <Controller
                    control={control}
                    name="branchIds"
                    render={({ field: { onChange, value } }) => (
                      <XStack flexWrap="wrap" gap="2">
                        {branches.map((branch) => {
                          const selected = value.includes(branch.id);
                          const label = branch.is_main
                            ? `${branch.name} (Main)`
                            : branch.name;
                          return (
                            <Button
                              key={branch.id}
                              size="sm"
                              testID={`create-staff-branch-${branch.id}`}
                              bg={selected ? "color" : "background"}
                              borderColor={selected ? "color" : "border-color"}
                              borderWidth={1}
                              color={selected ? "background" : "color"}
                              onPress={() =>
                                onChange(toggleBranchSelection(value, branch.id))
                              }
                            >
                              {label}
                            </Button>
                          );
                        })}
                      </XStack>
                    )}
                  />
                )}
                {errors.branchIds?.message ? (
                  <Text
                    fontFamily="body"
                    color="red"
                    fontSize="2"
                    testID="create-staff-branches-error"
                  >
                    {errors.branchIds.message}
                  </Text>
                ) : null}
              </YStack>

              {/* Transaction Visibility Window */}
              <YStack gap="1.5">
                <Text fontFamily="body" color="color" fontSize="3" fontWeight="600">
                  Transaction Visibility Window
                </Text>
                <Controller
                  control={control}
                  name="transactionVisibilityWindow"
                  render={({ field: { onChange, value } }) => (
                    <XStack flexWrap="wrap" gap="2">
                      {TRANSACTION_VISIBILITY_WINDOWS.map((windowOption) => {
                        const selected = value === windowOption;
                        return (
                          <Button
                            key={windowOption}
                            size="sm"
                            testID={`create-staff-visibility-${windowOption}`}
                            bg={selected ? "color" : "background"}
                            borderColor={selected ? "color" : "border-color"}
                            borderWidth={1}
                            color={selected ? "background" : "color"}
                            onPress={() => onChange(windowOption)}
                          >
                            {getTransactionVisibilityWindowLabel(windowOption)}
                          </Button>
                        );
                      })}
                    </XStack>
                  )}
                />
              </YStack>

              {/* SMS Source Toggle */}
              <Card
                bg="background"
                borderColor="border-color"
                borderWidth={1}
                rounded="5"
                p="3.5"
              >
                <Controller
                  control={control}
                  name="isSmsSource"
                  render={({ field: { onChange, value } }) => (
                    <XStack items="center" justify="space-between" gap="3">
                      <YStack flex={1} gap="0.5">
                        <Text
                          fontFamily="body"
                          color="color"
                          fontSize="4"
                          fontWeight="700"
                        >
                          SMS Source Device
                        </Text>
                        <Text
                          fontFamily="body"
                          color="placeholder-color"
                          fontSize="2"
                        >
                          Allow this staff member&apos;s phone to ingest bank SMS
                          for the branch
                        </Text>
                      </YStack>
                      <Switch
                        size="3"
                        checked={value}
                        onCheckedChange={onChange}
                        testID="create-staff-sms-source-switch"
                      >
                        <Switch.Thumb animation="quick" />
                      </Switch>
                    </XStack>
                  )}
                />
              </Card>

              {submitError ? (
                <Text
                  fontFamily="body"
                  color="red"
                  fontSize="2"
                  testID="create-staff-submit-error"
                >
                  {submitError}
                </Text>
              ) : null}

              <XStack gap="2.5" pt="1">
                <Button
                  flex={1}
                  bg="transparent"
                  borderColor="border-color"
                  borderWidth={1}
                  rounded="4"
                  color="placeholder-color"
                  fontFamily="body"
                  fontSize="4"
                  fontWeight="600"
                  testID="create-staff-cancel-button"
                  onPress={() => handleClose(false)}
                >
                  Cancel
                </Button>
                <Button
                  flex={1}
                  bg="accent-background"
                  rounded="4"
                  color="accent-color"
                  fontFamily="body"
                  fontSize="4"
                  fontWeight="700"
                  disabled={isSubmitting}
                  testID="create-staff-submit-button"
                  onPress={() => void handleSubmit(onSubmit)()}
                >
                  {isSubmitting ? "Creating..." : "Create Staff"}
                </Button>
              </XStack>
            </YStack>
          )}
        </ScrollView>
      </Sheet.Container>
    </Sheet>
  );
});
