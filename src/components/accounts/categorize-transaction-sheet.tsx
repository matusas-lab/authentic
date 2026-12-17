import { zodResolver } from "@hookform/resolvers/zod";
import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { Pressable } from "react-native";
import {
  Button,
  ScrollView,
  Separator,
  Sheet,
  Text,
  XStack,
  YStack, useTheme } from "tamagui";

import {
  type CategorizeTransactionFormValues,
  categorizeTransactionFormSchema,
} from "@/models/categorize_transaction_form";
import type { Transaction } from "@/models/transaction";
import { categoryList$ } from "@/providers/category_provider";
import { ensureDefaultCategories } from "@/repositories/category_repository";
import { setTransactionCategory } from "@/repositories/transaction_repository";

export interface CategorizeTransactionSheetProps {
  readonly open: boolean;
  readonly transaction: Transaction | null;
  readonly onOpenChange: (open: boolean) => void;
}

export const CategorizeTransactionSheet = observer(
  function CategorizeTransactionSheet({
    open,
    transaction,
    onOpenChange,
  }: CategorizeTransactionSheetProps) {
    const theme = useTheme();
    const categories = categoryList$.get();

    useEffect(() => {
      if (open && transaction) {
        ensureDefaultCategories(transaction.business_id);
      }
    }, [open, transaction]);

    const {
      control,
      handleSubmit,
      reset,
      formState: { isSubmitting },
    } = useForm<CategorizeTransactionFormValues>({
      resolver: zodResolver(categorizeTransactionFormSchema),
      defaultValues: {
        category_id: transaction?.category_id ?? null,
      },
    });

    useEffect(() => {
      if (open) {
        reset({ category_id: transaction?.category_id ?? null });
      }
    }, [open, transaction?.id, transaction?.category_id, reset]);

    if (!transaction) return null;

    const desiredFlow =
      (transaction.type ?? "").toUpperCase() === "CREDIT"
        ? "income"
        : "expense";
    const flowCategories = categories.filter(
      (cat) => cat.flow.toLowerCase() === desiredFlow,
    );
    const displayCategories =
      flowCategories.length > 0 ? flowCategories : categories;

    const onSubmit = (values: CategorizeTransactionFormValues) => {
      setTransactionCategory({
        transactionId: transaction.id,
        categoryId: values.category_id,
      });
      onOpenChange(false);
    };

    return (
      <Sheet
        modal
        open={open}
        onOpenChange={onOpenChange}
        snapPointsMode="fit"
        dismissOnSnapToBottom
      >
        <Sheet.Overlay bg="sheetOverlay" />
        <Sheet.Handle bg="borderColor" />
        <Sheet.Container
          bg="sheetSurface"
          borderTopLeftRadius={20}
          borderTopRightRadius={20}
          borderColor="borderColor"
          borderWidth={1}
          p={20}
        >
          <Sheet.Background bg="sheetSurface" />
          <YStack gap={12}>
            <XStack justify="space-between" items="center">
              <YStack gap={2}>
                <Text
                  color="color"
                  fontSize={18}
                  fontWeight="700"
                >
                  Categorize
                </Text>
                <Text color="textSecondary" fontSize={13}>
                  {desiredFlow === "income"
                    ? "Select an income category"
                    : "Select an expense category"}
                </Text>
              </YStack>
              <Button
                circular
                size="sm"
                bg="surface"
                borderColor="borderColor"
                borderWidth={1}
                accessibilityLabel="Close Categorize Sheet"
                onPress={() => onOpenChange(false)}
              >
                <Text color="textSecondary" fontWeight="700">
                  ✕
                </Text>
              </Button>
            </XStack>

            <Separator borderColor="borderColor" />

            <Controller
              control={control}
              name="category_id"
              render={({ field: { value, onChange } }) => (
                <YStack gap={8}>
                  {value != null ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => onChange(null)}
                    >
                      <XStack
                        items="center"
                        gap={10}
                        p={10}
                        rounded={10}
                        bg="surface"
                        borderColor="borderColor"
                        borderWidth={1}
                      >
                        <Text color="textSecondary" fontSize={14}>
                          Clear category
                        </Text>
                      </XStack>
                    </Pressable>
                  ) : null}

                  <ScrollView style={{ maxHeight: 300 }}>
                    <YStack gap={6}>
                      {displayCategories.map((cat) => {
                        const selected = value === cat.id;
                        return (
                          <Pressable
                            key={cat.id}
                            accessibilityRole="radio"
                            accessibilityState={{ selected }}
                            onPress={() => onChange(cat.id)}
                          >
                            <XStack
                              items="center"
                              justify="space-between"
                              px={12}
                              py={12}
                              rounded={10}
                              bg={selected ? "iconBadgeBg" : "surface"}
                              borderColor={
                                selected
                                  ? "color"
                                  : "borderColor"
                              }
                              borderWidth={1}
                            >
                              <YStack gap={2}>
                                <Text
                                  color="color"
                                  fontSize={15}
                                  fontWeight={selected ? "700" : "500"}
                                >
                                  {cat.name}
                                </Text>
                                <Text
                                  color="textSecondary"
                                  fontSize={12}
                                >
                                  {cat.essential ? "Essential" : "Optional"}
                                </Text>
                              </YStack>
                              {selected ? (
                                <SymbolView
                                  name={{
                                    ios: "checkmark",
                                    android: "check",
                                    web: "check",
                                  }}
                                  size={18}
                                  tintColor={theme.color.val}
                                />
                              ) : null}
                            </XStack>
                          </Pressable>
                        );
                      })}
                    </YStack>
                  </ScrollView>
                </YStack>
              )}
            />

            <XStack gap={10} pt={4}>
              <Button
                flex={1}
                bg="surface"
                borderColor="borderColor"
                borderWidth={1}
                onPress={() => onOpenChange(false)}
              >
                <Text color="textSecondary" fontWeight="600">
                  Cancel
                </Text>
              </Button>
              <Button
                flex={1}
                bg="ctaLight"
                disabled={isSubmitting}
                onPress={() => {
                  void handleSubmit(onSubmit)();
                }}
              >
                <Text color="ctaLightText" fontWeight="700">
                  Save Category
                </Text>
              </Button>
            </XStack>
          </YStack>
        </Sheet.Container>
      </Sheet>
    );
  },
);
