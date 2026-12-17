import { zodResolver } from "@hookform/resolvers/zod";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Pressable } from "react-native";
import {
  Button,
  Card,
  Checkbox,
  Input,
  ScrollView,
  Separator,
  Sheet,
  Switch,
  Text,
  XStack,
  YStack, useTheme } from "tamagui";

import type { Account } from "@/models/account";
import {
  type AccountReparseFormValues,
  OTHER_TRANSACTIONS_KEY,
  type ReparseStartDatePreset,
  accountReparseFormSchema,
} from "@/models/account_reparse_form";
import { getBankShortLabel } from "@/utils/formatters";

export interface AccountReparseSheetProps {
  readonly open: boolean;
  readonly bankId: number;
  readonly accounts: readonly Account[];
  readonly unmatchedCount: number;
  readonly initialSelectedKeys: readonly string[];
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmitReparse: (values: AccountReparseFormValues) => void;
}

const START_DATE_LABELS: Record<ReparseStartDatePreset, string> = {
  all: "All available bank messages",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  custom: "Custom date",
};

export function AccountReparseSheet({
  open,
  bankId,
  accounts,
  unmatchedCount,
  initialSelectedKeys,
  onOpenChange,
  onSubmitReparse,
}: AccountReparseSheetProps) {
  const theme = useTheme();
  const [datePickerExpanded, setDatePickerExpanded] = useState(false);

  const {
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<AccountReparseFormValues>({
    resolver: zodResolver(accountReparseFormSchema),
    defaultValues: {
      selectedAccountKeys: [...initialSelectedKeys],
      refreshExistingTransactions: true,
      importMissedTransactions: true,
      applyAutoCategorization: true,
      startDatePreset: "all",
      customStartDate: "",
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        selectedAccountKeys: [...initialSelectedKeys],
        refreshExistingTransactions: true,
        importMissedTransactions: true,
        applyAutoCategorization: true,
        startDatePreset: "all",
        customStartDate: "",
      });
    }
  }, [open, initialSelectedKeys, reset]);

  const selectedKeys = useWatch({ control, name: "selectedAccountKeys" });
  const startDatePreset = useWatch({ control, name: "startDatePreset" });
  const totalSelectableCount = accounts.length + 1;
  const bankLabel = getBankShortLabel(bankId);

  const toggleAccountKey = (key: string) => {
    const exists = selectedKeys.includes(key);
    const next = exists
      ? selectedKeys.filter((item) => item !== key)
      : [...selectedKeys, key];
    setValue("selectedAccountKeys", next, { shouldValidate: true });
  };

  return (
    <Sheet
      modal
      open={open}
      onOpenChange={onOpenChange}
      snapPoints={[88]}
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
        <YStack flex={1} gap={14}>
          <XStack justify="space-between" items="center" gap={12}>
            <YStack flex={1} gap={2}>
              <Text
                color="color"
                fontSize={18}
                fontWeight="700"
              >
                Reparse accounts
              </Text>
              <Text color="textSecondary" fontSize={13}>
                {`${bankLabel} • ${selectedKeys.length}/${totalSelectableCount} selected`}
              </Text>
            </YStack>
            <Button
              circular
              size="sm"
              bg="surface"
              borderColor="borderColor"
              borderWidth={1}
              accessibilityLabel="Close Reparse Sheet"
              onPress={() => onOpenChange(false)}
            >
              <Text color="textSecondary" fontWeight="700">
                ✕
              </Text>
            </Button>
          </XStack>

          <Separator borderColor="borderColor" />

          <ScrollView flex={1} showsVerticalScrollIndicator={false}>
            <YStack gap={16} pb={12}>
              {/* Accounts Section */}
              <YStack gap={8}>
                <XStack justify="space-between" items="center">
                  <Text
                    color="textSecondary"
                    fontSize={12}
                    fontWeight="700"
                  >
                    ACCOUNTS
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      setValue("selectedAccountKeys", [], {
                        shouldValidate: true,
                      })
                    }
                  >
                    <Text
                      color="textSecondary"
                      fontSize={12}
                      fontWeight="600"
                    >
                      Clear
                    </Text>
                  </Pressable>
                </XStack>

                {accounts.map((acc) => {
                  const checked = selectedKeys.includes(acc.id);
                  return (
                    <Pressable
                      key={acc.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      onPress={() => toggleAccountKey(acc.id)}
                    >
                      <Card
                        bg="surface"
                        borderColor={
                          checked
                            ? "color"
                            : "borderColor"
                        }
                        borderWidth={1}
                        p={12}
                        rounded={12}
                      >
                        <XStack items="center" gap={12}>
                          <Checkbox
                            size="md"
                            checked={checked}
                            bg={checked ? "ctaLight" : "transparent"}
                            borderColor={
                              checked
                                ? "ctaLight"
                                : "textMuted"
                            }
                            borderWidth={1.5}
                            onCheckedChange={() => toggleAccountKey(acc.id)}
                          >
                            <Checkbox.Indicator>
                              <Text
                                color="ctaLightText"
                                fontSize={13}
                                fontWeight="900"
                              >
                                ✓
                              </Text>
                            </Checkbox.Indicator>
                          </Checkbox>
                          <YStack flex={1} gap={2}>
                            <Text
                              color="color"
                              fontSize={14}
                              fontWeight="600"
                            >
                              {acc.account_holder_name}
                            </Text>
                            <Text
                              color="textSecondary"
                              fontSize={12}
                            >
                              {acc.account_match_key ||
                                acc.account_number_masked}
                            </Text>
                          </YStack>
                        </XStack>
                      </Card>
                    </Pressable>
                  );
                })}

                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{
                    checked: selectedKeys.includes(OTHER_TRANSACTIONS_KEY),
                  }}
                  onPress={() => toggleAccountKey(OTHER_TRANSACTIONS_KEY)}
                >
                  <Card
                    bg="surface"
                    borderColor={
                      selectedKeys.includes(OTHER_TRANSACTIONS_KEY)
                        ? "color"
                        : "borderColor"
                    }
                    borderWidth={1}
                    p={12}
                    rounded={12}
                  >
                    <XStack items="center" gap={12}>
                      <Checkbox
                        size="md"
                        checked={selectedKeys.includes(OTHER_TRANSACTIONS_KEY)}
                        bg={
                          selectedKeys.includes(OTHER_TRANSACTIONS_KEY)
                            ? "ctaLight"
                            : "transparent"
                        }
                        borderColor={
                          selectedKeys.includes(OTHER_TRANSACTIONS_KEY)
                            ? "ctaLight"
                            : "textMuted"
                        }
                        borderWidth={1.5}
                        onCheckedChange={() =>
                          toggleAccountKey(OTHER_TRANSACTIONS_KEY)
                        }
                      >
                        <Checkbox.Indicator>
                          <Text
                            color="ctaLightText"
                            fontSize={13}
                            fontWeight="900"
                          >
                            ✓
                          </Text>
                        </Checkbox.Indicator>
                      </Checkbox>
                      <YStack flex={1} gap={2}>
                        <Text
                          color="color"
                          fontSize={14}
                          fontWeight="600"
                        >
                          Other transactions
                        </Text>
                        <Text color="textSecondary" fontSize={12}>
                          {unmatchedCount > 0
                            ? `${unmatchedCount} unassigned messages`
                            : "Unassigned bank SMS messages"}
                        </Text>
                      </YStack>
                    </XStack>
                  </Card>
                </Pressable>

                {errors.selectedAccountKeys?.message ? (
                  <Text color="expense" fontSize={12}>
                    {errors.selectedAccountKeys.message}
                  </Text>
                ) : null}
              </YStack>

              {/* Actions Section */}
              <YStack gap={8}>
                <Text
                  color="textSecondary"
                  fontSize={12}
                  fontWeight="700"
                >
                  ACTIONS
                </Text>
                {(
                  [
                    {
                      name: "refreshExistingTransactions",
                      label: "Refresh existing transactions",
                      subtitle: "Re-evaluate amounts, balances, and metadata",
                    },
                    {
                      name: "importMissedTransactions",
                      label: "Import missed transactions",
                      subtitle: "Scan inbox SMS for unimported messages",
                    },
                    {
                      name: "applyAutoCategorization",
                      label: "Apply auto-categorization",
                      subtitle: "Match rules to uncategorized entries",
                    },
                  ] as const
                ).map((item) => (
                  <Controller
                    key={item.name}
                    control={control}
                    name={item.name}
                    render={({ field: { value, onChange } }) => (
                      <Card
                        bg="surface"
                        borderColor="borderColor"
                        borderWidth={1}
                        p={12}
                        rounded={12}
                      >
                        <XStack
                          items="center"
                          justify="space-between"
                          gap={12}
                        >
                          <YStack flex={1} gap={2}>
                            <Text
                              color="color"
                              fontSize={14}
                              fontWeight="600"
                            >
                              {item.label}
                            </Text>
                            <Text
                              color="textSecondary"
                              fontSize={12}
                            >
                              {item.subtitle}
                            </Text>
                          </YStack>
                          <Switch
                            size="md"
                            checked={value}
                            onCheckedChange={onChange}
                          >
                            <Switch.Thumb animation="quick" />
                          </Switch>
                        </XStack>
                      </Card>
                    )}
                  />
                ))}
              </YStack>

              {/* Start Date Section */}
              <YStack gap={8}>
                <Text
                  color="textSecondary"
                  fontSize={12}
                  fontWeight="700"
                >
                  START DATE
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setDatePickerExpanded((prev) => !prev)}
                >
                  <Card
                    bg="surface"
                    borderColor="borderColor"
                    borderWidth={1}
                    p={12}
                    rounded={12}
                  >
                    <XStack items="center" justify="space-between">
                      <Text
                        color="color"
                        fontSize={14}
                        fontWeight="600"
                      >
                        {START_DATE_LABELS[startDatePreset]}
                      </Text>
                      <SymbolView
                        name={{
                          ios: datePickerExpanded
                            ? "chevron.up"
                            : "chevron.down",
                          android: datePickerExpanded
                            ? "expand_less"
                            : "expand_more",
                          web: datePickerExpanded
                            ? "expand_less"
                            : "expand_more",
                        }}
                        size={16}
                        tintColor={theme.textSecondary.val}
                      />
                    </XStack>
                  </Card>
                </Pressable>

                {datePickerExpanded ? (
                  <YStack gap={8}>
                    <XStack gap={8} flexWrap="wrap">
                      {(
                        ["all", "7d", "30d", "90d", "custom"] as const
                      ).map((preset) => {
                        const active = startDatePreset === preset;
                        return (
                          <Button
                            key={preset}
                            size="sm"
                            bg={
                              active
                                ? "ctaLight"
                                : "surface"
                            }
                            borderColor="borderColor"
                            borderWidth={1}
                            onPress={() =>
                              setValue("startDatePreset", preset, {
                                shouldValidate: true,
                              })
                            }
                          >
                            <Text
                              color={
                                active
                                  ? "ctaLightText"
                                  : "color"
                              }
                              fontSize={12}
                              fontWeight="600"
                            >
                              {START_DATE_LABELS[preset]}
                            </Text>
                          </Button>
                        );
                      })}
                    </XStack>
                    {startDatePreset === "custom" ? (
                      <Controller
                        control={control}
                        name="customStartDate"
                        render={({ field: { value, onChange } }) => (
                          <YStack gap={4}>
                            <Input
                              bg="surface"
                              borderColor="borderColor"
                              borderWidth={1}
                              color="color"
                              placeholder="YYYY-MM-DD"
                              placeholderTextColor="textSecondary"
                              value={value}
                              onChangeText={onChange}
                            />
                            {errors.customStartDate?.message ? (
                              <Text color="expense" fontSize={12}>
                                {errors.customStartDate.message}
                              </Text>
                            ) : null}
                          </YStack>
                        )}
                      />
                    ) : null}
                  </YStack>
                ) : null}
              </YStack>
            </YStack>
          </ScrollView>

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
              bg={
                selectedKeys.length > 0
                  ? "ctaLight"
                  : "surface"
              }
              disabled={selectedKeys.length === 0 || isSubmitting}
              onPress={() => {
                void handleSubmit((values) => {
                  onSubmitReparse(values);
                })();
              }}
            >
              <Text
                color={
                  selectedKeys.length > 0
                    ? "ctaLightText"
                    : "textMuted"
                }
                fontWeight="700"
              >
                {`Reparse ${selectedKeys.length} ${selectedKeys.length === 1 ? "selection" : "selections"}`}
              </Text>
            </Button>
          </XStack>
        </YStack>
      </Sheet.Container>
    </Sheet>
  );
}
