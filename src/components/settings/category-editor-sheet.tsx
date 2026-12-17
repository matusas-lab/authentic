import { zodResolver } from "@hookform/resolvers/zod";
import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Pressable } from "react-native";
import {
  Button,
  Input,
  ScrollView,
  Sheet,
  Switch,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

import { DEFAULT_PREAUTH_BUSINESS_ID } from "@/models/business";
import type { Category, CategoryFlow } from "@/models/category";
import {
  CATEGORY_COLOR_OPTIONS,
  CATEGORY_ICON_OPTIONS,
  type CategoryEditorType,
  type CategoryFormValues,
  categoryFormSchema,
} from "@/models/category_form";
import { activeBusiness$ } from "@/providers/business_provider";
import {
  deactivateCategory,
  saveCategoryFromForm,
} from "@/repositories/category_repository";

export interface CategoryEditorSheetProps {
  readonly open: boolean;
  readonly existing: Category | null;
  readonly initialFlow: CategoryFlow;
  readonly onOpenChange: (open: boolean) => void;
}

interface TypeCardOption {
  readonly value: CategoryEditorType;
  readonly title: string;
  readonly subtitle: string;
}

function getTypeOptionsForFlow(flow: CategoryFlow): readonly TypeCardOption[] {
  if (flow === "income") {
    return [
      {
        value: "essential",
        title: "Main income",
        subtitle: "Primary income sources",
      },
      {
        value: "regular",
        title: "Side income",
        subtitle: "Secondary income sources",
      },
      {
        value: "uncategorized",
        title: "Uncategorized",
        subtitle: "Catch-all or mixed transactions",
      },
    ];
  }

  return [
    {
      value: "essential",
      title: "Essential",
      subtitle: "Needs — used for spending insights",
    },
    {
      value: "regular",
      title: "Non-essential",
      subtitle: "Wants — discretionary spending",
    },
    {
      value: "uncategorized",
      title: "Uncategorized",
      subtitle: "Catch-all or mixed transactions",
    },
  ];
}

function getCategoryEditorType(category: Category | null): CategoryEditorType {
  if (!category) return "regular";
  if (category.uncategorized) return "uncategorized";
  if (category.essential) return "essential";
  return "regular";
}

function buildDefaultValues(
  existing: Category | null,
  initialFlow: CategoryFlow,
): CategoryFormValues {
  return {
    name: existing?.name ?? "",
    flow: existing ? (existing.flow as CategoryFlow) : initialFlow,
    type: getCategoryEditorType(existing),
    recurring: existing?.recurring ?? false,
    is_cogs: existing?.is_cogs ?? false,
    is_tax_deductible: existing?.is_tax_deductible ?? false,
    description: existing?.description ?? "",
    icon_key: existing?.icon_key ?? CATEGORY_ICON_OPTIONS[0].key,
    color_key: existing?.color_key ?? CATEGORY_COLOR_OPTIONS[2].key,
  };
}

export function CategoryEditorSheet({
  open,
  existing,
  initialFlow,
  onOpenChange,
}: CategoryEditorSheetProps) {
  const theme = useTheme();
  const isEditing = existing !== null;

  const {
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: buildDefaultValues(existing, initialFlow),
  });

  useEffect(() => {
    if (open) {
      reset(buildDefaultValues(existing, initialFlow));
    }
  }, [open, existing, initialFlow, reset]);

  const currentFlow = useWatch({ control, name: "flow" });

  if (!open) {
    return null;
  }

  const typeOptions = getTypeOptionsForFlow(currentFlow);
  const iconColumns: (typeof CATEGORY_ICON_OPTIONS)[number][][] = [];
  for (let i = 0; i < CATEGORY_ICON_OPTIONS.length; i += 2) {
    iconColumns.push(CATEGORY_ICON_OPTIONS.slice(i, i + 2));
  }

  const onSubmit = (values: CategoryFormValues) => {
    const businessId =
      activeBusiness$.peek()?.id ?? DEFAULT_PREAUTH_BUSINESS_ID;
    saveCategoryFromForm({
      existing,
      values,
      businessId,
    });
    onOpenChange(false);
  };

  const handleDeactivate = () => {
    if (!existing) return;
    deactivateCategory(existing.id);
    onOpenChange(false);
  };

  return (
    <Sheet
      modal
      open={open}
      onOpenChange={onOpenChange}
      snapPoints={[90]}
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
        <YStack flex={1} p="5" gap="4">
          {/* Header */}
          <XStack items="center" justify="space-between">
            <Text
              fontFamily="heading"
              color="color"
              fontSize="7"
              fontWeight="700"
              testID="category-editor-title"
            >
              {isEditing ? "Edit Category" : "New Category"}
            </Text>
            <Button
              w="9"
              h="9"
              circular
              bg="transparent"
              onPress={() => onOpenChange(false)}
              accessibilityLabel="Close category editor"
              testID="category-cancel-button"
            >
              <SymbolView
                name={{ ios: "xmark", android: "close", web: "close" }}
                size={18}
                tintColor={theme.textSecondary.val}
              />
            </Button>
          </XStack>

          <ScrollView
            flex={1}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ gap: 16, paddingBottom: 16 }}
          >
            {/* Flow Switcher */}
            <Controller
              control={control}
              name="flow"
              render={({ field: { onChange, value } }) => (
                <XStack
                  bg="surface"
                  borderColor="borderColor"
                  borderWidth={1}
                  rounded="4"
                  p="1"
                >
                  {(
                    [
                      { key: "expense", label: "Expense" },
                      { key: "income", label: "Income" },
                    ] as const
                  ).map((flowOption) => {
                    const selected = value === flowOption.key;
                    return (
                      <Pressable
                        key={flowOption.key}
                        onPress={() => onChange(flowOption.key)}
                        testID={`category-flow-${flowOption.key}`}
                        style={{ flex: 1 }}
                      >
                        <YStack
                          py="2.5"
                          rounded="3"
                          bg={selected ? "background" : "transparent"}
                          items="center"
                          justify="center"
                        >
                          <Text
                            fontFamily="body"
                            fontSize="3"
                            fontWeight={selected ? "700" : "500"}
                            color={selected ? "color" : "textSecondary"}
                          >
                            {flowOption.label}
                          </Text>
                        </YStack>
                      </Pressable>
                    );
                  })}
                </XStack>
              )}
            />

            {/* Name */}
            <YStack gap="1.5">
              <Controller
                control={control}
                name="name"
                render={({ field: { onChange, onBlur, value } }) => (
                  <Input
                    value={value}
                    onChangeText={onChange}
                    onBlur={onBlur}
                    placeholder="Name"
                    bg="surface"
                    borderColor={errors.name ? "expense" : "borderColor"}
                    borderWidth={1}
                    color="color"
                    placeholderTextColor="textSecondary"
                    rounded="4"
                    px="3.5"
                    py="3"
                    testID="category-name-input"
                  />
                )}
              />
              {errors.name ? (
                <Text fontFamily="body" color="expense" fontSize="2">
                  {errors.name.message}
                </Text>
              ) : null}
            </YStack>

            {/* Description */}
            <Controller
              control={control}
              name="description"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  value={value ?? ""}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  placeholder="Description"
                  multiline
                  numberOfLines={3}
                  minH={78}
                  bg="surface"
                  borderColor="borderColor"
                  borderWidth={1}
                  color="color"
                  placeholderTextColor="textSecondary"
                  rounded="4"
                  px="3.5"
                  py="3"
                  testID="category-description-input"
                />
              )}
            />

            {/* TYPE Radio Cards */}
            <YStack gap="2">
              <Text
                fontFamily="body"
                color="textSecondary"
                fontSize="1"
                fontWeight="700"
                letterSpacing={0.8}
              >
                TYPE
              </Text>
              <Controller
                control={control}
                name="type"
                render={({ field: { onChange, value } }) => (
                  <YStack gap="2" accessibilityRole="radiogroup">
                    {typeOptions.map((option) => {
                      const selected = value === option.value;
                      return (
                        <Pressable
                          key={option.value}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: selected }}
                          onPress={() => onChange(option.value)}
                          testID={`category-type-${option.value}`}
                        >
                          <XStack
                            items="center"
                            gap="3"
                            p="3.5"
                            rounded="4"
                            bg="surface"
                            borderWidth={selected ? 1.5 : 1}
                            borderColor={selected ? "color" : "borderColor"}
                          >
                            <YStack
                              w="5"
                              h="5"
                              rounded="pill"
                              bg={selected ? "ctaLight" : "transparent"}
                              borderWidth={selected ? 0 : 1.5}
                              borderColor="textSecondary"
                              items="center"
                              justify="center"
                            >
                              {selected ? (
                                <SymbolView
                                  name={{
                                    ios: "checkmark",
                                    android: "check",
                                    web: "check",
                                  }}
                                  size={12}
                                  tintColor={theme.ctaLightText.val}
                                />
                              ) : null}
                            </YStack>
                            <YStack flex={1} gap="0.5">
                              <Text
                                fontFamily="body"
                                color="color"
                                fontSize="4"
                                fontWeight="700"
                              >
                                {option.title}
                              </Text>
                              <Text
                                fontFamily="body"
                                color="textSecondary"
                                fontSize="2"
                              >
                                {option.subtitle}
                              </Text>
                            </YStack>
                          </XStack>
                        </Pressable>
                      );
                    })}
                  </YStack>
                )}
              />
            </YStack>

            {/* COLOR Swatch Grid */}
            <YStack gap="2">
              <Text
                fontFamily="body"
                color="textSecondary"
                fontSize="1"
                fontWeight="700"
                letterSpacing={0.8}
              >
                COLOR
              </Text>
              <Controller
                control={control}
                name="color_key"
                render={({ field: { onChange, value } }) => (
                  <XStack gap="2.5" flexWrap="wrap">
                    {CATEGORY_COLOR_OPTIONS.map((option) => {
                      const selected = value === option.key;
                      return (
                        <Pressable
                          key={option.key}
                          onPress={() => onChange(option.key)}
                          accessibilityRole="button"
                          accessibilityLabel={`Color ${option.label}`}
                          testID={`category-color-${option.key}`}
                        >
                          <YStack
                            w="8"
                            h="8"
                            rounded="pill"
                            bg={option.hex as never}
                            borderWidth={selected ? 2.5 : 0}
                            borderColor={selected ? "color" : "transparent"}
                          />
                        </Pressable>
                      );
                    })}
                  </XStack>
                )}
              />
            </YStack>

            {/* Recurring Card */}
            <YStack
              bg="surface"
              borderColor="borderColor"
              borderWidth={1}
              rounded="4"
              p="3.5"
            >
              <Controller
                control={control}
                name="recurring"
                render={({ field: { onChange, value } }) => (
                  <XStack items="center" gap="3">
                    <SymbolView
                      name={{
                        ios: "arrow.clockwise",
                        android: "refresh",
                        web: "refresh",
                      }}
                      size={18}
                      tintColor={theme.textSecondary.val}
                    />
                    <YStack flex={1} gap="0.5">
                      <Text
                        fontFamily="body"
                        color="color"
                        fontSize="4"
                        fontWeight="700"
                      >
                        Recurring
                      </Text>
                      <Text fontFamily="body" color="textSecondary" fontSize="2">
                        {currentFlow === "income"
                          ? "Monthly/weekly repeating income"
                          : "Monthly/weekly repeating expenses"}
                      </Text>
                    </YStack>
                    <Switch
                      size="$3"
                      checked={value}
                      onCheckedChange={onChange}
                      testID="category-recurring-switch"
                    >
                      <Switch.Thumb animation="quick" />
                    </Switch>
                  </XStack>
                )}
              />
            </YStack>

            {/* ICON Horizontal 2-Row Grid */}
            <YStack gap="2">
              <Text
                fontFamily="body"
                color="textSecondary"
                fontSize="1"
                fontWeight="700"
                letterSpacing={0.8}
              >
                ICON
              </Text>
              <Controller
                control={control}
                name="icon_key"
                render={({ field: { onChange, value } }) => (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8 }}
                  >
                    {iconColumns.map((col, colIndex) => (
                      <YStack key={colIndex} gap="2">
                        {col.map((option) => {
                          const selected = value === option.key;
                          return (
                            <Pressable
                              key={option.key}
                              onPress={() => onChange(option.key)}
                              accessibilityRole="button"
                              accessibilityLabel={`Icon ${option.label}`}
                              testID={`category-icon-${option.key}`}
                            >
                              <YStack
                                w="11"
                                h="11"
                                rounded="3"
                                bg={selected ? "ctaLight" : "surface"}
                                borderColor={
                                  selected ? "ctaLight" : "borderColor"
                                }
                                borderWidth={1}
                                items="center"
                                justify="center"
                              >
                                <SymbolView
                                  name={option.icon}
                                  size={18}
                                  tintColor={
                                    selected
                                      ? theme.ctaLightText.val
                                      : theme.color.val
                                  }
                                />
                              </YStack>
                            </Pressable>
                          );
                        })}
                      </YStack>
                    ))}
                  </ScrollView>
                )}
              />
              <Text fontFamily="body" color="textSecondary" fontSize="2">
                Swipe sideways to see more icons.
              </Text>
            </YStack>
          </ScrollView>

          {/* Footer Save Button */}
          <YStack gap="2">
            <Button
              bg="ctaLight"
              rounded="4"
              color="ctaLightText"
              fontWeight="700"
              disabled={isSubmitting}
              onPress={() => void handleSubmit(onSubmit)()}
              testID="category-save-button"
            >
              Save
            </Button>

            {isEditing && existing && !existing.is_builtin ? (
              <Button
                bg="transparent"
                borderColor="expense"
                borderWidth={1}
                rounded="4"
                color="expense"
                fontWeight="600"
                onPress={handleDeactivate}
                testID="category-archive-button"
              >
                Archive Category
              </Button>
            ) : null}
          </YStack>
        </YStack>
      </Sheet.Container>
    </Sheet>
  );
}
