import { zodResolver } from "@hookform/resolvers/zod";
import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Pressable } from "react-native";
import {
  Button,
  ScrollView,
  Separator,
  Sheet,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

import { resolveTransactionCounterparty } from "@/models/auto_category_rule";
import {
  type CategorizeTransactionFormValues,
  categorizeTransactionFormSchema,
} from "@/models/categorize_transaction_form";
import {
  type Transaction,
  normalizeCategoryIds,
  resolvePrimaryCategoryId,
  selectedCategoryIds,
} from "@/models/transaction";
import { categoryList$ } from "@/providers/category_provider";
import { findMatchingAutoCategoryRules } from "@/repositories/auto_category_rule_repository";
import { ensureDefaultCategories } from "@/repositories/category_repository";
import { categorizeTransactionWithRules } from "@/services/categorization_service";
import { runUiAction } from "@/utils/ui_action_outcome";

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
    const [submitError, setSubmitError] = useState<string | null>(null);

    useEffect(() => {
      if (open) {
        setSubmitError(null);
      }
      if (open && transaction) {
        ensureDefaultCategories(transaction.business_id);
      }
    }, [open, transaction]);

    const {
      control,
      handleSubmit,
      reset,
      setValue,
      watch,
      formState: { isSubmitting },
    } = useForm<CategorizeTransactionFormValues>({
      resolver: zodResolver(categorizeTransactionFormSchema),
      defaultValues: {
        category_id: transaction?.category_id ?? null,
        category_ids: transaction ? selectedCategoryIds(transaction) : [],
      },
    });

    const { counterparty, flow: desiredFlow } = transaction
      ? resolveTransactionCounterparty(transaction)
      : { counterparty: null, flow: "expense" as const };

    const existingRules =
      transaction && counterparty
        ? findMatchingAutoCategoryRules({
            business_id: transaction.business_id,
            counterparty,
            flow: desiredFlow,
          })
        : [];
    const hasExistingRules = existingRules.length > 0;

    const [rememberRule, setRememberRule] = useState(false);
    const [dismissedRuleIds, setDismissedRuleIds] = useState<string[]>([]);

    useEffect(() => {
      if (!open || !transaction) return;
      const initialIds = selectedCategoryIds(transaction);
      const initialPrimary = resolvePrimaryCategoryId({
        categoryId: transaction.category_id,
        categoryIds: initialIds,
      });
      reset({
        category_id: initialPrimary,
        category_ids: initialIds,
      });
      setRememberRule(hasExistingRules);
      setDismissedRuleIds([]);
    }, [
      open,
      transaction?.id,
      transaction?.category_id,
      hasExistingRules,
      reset,
      transaction,
    ]);

    if (!transaction) return null;

    const flowCategories = categories.filter(
      (cat) => cat.flow.toLowerCase() === desiredFlow,
    );
    const displayCategories =
      flowCategories.length > 0 ? flowCategories : categories;

    const watchedCategoryId = watch("category_id");
    const watchedCategoryIds = watch("category_ids") ?? [];
    const selectedCategory =
      categories.find((cat) => cat.id === watchedCategoryId) ?? null;

    const dismissedSet = new Set(dismissedRuleIds);
    const rememberedCategoryIds = rememberRule
      ? (normalizeCategoryIds({
          ids: [
            ...watchedCategoryIds,
            ...existingRules.map((r) => r.category_id),
          ].filter((id) => !dismissedSet.has(id)),
          primaryCategoryId: watchedCategoryId,
        }) ?? [])
      : [];
    const rememberedCategories = rememberedCategoryIds
      .map((id) => categories.find((cat) => cat.id === id))
      .filter((cat): cat is NonNullable<typeof cat> => Boolean(cat));

    const toggleCategorySelection = (categoryId: string) => {
      const exists = watchedCategoryIds.includes(categoryId);
      const nextIds = exists
        ? watchedCategoryIds.filter((id) => id !== categoryId)
        : [...watchedCategoryIds, categoryId];
      const nextPrimary = resolvePrimaryCategoryId({
        categoryId:
          watchedCategoryId === categoryId && exists
            ? (nextIds[0] ?? null)
            : (watchedCategoryId ?? categoryId),
        categoryIds: nextIds,
      });
      setValue("category_ids", nextIds);
      setValue("category_id", nextPrimary);

      if (!exists) {
        setDismissedRuleIds((prev) => prev.filter((id) => id !== categoryId));
      }
    };

    const clearAllCategories = () => {
      setValue("category_ids", []);
      setValue("category_id", null);
    };

    const onSubmit = async (values: CategorizeTransactionFormValues) => {
      setSubmitError(null);
      const outcome = await runUiAction({
        fn: () =>
          categorizeTransactionWithRules({
            transaction,
            categoryIds: values.category_ids,
            primaryCategoryId: values.category_id,
            rememberRules: rememberRule,
            rememberedCategoryIds,
          }),
        code: "CATEGORIZE_TX_SAVE_FAILED",
        fallbackMessage:
          "Could not save transaction category. Please try again.",
        context: { transactionId: transaction.id },
      });

      if (!outcome.ok) {
        setSubmitError(outcome.errorMessage);
        return;
      }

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
          <YStack gap={12}>
            <XStack justify="space-between" items="center">
              <YStack gap={2} flex={1}>
                <Text color="color" fontSize={18} fontWeight="700">
                  {selectedCategory
                    ? `Categories · ${selectedCategory.name}`
                    : "Categorize"}
                </Text>
                <Text color="placeholder-color" fontSize={13}>
                  {desiredFlow === "income"
                    ? "Select income categories"
                    : "Select expense categories"}
                </Text>
              </YStack>
              <Button
                circular
                size="sm"
                bg="background-hover"
                borderColor="border-color"
                borderWidth={1}
                accessibilityLabel="Close Categorize Sheet"
                onPress={() => onOpenChange(false)}
              >
                <Text color="placeholder-color" fontWeight="700">
                  ✕
                </Text>
              </Button>
            </XStack>

            <Separator borderColor="border-color" />

            {counterparty ? (
              <YStack
                gap={8}
                p={12}
                rounded={12}
                bg="background-hover"
                borderColor={rememberRule ? "color" : "border-color"}
                borderWidth={1}
              >
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel="Auto-categorize future transactions"
                  accessibilityState={{ checked: rememberRule }}
                  onPress={() => {
                    setRememberRule((prev) => {
                      const next = !prev;
                      if (next) {
                        setDismissedRuleIds([]);
                      }
                      return next;
                    });
                  }}
                >
                  <XStack items="center" gap={10}>
                    <YStack
                      w={20}
                      h={20}
                      rounded={6}
                      items="center"
                      justify="center"
                      bg={rememberRule ? "accent-background" : "transparent"}
                      borderColor={rememberRule ? "accent-background" : "border-color"}
                      borderWidth={1.5}
                    >
                      {rememberRule ? (
                        <Text
                          color="accent-color"
                          fontSize={12}
                          fontWeight="800"
                        >
                          ✓
                        </Text>
                      ) : null}
                    </YStack>
                    <YStack flex={1} gap={1}>
                      <Text color="color" fontSize={14} fontWeight="600">
                        Auto-categorize future transactions
                      </Text>
                      <Text color="placeholder-color" fontSize={12}>
                        {counterparty}
                      </Text>
                    </YStack>
                  </XStack>
                </Pressable>

                {rememberRule && rememberedCategories.length > 0 ? (
                  <YStack gap={6}>
                    <Text color="placeholder-color" fontSize={12}>
                      Dismiss categories you do not want to remember
                    </Text>
                    <XStack gap={6} flexWrap="wrap">
                      {rememberedCategories.map((cat) => (
                        <Pressable
                          key={cat.id}
                          accessibilityRole="button"
                          accessibilityLabel={`Dismiss remembered category ${cat.name}`}
                          onPress={() =>
                            setDismissedRuleIds((prev) =>
                              prev.includes(cat.id) ? prev : [...prev, cat.id],
                            )
                          }
                        >
                          <XStack
                            items="center"
                            gap={6}
                            px={10}
                            py={4}
                            rounded={999}
                            bg="background-hover"
                            borderColor="color"
                            borderWidth={1}
                          >
                            <Text color="color" fontSize={12} fontWeight="600">
                              {cat.name}
                            </Text>
                            <Text
                              color="placeholder-color"
                              fontSize={11}
                              fontWeight="700"
                            >
                              ✕
                            </Text>
                          </XStack>
                        </Pressable>
                      ))}
                    </XStack>
                  </YStack>
                ) : null}
              </YStack>
            ) : null}

            <Controller
              control={control}
              name="category_ids"
              render={({ field: { value } }) => (
                <YStack gap={8}>
                  {(value ?? []).length > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={clearAllCategories}
                    >
                      <XStack
                        items="center"
                        gap={10}
                        p={10}
                        rounded={10}
                        bg="background-hover"
                        borderColor="border-color"
                        borderWidth={1}
                      >
                        <Text color="placeholder-color" fontSize={14}>
                          Clear category
                        </Text>
                      </XStack>
                    </Pressable>
                  ) : null}

                  <ScrollView style={{ maxHeight: 300 }}>
                    <YStack gap={6}>
                      {displayCategories.map((cat) => {
                        const selected = (value ?? []).includes(cat.id);
                        return (
                          <Pressable
                            key={cat.id}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: selected }}
                            onPress={() => toggleCategorySelection(cat.id)}
                          >
                            <XStack
                              items="center"
                              justify="space-between"
                              px={12}
                              py={12}
                              rounded={10}
                              bg={selected ? "background-hover" : "background-hover"}
                              borderColor={selected ? "color" : "border-color"}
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
                                <Text color="placeholder-color" fontSize={12}>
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
                                  tintColor={theme.color?.val}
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

            {submitError ? (
              <Text
                color="red"
                fontSize={12}
                testID="categorize-sheet-submit-error"
              >
                {submitError}
              </Text>
            ) : null}

            <XStack gap={10} pt={4}>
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
                bg="accent-background"
                disabled={isSubmitting}
                onPress={() => {
                  void handleSubmit(onSubmit)();
                }}
              >
                <Text color="accent-color" fontWeight="700">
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
