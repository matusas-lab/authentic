import { BankLogoAvatar } from "@/components/accounts/bank-logo-avatar";
import { TamaguiDatePicker } from "@/components/ui/date-picker";
import { CASH_CONSTANTS } from "@/constants/cash_constants";
import {
  type CashTransactionFormValues,
  cashTransactionFormSchema,
  parseDecimalInput,
} from "@/models/cash_transaction_form";
import { accountList$ } from "@/providers/account_provider";
import { categoryList$ } from "@/providers/category_provider";
import { bankSummaries$ } from "@/providers/transaction_selectors";
import {
  prepareManualTransactionCategories,
  recordCashWalletTransaction,
} from "@/services/cash_wallet_service";
import { getBankShortLabel } from "@/utils/formatters";
import { runUiAction } from "@/utils/ui_action_outcome";
import { zodResolver } from "@hookform/resolvers/zod";
import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Pressable } from "react-native";
import {
  Button,
  Input,
  ScrollView,
  Sheet,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

export interface CashTransactionSheetProps {
  readonly open: boolean;
  readonly mode: "DEBIT" | "CREDIT";
  readonly initialBankId?: number;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved?: () => void;
}

export const CashTransactionSheet = observer(function CashTransactionSheet({
  open,
  mode,
  initialBankId = CASH_CONSTANTS.BANK_ID,
  onOpenChange,
  onSaved,
}: CashTransactionSheetProps) {
  const theme = useTheme();
  const summaries = bankSummaries$.get();
  const allAccounts = accountList$.get();
  const allCategories = categoryList$.get();

  const [submitError, setSubmitError] = useState<string | null>(null);
  const {
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isValid, isSubmitting },
  } = useForm<CashTransactionFormValues>({
    resolver: zodResolver(cashTransactionFormSchema),
    mode: "onChange",
    defaultValues: {
      type: mode,
      bankId: initialBankId,
      accountId: null,
      amount: "",
      note: "",
      categoryIds: [],
      timestampIso: new Date().toISOString(),
      balanceAfter: "",
    },
  });

  const selectedBankId = useWatch({ control, name: "bankId" }) ?? initialBankId;
  const selectedAccountId = useWatch({ control, name: "accountId" }) ?? null;
  const selectedCategoryIds = useWatch({ control, name: "categoryIds" }) ?? [];
  const timestampIso =
    useWatch({ control, name: "timestampIso" }) ?? new Date().toISOString();

  useEffect(() => {
    if (!open) return;
    prepareManualTransactionCategories();
    reset({
      type: mode,
      bankId: initialBankId,
      accountId: null,
      amount: "",
      note: "",
      categoryIds: [],
      timestampIso: new Date().toISOString(),
      balanceAfter: "",
    });
    setSubmitError(null);
  }, [open, mode, initialBankId, reset]);

  if (!open) {
    return null;
  }

  const isDebit = mode === "DEBIT";
  const accentToken = isDebit ? "red" : "green-500";
  const accentBadgeBg = isDebit ? "background-hover" : "background-hover";
  const accentHex = isDebit ? theme.red?.val : theme["green-500"]?.val;
  const title = isDebit ? "Add Expense" : "Add Income";
  const saveLabel = isDebit ? "Save Expense" : "Save Income";

  const otherBanks = summaries
    .filter((s) => s.bankId !== CASH_CONSTANTS.BANK_ID)
    .map((s) => ({
      bankId: s.bankId,
      label: getBankShortLabel(s.bankId),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const selectableBanks = [
    { bankId: CASH_CONSTANTS.BANK_ID, label: "Cash Wallet" },
    ...otherBanks,
  ];

  const accountsForSelectedBank = allAccounts.filter(
    (acc) => acc.bank_id === selectedBankId,
  );

  const desiredFlow = isDebit ? "expense" : "income";
  const flowCategories = allCategories.filter(
    (cat) => cat.flow.toLowerCase() === desiredFlow && !cat.uncategorized,
  );

  const toggleCategory = (categoryId: string) => {
    const current = selectedCategoryIds ?? [];
    const next = current.includes(categoryId)
      ? current.filter((id) => id !== categoryId)
      : [...current, categoryId];
    setValue("categoryIds", next, { shouldValidate: true });
  };

  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null);
    const parsedAmount = parseDecimalInput(values.amount) ?? 0;
    const parsedBalanceAfter = parseDecimalInput(values.balanceAfter);

    const outcome = await runUiAction({
      fn: () =>
        recordCashWalletTransaction({
          type: values.type,
          bankId: values.bankId ?? CASH_CONSTANTS.BANK_ID,
          accountId: values.accountId ?? null,
          amount: parsedAmount,
          note: values.note,
          categoryIds: values.categoryIds ?? [],
          timestamp: values.timestampIso
            ? new Date(values.timestampIso)
            : new Date(),
          balanceAfter: parsedBalanceAfter,
        }),
      code: "CASH_TRANSACTION_SAVE_FAILED",
      fallbackMessage:
        "Could not save transaction. Check values and try again.",
    });

    if (!outcome.ok) {
      setSubmitError(outcome.errorMessage);
      return;
    }

    onOpenChange(false);
    onSaved?.();
  });

  return (
    <Sheet
      modal
      open={open}
      onOpenChange={onOpenChange}
      snapPoints={[85]}
      dismissOnSnapToBottom
    >
      <Sheet.Overlay bg="background" />
      <Sheet.Handle bg="placeholder-color" />
      <Sheet.Container p={20} gap={14} w="100%">
        <Sheet.Background
          bg="background-hover"
          borderTopLeftRadius={20}
          borderTopRightRadius={20}
        />

        {/* Header */}
        <XStack justify="space-between" items="center">
          <XStack items="center" gap={12}>
            <YStack
              w={36}
              h={36}
              rounded={10}
              bg={accentBadgeBg}
              items="center"
              justify="center"
            >
              <SymbolView
                name={{
                  ios: isDebit ? "minus" : "plus",
                  android: isDebit ? "remove" : "add",
                  web: isDebit ? "remove" : "add",
                }}
                size={18}
                tintColor={accentHex}
              />
            </YStack>
            <Text color="color" fontSize={20} fontWeight="700">
              {title}
            </Text>
          </XStack>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close Cash Sheet"
            onPress={() => onOpenChange(false)}
          >
            <YStack
              w={32}
              h={32}
              rounded={999}
              bg="background-hover"
              items="center"
              justify="center"
            >
              <SymbolView
                name={{ ios: "xmark", android: "close", web: "close" }}
                size={16}
                tintColor={theme["placeholder-color"]?.val}
              />
            </YStack>
          </Pressable>
        </XStack>

        <ScrollView
          flex={1}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ gap: 16, paddingBottom: 8 }}
        >
          {/* Bank Selector */}
          <YStack gap={8}>
            <Text color="placeholder-color" fontSize={12} fontWeight="600">
              Bank
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <XStack gap={16} items="center">
                {selectableBanks.map((bank) => {
                  const isSelected = selectedBankId === bank.bankId;
                  return (
                    <Pressable
                      key={bank.bankId}
                      accessibilityRole="button"
                      accessibilityLabel={`Select Bank ${bank.label}`}
                      accessibilityState={{ selected: isSelected }}
                      onPress={() => {
                        setValue("bankId", bank.bankId, {
                          shouldValidate: true,
                        });
                        setValue("accountId", null, { shouldValidate: true });
                      }}
                    >
                      <YStack items="center" gap={6}>
                        <YStack
                          rounded={999}
                          borderWidth={2}
                          p={2}
                          borderColor={isSelected ? accentToken : "transparent"}
                        >
                          <BankLogoAvatar
                            bankId={bank.bankId}
                            label={bank.label}
                            size={44}
                          />
                        </YStack>
                        <Text
                          color={isSelected ? accentToken : "placeholder-color"}
                          fontSize={12}
                          fontWeight={isSelected ? "600" : "500"}
                        >
                          {bank.label}
                        </Text>
                      </YStack>
                    </Pressable>
                  );
                })}
              </XStack>
            </ScrollView>

            {accountsForSelectedBank.length > 1 ? (
              <XStack gap={8} flexWrap="wrap" pt={4}>
                {accountsForSelectedBank.map((acc) => {
                  const isSelected =
                    selectedAccountId === acc.id ||
                    (selectedAccountId === null && acc.is_default);
                  return (
                    <Pressable
                      key={acc.id}
                      accessibilityRole="button"
                      onPress={() =>
                        setValue("accountId", acc.id, { shouldValidate: true })
                      }
                    >
                      <XStack
                        bg={isSelected ? accentToken : "background-hover"}
                        borderColor={isSelected ? accentToken : "border-color"}
                        borderWidth={1}
                        px={10}
                        py={5}
                        rounded={999}
                      >
                        <Text
                          color={isSelected ? "white" : "placeholder-color"}
                          fontSize={12}
                          fontWeight="600"
                        >
                          {acc.account_number_masked}
                        </Text>
                      </XStack>
                    </Pressable>
                  );
                })}
              </XStack>
            ) : null}
          </YStack>

          {/* Amount */}
          <YStack gap={6}>
            <Text color="placeholder-color" fontSize={12} fontWeight="600">
              Amount
            </Text>
            <Controller
              control={control}
              name="amount"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  accessibilityLabel="Cash Amount"
                  keyboardType="decimal-pad"
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  placeholder="ETB 0.00"
                  placeholderTextColor="placeholder-color"
                  bg="background-hover"
                  borderColor={errors.amount ? "red" : accentToken}
                  borderWidth={1.5}
                  color="color"
                  fontSize={18}
                  fontWeight="700"
                  rounded={12}
                  px={14}
                  py={12}
                />
              )}
            />
            {errors.amount?.message ? (
              <Text color="red" fontSize={12}>
                {errors.amount.message}
              </Text>
            ) : null}
          </YStack>

          {/* To / From */}
          <YStack gap={6}>
            <Controller
              control={control}
              name="note"
              render={({ field: { onChange, onBlur, value } }) => (
                <XStack
                  bg="background-hover"
                  borderColor={errors.note ? "red" : "border-color"}
                  borderWidth={1}
                  rounded={12}
                  px={12}
                  items="center"
                  gap={8}
                >
                  <SymbolView
                    name={{
                      ios: isDebit ? "arrow.up.right" : "arrow.down.left",
                      android: isDebit ? "call_made" : "call_received",
                      web: isDebit ? "call_made" : "call_received",
                    }}
                    size={16}
                    tintColor={theme["placeholder-color"]?.val}
                  />
                  <Input
                    flex={1}
                    accessibilityLabel="Cash Note"
                    value={value ?? ""}
                    onChangeText={onChange}
                    onBlur={onBlur}
                    placeholder={isDebit ? "To" : "From"}
                    placeholderTextColor="placeholder-color"
                    bg="transparent"
                    borderWidth={0}
                    color="color"
                    px={0}
                    py={12}
                  />
                </XStack>
              )}
            />
            {errors.note?.message ? (
              <Text color="red" fontSize={12}>
                {errors.note.message}
              </Text>
            ) : null}
          </YStack>

          {/* Categories */}
          <YStack gap={8}>
            <Text color="placeholder-color" fontSize={12} fontWeight="600">
              Categories
            </Text>
            <XStack gap={8} flexWrap="wrap">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Category None"
                accessibilityState={{
                  selected: (selectedCategoryIds?.length ?? 0) === 0,
                }}
                onPress={() =>
                  setValue("categoryIds", [], { shouldValidate: true })
                }
              >
                <XStack
                  bg={
                    (selectedCategoryIds?.length ?? 0) === 0
                      ? accentToken
                      : "background-hover"
                  }
                  borderColor={
                    (selectedCategoryIds?.length ?? 0) === 0
                      ? accentToken
                      : "border-color"
                  }
                  borderWidth={1}
                  px={14}
                  py={8}
                  rounded={999}
                  items="center"
                >
                  <Text
                    color={
                      (selectedCategoryIds?.length ?? 0) === 0
                        ? "white"
                        : "color"
                    }
                    fontSize={13}
                    fontWeight="600"
                  >
                    None
                  </Text>
                </XStack>
              </Pressable>

              {flowCategories.map((cat) => {
                const isSelected = (selectedCategoryIds ?? []).includes(cat.id);
                return (
                  <Pressable
                    key={cat.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Category ${cat.name}`}
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => toggleCategory(cat.id)}
                  >
                    <XStack
                      bg={isSelected ? accentToken : "background-hover"}
                      borderColor={isSelected ? accentToken : "border-color"}
                      borderWidth={1}
                      px={12}
                      py={8}
                      rounded={999}
                      items="center"
                      gap={6}
                    >
                      <Text
                        color={isSelected ? "white" : "color"}
                        fontSize={13}
                        fontWeight="600"
                      >
                        {cat.name}
                      </Text>
                    </XStack>
                  </Pressable>
                );
              })}
            </XStack>
          </YStack>

          {/* Date & Time */}
          <YStack gap={6}>
            <Text
              color="placeholder-color"
              fontSize={11}
              fontWeight="700"
              letterSpacing={0.6}
            >
              DATE & TIME
            </Text>
            <TamaguiDatePicker
              mode="datetime"
              value={timestampIso}
              onChange={(nextIso) =>
                setValue("timestampIso", nextIso, { shouldValidate: true })
              }
              accentColor={accentToken}
              accessibilityLabel="Cash Date Time"
            />
          </YStack>

          {/* Balance After (Optional) */}
          <YStack gap={6}>
            <Controller
              control={control}
              name="balanceAfter"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  accessibilityLabel="Balance After"
                  keyboardType="decimal-pad"
                  value={value ?? ""}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  placeholder="Balance After (Optional)"
                  placeholderTextColor="placeholder-color"
                  bg="background-hover"
                  borderColor={errors.balanceAfter ? "red" : "border-color"}
                  borderWidth={1}
                  color="color"
                  rounded={12}
                  px={14}
                  py={12}
                />
              )}
            />
            {errors.balanceAfter?.message ? (
              <Text color="red" fontSize={12}>
                {errors.balanceAfter.message}
              </Text>
            ) : null}
          </YStack>
        </ScrollView>

        {/* Footer */}
        {submitError ? (
          <Text color="red" fontSize={12} testID="cash-sheet-submit-error">
            {submitError}
          </Text>
        ) : null}
        <XStack gap={12} pt={4}>
          <Button
            flex={1}
            bg="transparent"
            borderColor="border-color"
            borderWidth={1}
            color="placeholder-color"
            rounded={12}
            onPress={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            flex={2}
            accessibilityLabel="Save Cash Transaction"
            disabled={!isValid || isSubmitting}
            bg={isValid && !isSubmitting ? accentToken : "border-color"}
            color={isValid && !isSubmitting ? "white" : "placeholder-color"}
            fontWeight="700"
            rounded={12}
            onPress={() => void onSubmit()}
          >
            {saveLabel}
          </Button>
        </XStack>
      </Sheet.Container>
    </Sheet>
  );
});
