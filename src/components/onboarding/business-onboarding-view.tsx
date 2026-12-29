import {
  clearBusinessContextOnSignOut,
  setActiveBusinessContextFromAuth,
} from "@/services/business_context_bridge";
import {
  BUSINESS_TYPE_OPTIONS,
  type BusinessTypeOption,
  type OnboardOwnerBusinessInput,
  STAFF_SIZE_OPTIONS,
  type StaffSizeOption,
  onboardOwnerBusiness,
  onboardOwnerBusinessSchema,
} from "@/services/business_onboarding_service";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { type Control, Controller, useForm } from "react-hook-form";
import { SafeAreaView } from "react-native-safe-area-context";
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

interface OnboardingFieldProps {
  control: Control<OnboardOwnerBusinessInput>;
  name: "businessName" | "displayName" | "city";
  label: string;
  placeholder: string;
  testID: string;
  errorMessage?: string;
}

function OnboardingField({
  control,
  name,
  label,
  placeholder,
  testID,
  errorMessage,
}: OnboardingFieldProps) {
  return (
    <YStack gap="2">
      <Text fontSize="3" fontWeight="600" color="color">
        {label}
      </Text>
      <Controller
        control={control}
        name={name}
        render={({ field: { onChange, value } }) => (
          <Input
            testID={testID}
            value={value ?? ""}
            onChangeText={onChange}
            placeholder={placeholder}
            bg="background"
            borderColor="border-color"
            color="color"
          />
        )}
      />
      {errorMessage ? (
        <Text fontSize="2" color="red">
          {errorMessage}
        </Text>
      ) : null}
    </YStack>
  );
}

function toggleBusinessType(
  current: BusinessTypeOption[],
  value: BusinessTypeOption,
): BusinessTypeOption[] {
  return current.includes(value)
    ? current.filter((item) => item !== value)
    : [...current, value];
}

interface ChipSelectorProps<T extends string> {
  label: string;
  options: readonly { value: T; label: string }[];
  isSelected: (value: T) => boolean;
  onSelect: (value: T) => void;
  testIDPrefix: string;
  errorMessage?: string;
}

function ChipSelector<T extends string>({
  label,
  options,
  isSelected,
  onSelect,
  testIDPrefix,
  errorMessage,
}: ChipSelectorProps<T>) {
  return (
    <YStack gap="2">
      <Text fontSize="3" fontWeight="600" color="color">
        {label}
      </Text>
      <XStack flexWrap="wrap" gap="2">
        {options.map((option) => {
          const selected = isSelected(option.value);
          return (
            <Button
              key={option.value}
              testID={`${testIDPrefix}-${option.value}`}
              size="sm"
              bg={selected ? "color" : "background"}
              borderColor={selected ? "color" : "border-color"}
              borderWidth={1}
              color={selected ? "background" : "color"}
              onPress={() => onSelect(option.value)}
            >
              {option.label}
            </Button>
          );
        })}
      </XStack>
      {errorMessage ? (
        <Text fontSize="2" color="red">
          {errorMessage}
        </Text>
      ) : null}
    </YStack>
  );
}

export function BusinessOnboardingView() {
  const theme = useTheme();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<OnboardOwnerBusinessInput>({
    resolver: zodResolver(onboardOwnerBusinessSchema),
    mode: "onChange",
    defaultValues: {
      businessName: "",
      displayName: "",
      businessTypes: [],
      city: "",
      staffSize: undefined,
      currencyCode: "ETB",
      timezone: "Africa/Addis_Ababa",
    },
  });

  const onSubmit = async (values: OnboardOwnerBusinessInput) => {
    setSubmitError(null);
    const result = await onboardOwnerBusiness(values);
    if (result.status === "error") {
      setSubmitError(result.message);
      return;
    }
    await setActiveBusinessContextFromAuth(result.businessId, result.branchId);
  };

  const handleSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    setSubmitError(null);
    try {
      const outcome = await clearBusinessContextOnSignOut();
      if (!outcome.ok && outcome.errorMessage) {
        setSubmitError(outcome.errorMessage);
      }
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.background?.val }}
    >
      <ScrollView
        flex={1}
        bg="background"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          padding: 20,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <YStack gap="4" maxW={480} w="100%" self="center">
          <YStack gap="2">
            <Text fontSize="7" fontWeight="700" color="color">
              Create your business
            </Text>
            <Text fontSize="3" color="placeholder-color">
              Set up your business profile and main branch before syncing your
              finances.
            </Text>
          </YStack>

          <Card
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
            p="4"
            rounded="4"
            gap="4"
          >
            <OnboardingField
              control={control}
              name="businessName"
              label="Business name"
              placeholder="e.g. Abyssinia Coffee"
              testID="onboarding-business-name-input"
              errorMessage={errors.businessName?.message}
            />

            <Controller
              control={control}
              name="businessTypes"
              render={({ field: { onChange, value } }) => {
                const selected = value ?? [];
                return (
                  <ChipSelector
                    label="Business type (select one or more)"
                    options={BUSINESS_TYPE_OPTIONS}
                    isSelected={(item) => selected.includes(item)}
                    onSelect={(item) =>
                      onChange(toggleBusinessType(selected, item))
                    }
                    testIDPrefix="onboarding-business-type"
                    errorMessage={errors.businessTypes?.message}
                  />
                );
              }}
            />

            <OnboardingField
              control={control}
              name="city"
              label="City (optional)"
              placeholder="e.g. Addis Ababa"
              testID="onboarding-city-input"
              errorMessage={errors.city?.message}
            />

            <Controller
              control={control}
              name="staffSize"
              render={({ field: { onChange, value } }) => (
                <ChipSelector
                  label="Staff size (optional)"
                  options={STAFF_SIZE_OPTIONS}
                  isSelected={(item) => value === item}
                  onSelect={(item) => {
                    const nextValue: StaffSizeOption | undefined =
                      value === item ? undefined : item;
                    onChange(nextValue);
                  }}
                  testIDPrefix="onboarding-staff-size"
                  errorMessage={errors.staffSize?.message}
                />
              )}
            />

            <OnboardingField
              control={control}
              name="displayName"
              label="Owner display name (optional)"
              placeholder="e.g. Abebe Kebede"
              testID="onboarding-display-name-input"
              errorMessage={errors.displayName?.message}
            />

            {submitError ? (
              <Text fontSize="2" color="red">
                {submitError}
              </Text>
            ) : null}

            <Button
              testID="onboarding-submit-button"
              bg="color"
              color="background"
              disabled={isSubmitting || isSigningOut}
              opacity={isSubmitting ? 0.6 : 1}
              onPress={() => void handleSubmit(onSubmit)()}
            >
              {isSubmitting ? "Creating business..." : "Continue"}
            </Button>
          </Card>

          <Button
            testID="onboarding-signout-button"
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
            color="color"
            disabled={isSubmitting || isSigningOut}
            onPress={() => void handleSignOut()}
          >
            {isSigningOut ? "Signing out..." : "Sign out"}
          </Button>
        </YStack>
      </ScrollView>
    </SafeAreaView>
  );
}
