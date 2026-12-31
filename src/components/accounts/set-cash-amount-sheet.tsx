import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Button, Input, Sheet, Text, XStack, YStack } from "tamagui";

import {
  type SetCashAmountFormValues,
  setCashAmountSchema,
} from "@/models/cash_transaction_form";
import { setCashWalletBalance } from "@/services/cash_wallet_service";
import { EtbAmount } from "@/components/etb-currency-logo-white";

export interface SetCashAmountSheetProps {
  readonly open: boolean;
  readonly currentBalance: number;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved?: (delta: number) => void;
}

export function SetCashAmountSheet({
  open,
  currentBalance,
  onOpenChange,
  onSaved,
}: SetCashAmountSheetProps) {
  const {
    control,
    handleSubmit,
    reset,
    formState: { errors, isValid, isSubmitting },
  } = useForm<SetCashAmountFormValues>({
    resolver: zodResolver(setCashAmountSchema),
    mode: "onChange",
    defaultValues: {
      amount: currentBalance.toFixed(2),
    },
  });

  const amountVal = useWatch({ control, name: "amount" });

  useEffect(() => {
    if (open) {
      reset({
        amount: currentBalance > 0 ? currentBalance.toFixed(2) : "0",
      });
    }
  }, [open, currentBalance, reset]);

  const onSubmit = (values: SetCashAmountFormValues) => {
    const parsedTarget = Number(values.amount.replace(/,/g, ""));
    const delta = setCashWalletBalance({ targetBalance: parsedTarget });
    onSaved?.(delta);
    onOpenChange(false);
  };

  if (!open) {
    return null;
  }

  return (
    <Sheet
      modal
      open={open}
      onOpenChange={onOpenChange}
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
        <YStack gap={16}>
          <YStack gap={4}>
            <Text
              color="color"
              fontSize={18}
              fontWeight="700"
            >
              Set Cash Amount
            </Text>
            <XStack items="center" gap="1.5" flexWrap="wrap">
              <Text color="placeholder-color" fontSize={13}>
                Current Cash Wallet balance:
              </Text>
              <EtbAmount
                amount={currentBalance}
                color="placeholder-color"
                fontSize={13}
                logoSize={12}
              />
            </XStack>
          </YStack>

          <YStack gap={6}>
            <Text
              color="placeholder-color"
              fontSize={12}
              fontWeight="600"
            >
              Target Balance (ETB)
            </Text>
            <Controller
              control={control}
              name="amount"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  accessibilityLabel="Target Cash Amount"
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor="placeholder-color"
                  bg="background"
                  borderColor={
                    errors.amount ? "red" : "border-color"
                  }
                  borderWidth={1}
                  color="color"
                  value={value}
                  onBlur={onBlur}
                  onChangeText={onChange}
                />
              )}
            />
            {errors.amount ? (
              <Text color="red" fontSize={12}>
                {errors.amount.message}
              </Text>
            ) : null}
          </YStack>

          <XStack gap={10}>
            <Button
              flex={1}
              bg="background-hover"
              borderColor="border-color"
              borderWidth={1}
              onPress={() => onOpenChange(false)}
            >
              <Text color="placeholder-color" fontWeight="600">
                Cancel
              </Text>
            </Button>
            <Button
              flex={1}
              accessibilityLabel="Confirm Cash Amount"
              bg="accent-background"
              disabled={!isValid || isSubmitting || !amountVal?.trim()}
              opacity={!isValid || isSubmitting ? 0.5 : 1}
              onPress={() => void handleSubmit(onSubmit)()}
            >
              <Text color="accent-color" fontWeight="700">
                Save Amount
              </Text>
            </Button>
          </XStack>
        </YStack>
      </Sheet.Container>
    </Sheet>
  );
}
