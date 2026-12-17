import { zodResolver } from "@hookform/resolvers/zod";
import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { Pressable } from "react-native";
import { Button, Input, Sheet, Text, XStack, YStack, useTheme } from "tamagui";
import {
  type CashTransactionFormValues,
  cashTransactionFormSchema,
} from "@/models/cash_transaction_form";
import { recordCashWalletTransaction } from "@/services/cash_wallet_service";

export interface CashTransactionSheetProps {
  readonly open: boolean;
  readonly mode: "DEBIT" | "CREDIT";
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved?: () => void;
}

export function CashTransactionSheet({
  open,
  mode,
  onOpenChange,
  onSaved,
}: CashTransactionSheetProps) {
  const theme = useTheme();
  const {
    control,
    handleSubmit,
    reset,
    formState: { errors, isValid, isSubmitting },
  } = useForm<CashTransactionFormValues>({
    resolver: zodResolver(cashTransactionFormSchema),
    mode: "onChange",
    defaultValues: {
      type: mode,
      amount: "",
      note: "",
    },
  });

  useEffect(() => {
    if (!open) return;
    reset({
      type: mode,
      amount: "",
      note: "",
    });
  }, [open, mode, reset]);

  const onSubmit = handleSubmit((values) => {
    const parsedAmount = Number(values.amount.replace(/,/g, ""));
    recordCashWalletTransaction({
      type: values.type,
      amount: parsedAmount,
      note: values.note,
    });
    onOpenChange(false);
    onSaved?.();
  });

  if (!open) {
    return null;
  }

  const title = mode === "CREDIT" ? "Cash Income" : "Cash Expense";

  return (
    <Sheet
      modal
      open={open}
      onOpenChange={onOpenChange}
      snapPoints={[65]}
      dismissOnSnapToBottom
    >
      <Sheet.Overlay bg="sheetOverlay" />
      <Sheet.Handle bg="textMuted" />
      <Sheet.Container p={20} gap={16} w="100%">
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
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close Cash Sheet"
            onPress={() => onOpenChange(false)}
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

        <YStack gap={6}>
          <Text
            color="textSecondary"
            fontSize={12}
            fontWeight="600"
          >
            Amount (ETB)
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
                placeholder="0.00"
                placeholderTextColor="textSecondary"
                bg="surface"
                borderColor={
                  errors.amount ? "expense" : "borderColor"
                }
                borderWidth={1}
                color="color"
                rounded={12}
                px={14}
                py={12}
              />
            )}
          />
          {errors.amount?.message ? (
            <Text color="expense" fontSize={12}>
              {errors.amount.message}
            </Text>
          ) : null}
        </YStack>

        <YStack gap={6}>
          <Text
            color="textSecondary"
            fontSize={12}
            fontWeight="600"
          >
            Note (Optional)
          </Text>
          <Controller
            control={control}
            name="note"
            render={({ field: { onChange, onBlur, value } }) => (
              <Input
                accessibilityLabel="Cash Note"
                value={value ?? ""}
                onChangeText={onChange}
                onBlur={onBlur}
                placeholder={
                  mode === "CREDIT" ? "e.g. Cash sale" : "e.g. Supplies"
                }
                placeholderTextColor="textSecondary"
                bg="surface"
                borderColor={
                  errors.note ? "expense" : "borderColor"
                }
                borderWidth={1}
                color="color"
                rounded={12}
                px={14}
                py={12}
              />
            )}
          />
          {errors.note?.message ? (
            <Text color="expense" fontSize={12}>
              {errors.note.message}
            </Text>
          ) : null}
        </YStack>

        <XStack gap={12} pt={4}>
          <Button
            flex={1}
            bg="transparent"
            borderColor="borderColor"
            borderWidth={1}
            color="textSecondary"
            rounded={12}
            onPress={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            flex={2}
            accessibilityLabel="Save Cash Transaction"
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
            Save
          </Button>
        </XStack>
      </Sheet.Container>
    </Sheet>
  );
}
