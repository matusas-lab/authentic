import {
  type AddAccountFormValues,
  addAccountFormSchema,
} from "@/models/account_form";
import type { Bank } from "@/models/bank";
import { registerAccount } from "@/services/account_registration_service";
import { getBanks } from "@/services/bank_config_service";
import { getSupportedBankIds } from "@/services/bank_detection_service";
import type { SmsIngestionPorts } from "@/services/sms_service";
import { zodResolver } from "@hookform/resolvers/zod";
import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Pressable } from "react-native";
import {
  Button,
  Card,
  Input,
  ScrollView,
  Sheet,
  Switch,
  Text,
  XStack,
  YStack, useTheme } from "tamagui";
import { BankLogoAvatar } from "./bank-logo-avatar";

export interface AddAccountSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly initialBankId?: number | null;
  readonly initialBank?: Bank | null;
  readonly accountHolderNameSuggestion?: string | null;
  readonly onAccountAdded?: () => void;
  readonly ports?: SmsIngestionPorts;
}

function sortBanksAlphabetically(banks: readonly Bank[]): Bank[] {
  return [...banks].sort((a, b) => {
    const labelA = (a.short_name || a.name).trim().toLowerCase();
    const labelB = (b.short_name || b.name).trim().toLowerCase();
    const cmp = labelA.localeCompare(labelB);
    return cmp !== 0 ? cmp : a.id - b.id;
  });
}

