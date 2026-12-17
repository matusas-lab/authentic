import { zodResolver } from "@hookform/resolvers/zod";
import { SymbolView } from "expo-symbols";
import { useEffect, useMemo } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Pressable } from "react-native";
import {
  Button,
  Input,
  ScrollView,
  Sheet,
  Text,
  XStack,
  YStack, useTheme } from "tamagui";

import type { Account } from "@/models/account";
import type { Category } from "@/models/category";
import {
  type FilterTransactionsFormValues,
  filterTransactionsFormSchema,
  formatIsoDateString,
  parseIsoDateString,
  parseNullableNonNegativeNumber,
} from "@/models/filter_transactions_form";
import { UNCATEGORIZED_FILTER_ID } from "@/utils/account_detail_selectors";
import {
  type ActivityTransactionsFilter,
  DEFAULT_ACTIVITY_FILTER,
} from "@/utils/activity_selectors";
import { getBankShortLabel } from "@/utils/formatters";

export interface FilterTransactionsSheetProps {
  readonly open: boolean;
  readonly filter: ActivityTransactionsFilter;
  readonly bankIds: readonly number[];
  readonly accounts: readonly Account[];
  readonly categories: readonly Category[];
  readonly onOpenChange: (open: boolean) => void;
  readonly onApply: (nextFilter: ActivityTransactionsFilter) => void;
}

function FilterChip({
  label,
  selected,
  onPress,
}: {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress}>
      <XStack
        px={12}
        py={7}
        rounded={999}
        bg={selected ? "ctaLight" : "surface"}
        borderWidth={1}
        borderColor={selected ? "ctaLight" : "borderColor"}
      >
        <Text
          fontSize={13}
          fontWeight={selected ? "700" : "500"}
          color={
            selected ? "ctaLightText" : "color"
          }
        >
          {label}
        </Text>
      </XStack>
    </Pressable>
  );
}

function toFormValues(
  filter: ActivityTransactionsFilter,
): FilterTransactionsFormValues {
  return {
    typeFilter: filter.typeFilter,
    bankId: filter.bankId,
    accountId: filter.accountId,
    categoryIds: [...filter.categoryIds],
    minAmountInput: filter.minAmount !== null ? String(filter.minAmount) : "",
    maxAmountInput: filter.maxAmount !== null ? String(filter.maxAmount) : "",
    startDateInput: formatIsoDateString(filter.startDate),
    endDateInput: formatIsoDateString(filter.endDate),
  };
}