export function AddAccountSheet({
  open,
  onOpenChange,
  initialBankId,
  initialBank,
  accountHolderNameSuggestion,
  onAccountAdded,
  ports,
}: AddAccountSheetProps) {
  const theme = useTheme();
  const [banks, setBanks] = useState<Bank[]>([]);
  const [supportedBankIds, setSupportedBankIds] = useState<Set<number>>(
    () => new Set(),
  );
  const [bankPickerOpen, setBankPickerOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const defaultBankId = initialBankId ?? initialBank?.id ?? 1;

  const {
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isValid, isSubmitting },
  } = useForm<AddAccountFormValues>({
    resolver: zodResolver(addAccountFormSchema),
    mode: "onChange",
    defaultValues: {
      bankId: defaultBankId,
      accountNumber: "",
      accountHolderName: "",
      syncPreviousSms: true,
    },
  });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const initialTargetBankId = initialBankId ?? initialBank?.id ?? 1;
    reset({
      bankId: initialTargetBankId,
      accountNumber: "",
      accountHolderName: "",
      syncPreviousSms: true,
    });

    void Promise.all([
      (ports?.config?.getBanks ?? getBanks)({ allowRemoteFetch: false }),
      getSupportedBankIds(
        ports?.config?.getPatterns
          ? { getPatterns: ports.config.getPatterns }
          : undefined,
      ),
    ]).then(([loadedBanks, supportedIds]) => {
      if (cancelled) return;
      const merged = [...loadedBanks];
      if (initialBank && !merged.some((b) => b.id === initialBank.id)) {
        merged.unshift(initialBank);
      }
      const sorted = sortBanksAlphabetically(merged);
      setBanks(sorted);
      setSupportedBankIds(supportedIds);

      const preferredId = initialBankId ?? initialBank?.id;
      const resolvedBankId =
        preferredId != null && supportedIds.has(preferredId)
          ? preferredId
          : (sorted.find((b) => supportedIds.has(b.id))?.id ??
            preferredId ??
            1);

      if (resolvedBankId !== initialTargetBankId) {
        setValue("bankId", resolvedBankId, { shouldValidate: true });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    initialBankId,
    initialBank,
    accountHolderNameSuggestion,
    ports,
    reset,
    setValue,
  ]);

  const selectedBankId = useWatch({ control, name: "bankId" });
  const selectedBank = useMemo(() => {
    return (
      banks.find((b) => b.id === selectedBankId) ??
      (initialBank?.id === selectedBankId ? initialBank : null) ??
      null
    );
  }, [banks, selectedBankId, initialBank]);

  const supportedBanks = useMemo(
    () => banks.filter((b) => supportedBankIds.has(b.id)),
    [banks, supportedBankIds],
  );

  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null);
    const result = await registerAccount({
      bankId: values.bankId,
      accountNumber: values.accountNumber,
      accountHolderName: values.accountHolderName,
      syncPreviousSms: values.syncPreviousSms,
      ports,
    });

    if (result.status === "duplicate") {
      setSubmitError("This account already exists.");
      return;
    }

    void result.syncPromise?.catch(() => undefined);
    onOpenChange(false);
    onAccountAdded?.();
  });

  const handleSheetOpenChange = (nextOpen: boolean) => {
    setSubmitError(null);
    setBankPickerOpen(false);
    onOpenChange(nextOpen);
  };

  if (!open) {
    return null;
  }

  return (
    <Sheet
      modal
      open={open}
      onOpenChange={handleSheetOpenChange}
      snapPoints={[88]}
      dismissOnSnapToBottom
    >
      <Sheet.Overlay bg="sheetOverlay" />
      <Sheet.Handle
        bg="textMuted"
        w={40}
        h={4}
        rounded={999}
        opacity={0.8}
        self="center"
        mt={8}
        mb={4}
      />
      <Sheet.Container p={20} gap={16} w="100%" h="max-content">
        <Sheet.Background
          bg="sheetSurface"
          borderTopLeftRadius={20}
          borderTopRightRadius={20}
        />

        <XStack justify="space-between" items="center">
          <Text
            color="color"
            fontSize={20}
            fontWeight="700"
          >
            Add Account
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close Add Account"
            onPress={() => handleSheetOpenChange(false)}
          >
            <YStack
              w={32}
              h={32}
              rounded={999}
              bg="surface"
              items="center"
              justify="center"
            >
              <SymbolView
                name={{ ios: "xmark", android: "close", web: "close" }}
                size={16}
                tintColor={theme.textSecondary.val}
              />
            </YStack>
          </Pressable>
        </XStack>

        <ScrollView showsVerticalScrollIndicator={false}>
          <YStack gap={16} pb={16}>
            <YStack gap={8}>
              <Text
                color="textSecondary"
                fontSize={13}
                fontWeight="600"
              >
                Bank
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Select Bank"
                onPress={() => setBankPickerOpen((prev) => !prev)}
              >
                <Card
                  bg="surface"
                  borderColor="borderColor"
                  borderWidth={1}
                  p={12}
                  rounded={12}
                >
                  <XStack items="center" gap={12}>
                    <BankLogoAvatar
                      bankId={selectedBank?.id ?? selectedBankId}
                      label={selectedBank?.short_name ?? "BK"}
                      size={40}
                    />
                    <YStack flex={1} gap={2}>
                      <Text
                        color="color"
                        fontSize={15}
                        fontWeight="700"
                      >
                        {selectedBank?.name ?? "Select Bank"}
                      </Text>
                      <Text color="textSecondary" fontSize={12}>
                        {selectedBank
                          ? `${selectedBank.short_name} • Tap to change`
                          : "Tap to select"}
                      </Text>
                    </YStack>
                    <SymbolView
                      name={{
                        ios: bankPickerOpen ? "chevron.up" : "chevron.down",
                        android: bankPickerOpen
                          ? "keyboard_arrow_up"
                          : "keyboard_arrow_down",
                        web: bankPickerOpen
                          ? "keyboard_arrow_up"
                          : "keyboard_arrow_down",
                      }}
                      size={18}
                      tintColor={theme.textSecondary.val}
                    />
                  </XStack>
                </Card>
              </Pressable>

              {bankPickerOpen ? (
                <>
                  <Text
                    color="textSecondary"
                    fontSize={13}
                    fontWeight="600"
                  >
                    Supported Banks
                  </Text>
                  <Card
                    bg="surface"
                    borderColor="borderColor"
                    borderWidth={1}
                    p={8}
                    rounded={12}
                  >
                    <ScrollView
                      horizontal
                      nestedScrollEnabled
                      showsHorizontalScrollIndicator={false}
                    >
                      <XStack gap={4}>
                        {supportedBanks.map((bank) => {
                          const isSelected = bank.id === selectedBankId;
                          return (
                            <Pressable
                              key={bank.id}
                              onPress={() => {
                                setValue("bankId", bank.id, {
                                  shouldValidate: true,
                                });
                                setBankPickerOpen(false);
                              }}
                            >
                              <XStack
                                items="center"
                                gap={10}
                                p={8}
                                rounded={8}
                                bg={
                                  isSelected
                                    ? "borderColor"
                                    : "transparent"
                                }
                              >
                                <BankLogoAvatar
                                  bankId={bank.id}
                                  label={bank.short_name}
                                  size={28}
                                />
                                <Text
                                  color="color"
                                  fontSize={14}
                                  fontWeight={isSelected ? "700" : "500"}
                                >
                                  {bank.name}
                                </Text>
                              </XStack>
                            </Pressable>
                          );
                        })}
                      </XStack>
                    </ScrollView>
                  </Card>
                </>
              ) : null}
            </YStack>

            <YStack gap={6}>
              <Text
                color="textSecondary"
                fontSize={12}
                fontWeight="600"
              >
                Account Number
              </Text>
              <Controller
                control={control}
                name="accountNumber"
                render={({ field: { onChange, onBlur, value } }) => (
                  <Input
                    accessibilityLabel="Account Number"
                    value={value}
                    onChangeText={onChange}
                    onBlur={onBlur}
                    placeholder="Enter account number"
                    placeholderTextColor="textSecondary"
                    bg="surface"
                    borderColor={
                      errors.accountNumber
                        ? "expense"
                        : "borderColor"
                    }
                    borderWidth={1}
                    color="color"
                    rounded={12}
                    px={14}
                    py={12}
                  />
                )}
              />
              {errors.accountNumber?.message ? (
                <Text color="expense" fontSize={12}>
                  {errors.accountNumber.message}
                </Text>
              ) : null}
            </YStack>

            <YStack gap={6}>
              <Text
                color="textSecondary"
                fontSize={12}
                fontWeight="600"
              >
                Account Holder Name
              </Text>
              <Controller
                control={control}
                name="accountHolderName"
                render={({ field: { onChange, onBlur, value } }) => (
                  <Input
                    accessibilityLabel="Account Holder Name"
                    value={value}
                    onChangeText={onChange}
                    onBlur={onBlur}
                    placeholder={
                      accountHolderNameSuggestion?.trim() ||
                      "Enter account holder name"
                    }
                    placeholderTextColor="textSecondary"
                    bg="surface"
                    borderColor={
                      errors.accountHolderName
                        ? "expense"
                        : "borderColor"
                    }
                    borderWidth={1}
                    color="color"
                    rounded={12}
                    px={14}
                    py={12}
                  />
                )}
              />
              {errors.accountHolderName?.message ? (
                <Text color="expense" fontSize={12}>
                  {errors.accountHolderName.message}
                </Text>
              ) : null}
            </YStack>

            <Card
              bg="surface"
              borderColor="borderColor"
              borderWidth={1}
              p={12}
              rounded={12}
            >
              <XStack items="center" justify="space-between" gap={12}>
                <YStack flex={1} gap={2}>
                  <Text
                    color="color"
                    fontSize={14}
                    fontWeight="600"
                  >
                    Sync SMS History
                  </Text>
                  <Text color="textSecondary" fontSize={12}>
                    Import past transactions for this account
                  </Text>
                </YStack>
                <Controller
                  control={control}
                  name="syncPreviousSms"
                  render={({ field: { onChange, value } }) => (
                    <Switch
                      accessibilityLabel="Sync SMS History"
                      checked={value}
                      onCheckedChange={onChange}
                      size="md"
                    >
                      <Switch.Thumb animation="quick" />
                    </Switch>
                  )}
                />
              </XStack>
            </Card>

            {submitError ? (
              <Text color="expense" fontSize={13}>
                {submitError}
              </Text>
            ) : null}

            <XStack gap={12} pt={4}>
              <Button
                flex={1}
                bg="transparent"
                borderColor="borderColor"
                borderWidth={1}
                color="textSecondary"
                rounded={12}
                onPress={() => handleSheetOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                flex={2}
                accessibilityLabel="Submit Add Account"
                disabled={!isValid || isSubmitting}
                bg={
                  isValid && !isSubmitting
                    ? "ctaLight"
                    : "borderColor"
                }
                color={
                  isValid && !isSubmitting
                    ? "ctaLightText"
                    : "textMuted"
                }
                fontWeight="700"
                rounded={12}
                onPress={() => void onSubmit()}
              >
                {isSubmitting ? "Adding..." : "Add Account"}
              </Button>
            </XStack>
          </YStack>
        </ScrollView>
      </Sheet.Container>
    </Sheet>
  );
}