export function FilterTransactionsSheet({
  open,
  filter,
  bankIds,
  accounts,
  categories,
  onOpenChange,
  onApply,
}: FilterTransactionsSheetProps) {
  const theme = useTheme();
  const {
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm<FilterTransactionsFormValues>({
    resolver: zodResolver(filterTransactionsFormSchema),
    defaultValues: toFormValues(filter),
  });

  useEffect(() => {
    if (open) {
      reset(toFormValues(filter));
    }
  }, [open, filter, reset]);

  const selectedBankId = useWatch({ control, name: "bankId" });

  const visibleAccounts = useMemo(() => {
    if (selectedBankId === null) return accounts;
    return accounts.filter((acc) => acc.bank_id === selectedBankId);
  }, [accounts, selectedBankId]);

  const handleClearAll = () => {
    reset(toFormValues(DEFAULT_ACTIVITY_FILTER));
    onApply({
      ...DEFAULT_ACTIVITY_FILTER,
      searchTerm: filter.searchTerm,
    });
    onOpenChange(false);
  };

  const onSubmit = (values: FilterTransactionsFormValues) => {
    onApply({
      typeFilter: values.typeFilter,
      bankId: values.bankId,
      accountId: values.accountId,
      categoryIds: values.categoryIds,
      minAmount: parseNullableNonNegativeNumber(values.minAmountInput),
      maxAmount: parseNullableNonNegativeNumber(values.maxAmountInput),
      startDate: parseIsoDateString(values.startDateInput),
      endDate: parseIsoDateString(values.endDateInput),
      searchTerm: filter.searchTerm,
    });
    onOpenChange(false);
  };

  return (
    <Sheet
      modal
      open={open}
      onOpenChange={onOpenChange}
      snapPointsMode="percent"
      snapPoints={[85]}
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
      >
        <YStack flex={1} p={20} gap={14}>
          <XStack items="center" justify="space-between">
            <Text
              color="color"
              fontSize={18}
              fontWeight="700"
            >
              Filter Transactions
            </Text>
            <Button
              size="sm"
              circular
              bg="surface"
              borderColor="borderColor"
              borderWidth={1}
              accessibilityLabel="Close filter transactions"
              onPress={() => onOpenChange(false)}
              icon={
                <SymbolView
                  name={{ ios: "xmark", android: "close", web: "close" }}
                  size={16}
                  tintColor={theme.textSecondary.val}
                />
              }
            />
          </XStack>

          <ScrollView flex={1} showsVerticalScrollIndicator={false}>
            <YStack gap={18} pb={12}>
              {/* TYPE */}
              <YStack gap={8}>
                <Text
                  color="textSecondary"
                  fontSize={12}
                  fontWeight="700"
                  letterSpacing={0.8}
                >
                  TYPE
                </Text>
                <Controller
                  control={control}
                  name="typeFilter"
                  render={({ field: { value, onChange } }) => (
                    <XStack flexWrap="wrap" gap={8}>
                      <FilterChip
                        label="All"
                        selected={value === "ALL"}
                        onPress={() => onChange("ALL")}
                      />
                      <FilterChip
                        label="Expense"
                        selected={value === "DEBIT"}
                        onPress={() => onChange("DEBIT")}
                      />
                      <FilterChip
                        label="Income"
                        selected={value === "CREDIT"}
                        onPress={() => onChange("CREDIT")}
                      />
                    </XStack>
                  )}
                />
              </YStack>

              {/* BANK */}
              {bankIds.length > 0 ? (
                <YStack gap={8}>
                  <Text
                    color="textSecondary"
                    fontSize={12}
                    fontWeight="700"
                    letterSpacing={0.8}
                  >
                    BANK
                  </Text>
                  <Controller
                    control={control}
                    name="bankId"
                    render={({ field: { value, onChange } }) => (
                      <XStack flexWrap="wrap" gap={8}>
                        <FilterChip
                          label="All Banks"
                          selected={value === null}
                          onPress={() => {
                            onChange(null);
                            setValue("accountId", null);
                          }}
                        />
                        {bankIds.map((bankId) => (
                          <FilterChip
                            key={bankId}
                            label={getBankShortLabel(bankId)}
                            selected={value === bankId}
                            onPress={() => {
                              onChange(bankId);
                              setValue("accountId", null);
                            }}
                          />
                        ))}
                      </XStack>
                    )}
                  />
                </YStack>
              ) : null}

              {/* ACCOUNT */}
              {visibleAccounts.length > 0 ? (
                <YStack gap={8}>
                  <Text
                    color="textSecondary"
                    fontSize={12}
                    fontWeight="700"
                    letterSpacing={0.8}
                  >
                    ACCOUNT
                  </Text>
                  <Controller
                    control={control}
                    name="accountId"
                    render={({ field: { value, onChange } }) => (
                      <XStack flexWrap="wrap" gap={8}>
                        <FilterChip
                          label="All account activity"
                          selected={value === null}
                          onPress={() => onChange(null)}
                        />
                        {visibleAccounts.map((acc) => {
                          const suffix =
                            acc.account_number_masked || acc.account_match_key;
                          const label = suffix
                            ? `${acc.account_holder_name} (${suffix})`
                            : acc.account_holder_name;
                          return (
                            <FilterChip
                              key={acc.id}
                              label={label}
                              selected={value === acc.id}
                              onPress={() => onChange(acc.id)}
                            />
                          );
                        })}
                      </XStack>
                    )}
                  />
                </YStack>
              ) : null}

              {/* CATEGORY */}
              <YStack gap={8}>
                <Text
                  color="textSecondary"
                  fontSize={12}
                  fontWeight="700"
                  letterSpacing={0.8}
                >
                  CATEGORY
                </Text>
                <Controller
                  control={control}
                  name="categoryIds"
                  render={({ field: { value, onChange } }) => {
                    const toggleCategory = (id: string) => {
                      if (value.includes(id)) {
                        onChange(value.filter((item) => item !== id));
                      } else {
                        onChange([...value, id]);
                      }
                    };
                    return (
                      <XStack flexWrap="wrap" gap={8}>
                        <FilterChip
                          label="Uncategorized"
                          selected={value.includes(UNCATEGORIZED_FILTER_ID)}
                          onPress={() =>
                            toggleCategory(UNCATEGORIZED_FILTER_ID)
                          }
                        />
                        {categories.map((cat) => (
                          <FilterChip
                            key={cat.id}
                            label={cat.name}
                            selected={value.includes(cat.id)}
                            onPress={() => toggleCategory(cat.id)}
                          />
                        ))}
                      </XStack>
                    );
                  }}
                />
              </YStack>

              {/* AMOUNT RANGE */}
              <YStack gap={8}>
                <Text
                  color="textSecondary"
                  fontSize={12}
                  fontWeight="700"
                  letterSpacing={0.8}
                >
                  AMOUNT RANGE
                </Text>
                <XStack gap={10}>
                  <YStack flex={1} gap={4}>
                    <Controller
                      control={control}
                      name="minAmountInput"
                      render={({ field: { value, onChange } }) => (
                        <Input
                          value={value}
                          onChangeText={onChange}
                          placeholder="Min"
                          placeholderTextColor={theme.textSecondary.val as never}
                          keyboardType="numeric"
                          bg="surface"
                          borderColor={
                            errors.minAmountInput
                              ? "expense"
                              : "borderColor"
                          }
                          color="color"
                        />
                      )}
                    />
                    {errors.minAmountInput ? (
                      <Text color="expense" fontSize={11}>
                        {errors.minAmountInput.message}
                      </Text>
                    ) : null}
                  </YStack>

                  <YStack flex={1} gap={4}>
                    <Controller
                      control={control}
                      name="maxAmountInput"
                      render={({ field: { value, onChange } }) => (
                        <Input
                          value={value}
                          onChangeText={onChange}
                          placeholder="Max"
                          placeholderTextColor={theme.textSecondary.val as never}
                          keyboardType="numeric"
                          bg="surface"
                          borderColor={
                            errors.maxAmountInput
                              ? "expense"
                              : "borderColor"
                          }
                          color="color"
                        />
                      )}
                    />
                    {errors.maxAmountInput ? (
                      <Text color="expense" fontSize={11}>
                        {errors.maxAmountInput.message}
                      </Text>
                    ) : null}
                  </YStack>
                </XStack>
              </YStack>

              {/* DATE RANGE */}
              <YStack gap={8}>
                <Text
                  color="textSecondary"
                  fontSize={12}
                  fontWeight="700"
                  letterSpacing={0.8}
                >
                  DATE RANGE
                </Text>
                <XStack gap={10}>
                  <YStack flex={1} gap={4}>
                    <Controller
                      control={control}
                      name="startDateInput"
                      render={({ field: { value, onChange } }) => (
                        <Input
                          value={value}
                          onChangeText={onChange}
                          placeholder="Start (YYYY-MM-DD)"
                          placeholderTextColor={theme.textSecondary.val as never}
                          bg="surface"
                          borderColor={
                            errors.startDateInput
                              ? "expense"
                              : "borderColor"
                          }
                          color="color"
                        />
                      )}
                    />
                    {errors.startDateInput ? (
                      <Text color="expense" fontSize={11}>
                        {errors.startDateInput.message}
                      </Text>
                    ) : null}
                  </YStack>

                  <YStack flex={1} gap={4}>
                    <Controller
                      control={control}
                      name="endDateInput"
                      render={({ field: { value, onChange } }) => (
                        <Input
                          value={value}
                          onChangeText={onChange}
                          placeholder="End (YYYY-MM-DD)"
                          placeholderTextColor={theme.textSecondary.val as never}
                          bg="surface"
                          borderColor={
                            errors.endDateInput
                              ? "expense"
                              : "borderColor"
                          }
                          color="color"
                        />
                      )}
                    />
                    {errors.endDateInput ? (
                      <Text color="expense" fontSize={11}>
                        {errors.endDateInput.message}
                      </Text>
                    ) : null}
                  </YStack>
                </XStack>
              </YStack>
            </YStack>
          </ScrollView>

          <XStack gap={10}>
            <Button
              flex={1}
              bg="surface"
              borderColor="borderColor"
              borderWidth={1}
              onPress={handleClearAll}
            >
              <Text color="color" fontWeight="700">
                Clear All
              </Text>
            </Button>
            <Button
              flex={1}
              bg="ctaLight"
              onPress={() => {
                void handleSubmit(onSubmit)();
              }}
            >
              <Text color="ctaLightText" fontWeight="700">
                Apply Filters
              </Text>
            </Button>
          </XStack>
        </YStack>
      </Sheet.Container>
    </Sheet>
  );
}
