import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Button,
  ScrollView,
  Switch,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

import { CategoryEditorSheet } from "@/components/settings/category-editor-sheet";
import { normalizeAutoCategoryFlow } from "@/models/auto_category_rule";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "@/models/business";
import type { Category, CategoryFlow } from "@/models/category";
import {
  CATEGORY_COLOR_OPTIONS,
  resolveCategoryColorHex,
} from "@/models/category_form";
import {
  autoCategoryRuleList$,
  autoCategoryRuleProvider$,
  setAutoCategorizationEnabled,
} from "@/providers/auto_category_rule_provider";
import { activeBusiness$ } from "@/providers/business_provider";
import { categoryList$ } from "@/providers/category_provider";
import { deleteAutoCategoryRule } from "@/repositories/auto_category_rule_repository";
import { ensureDefaultCategories } from "@/repositories/category_repository";

export interface CategoriesViewProps {
  readonly onBack: () => void;
}

function getCategoryDotColor(category: Category, index: number): string {
  const paletteFallback =
    CATEGORY_COLOR_OPTIONS[index % CATEGORY_COLOR_OPTIONS.length].hex;
  return resolveCategoryColorHex(category.color_key, paletteFallback);
}

function CountBadge({ count }: { readonly count: number }) {
  return (
    <XStack
      bg="background-hover"
      borderColor="border-color"
      borderWidth={1}
      rounded="2"
      px="2"
      py="0.5"
      items="center"
      justify="center"
    >
      <Text
        fontFamily="body"
        color="placeholder-color"
        fontSize="1"
        fontWeight="700"
      >
        {count}
      </Text>
    </XStack>
  );
}

function CategoryPill({
  category,
  dotColor,
  onPress,
}: {
  readonly category: Category;
  readonly dotColor: string;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Edit ${category.name}`}
      testID={`category-row-${category.id}`}
    >
      <XStack
        items="center"
        gap="2"
        px="3"
        py="1.5"
        rounded={999}
        bg="background-hover"
        borderColor="border-color"
        borderWidth={1}
      >
        <YStack w="2" h="2" rounded={999} bg={dotColor as never} />
        <Text fontFamily="body" color="color" fontSize="3" fontWeight="600">
          {category.name}
        </Text>
      </XStack>
    </Pressable>
  );
}

export const CategoriesView = observer(function CategoriesView({
  onBack,
}: CategoriesViewProps) {
  const theme = useTheme();
  const activeBusiness = activeBusiness$.get();
  const categories = categoryList$.get();
  const autoRules = autoCategoryRuleList$.get();
  const autoCategorizationEnabled =
    autoCategoryRuleProvider$.enabled.get() ?? true;

  const [selectedFlow, setSelectedFlow] = useState<CategoryFlow>("expense");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);

  const businessId = activeBusiness?.id ?? DEFAULT_PREAUTH_BUSINESS_ID;

  useEffect(() => {
    ensureDefaultCategories(businessId);
  }, [businessId]);

  const flowCategories = categories.filter((cat) => cat.flow === selectedFlow);
  const builtinCategories = flowCategories.filter((cat) => cat.is_builtin);
  const customCategories = flowCategories.filter((cat) => !cat.is_builtin);

  const categoryMap = new Map(categories.map((cat) => [cat.id, cat]));
  const flowAutoRules = autoRules.filter(
    (rule) =>
      rule.business_id === businessId &&
      normalizeAutoCategoryFlow(rule.flow) === selectedFlow,
  );

  const handleCreate = () => {
    setEditingCategory(null);
    setEditorOpen(true);
  };

  const handleEdit = (category: Category) => {
    setEditingCategory(category);
    setEditorOpen(true);
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.background?.val }}
      testID="categories-safe-area"
    >
      <YStack flex={1} bg="background">
        {/* Centered Header */}
        <XStack items="center" justify="space-between" px="4" py="3">
          <Button
            w="9"
            h="9"
            circular
            bg="transparent"
            onPress={onBack}
            accessibilityLabel="Back to Business Settings"
            testID="categories-back-button"
          >
            <SymbolView
              name={{
                ios: "chevron.left",
                android: "arrow_back",
                web: "arrow_back",
              }}
              size={20}
              tintColor={theme.color?.val}
            />
          </Button>
          <Text
            fontFamily="heading"
            color="color"
            fontSize="6"
            fontWeight="700"
          >
            Categories
          </Text>
          <YStack w="9" />
        </XStack>

        <ScrollView
          flex={1}
          contentContainerStyle={{ padding: 16, gap: 24, paddingBottom: 32 }}
        >
          {/* Segmented Flow Switcher */}
          <XStack
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
            rounded="4"
            p="1"
          >
            {(
              [
                { key: "expense", label: "Expenses" },
                { key: "income", label: "Income" },
              ] as const
            ).map((tab) => {
              const selected = selectedFlow === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() => setSelectedFlow(tab.key)}
                  testID={`categories-tab-${tab.key}`}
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
                      color={selected ? "color" : "placeholder-color"}
                    >
                      {tab.label}
                    </Text>
                  </YStack>
                </Pressable>
              );
            })}
          </XStack>

          {/* BUILT-IN Section */}
          <YStack gap="2.5">
            <XStack items="center" gap="2">
              <Text
                fontFamily="body"
                color="placeholder-color"
                fontSize="1"
                fontWeight="700"
                letterSpacing={0.8}
              >
                BUILT-IN
              </Text>
              <CountBadge count={builtinCategories.length} />
            </XStack>
            <Text fontFamily="body" color="placeholder-color" fontSize="3">
              Included by default
            </Text>
            <XStack flexWrap="wrap" gap="2" pt="1">
              {builtinCategories.map((category, index) => (
                <CategoryPill
                  key={category.id}
                  category={category}
                  dotColor={getCategoryDotColor(category, index)}
                  onPress={() => handleEdit(category)}
                />
              ))}
            </XStack>
          </YStack>

          {/* CUSTOM Section */}
          <YStack gap="2.5">
            <XStack items="center" gap="2">
              <Text
                fontFamily="body"
                color="placeholder-color"
                fontSize="1"
                fontWeight="700"
                letterSpacing={0.8}
              >
                CUSTOM
              </Text>
              <CountBadge count={customCategories.length} />
            </XStack>
            <Text fontFamily="body" color="placeholder-color" fontSize="3">
              Created by you
            </Text>
            <XStack flexWrap="wrap" items="center" gap="2" pt="1">
              {customCategories.map((category, index) => (
                <CategoryPill
                  key={category.id}
                  category={category}
                  dotColor={getCategoryDotColor(category, index)}
                  onPress={() => handleEdit(category)}
                />
              ))}

              <Pressable
                onPress={handleCreate}
                accessibilityRole="button"
                accessibilityLabel="Add custom category"
                testID="categories-add-button"
              >
                <YStack
                  w="9"
                  h="9"
                  rounded="3"
                  bg="accent-background"
                  items="center"
                  justify="center"
                >
                  <Text
                    fontFamily="heading"
                    color="accent-color"
                    fontSize="6"
                    fontWeight="700"
                  >
                    +
                  </Text>
                </YStack>
              </Pressable>

              {customCategories.length === 0 ? (
                <Text
                  fontFamily="body"
                  color="placeholder-color"
                  fontSize="3"
                  pl="1"
                >
                  {selectedFlow === "income"
                    ? "No custom income categories yet."
                    : "No custom expense categories yet."}
                </Text>
              ) : null}
            </XStack>
          </YStack>

          {/* AUTO-CATEGORIZATION Section */}
          <YStack gap="2.5">
            <XStack items="center" justify="space-between">
              <XStack items="center" gap="2">
                <Text
                  fontFamily="body"
                  color="placeholder-color"
                  fontSize="1"
                  fontWeight="700"
                  letterSpacing={0.8}
                >
                  AUTO-CATEGORIZATION
                </Text>
                <CountBadge count={flowAutoRules.length} />
              </XStack>

              <Switch
                size="$3"
                checked={autoCategorizationEnabled}
                onCheckedChange={setAutoCategorizationEnabled}
                testID="categories-auto-categorize-switch"
              >
                <Switch.Thumb animation="quick" />
              </Switch>
            </XStack>

            <Text fontFamily="body" color="placeholder-color" fontSize="3">
              Future transactions matched automatically
            </Text>

            {flowAutoRules.length === 0 ? (
              <Text fontFamily="body" color="placeholder-color" fontSize="3" pt="1">
                No auto-categorization rules yet.
              </Text>
            ) : (
              <YStack gap="2" pt="1">
                {flowAutoRules.map((rule, index) => {
                  const targetCategory = categoryMap.get(rule.category_id);
                  const dotColor = targetCategory
                    ? getCategoryDotColor(targetCategory, index)
                    : CATEGORY_COLOR_OPTIONS[0].hex;

                  return (
                    <XStack
                      key={rule.id}
                      items="center"
                      gap="2.5"
                      py="1.5"
                      testID={`auto-rule-row-${rule.id}`}
                    >
                      <YStack
                        w="2"
                        h="2"
                        rounded={999}
                        bg={dotColor as never}
                      />
                      <Text
                        flex={1}
                        fontFamily="body"
                        color="color"
                        fontSize="3"
                        fontWeight="500"
                        numberOfLines={1}
                      >
                        {rule.counterparty}
                      </Text>
                      <Text
                        fontFamily="body"
                        color="placeholder-color"
                        fontSize="3"
                      >
                        →
                      </Text>
                      <Text
                        fontFamily="body"
                        color="placeholder-color"
                        fontSize="3"
                        fontWeight="600"
                      >
                        {targetCategory?.name ?? "Uncategorized"}
                      </Text>
                      <Pressable
                        onPress={() => deleteAutoCategoryRule(rule.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove rule for ${rule.counterparty}`}
                        testID={`auto-rule-delete-${rule.id}`}
                      >
                        <SymbolView
                          name={{
                            ios: "xmark",
                            android: "close",
                            web: "close",
                          }}
                          size={15}
                          tintColor={theme["placeholder-color"]?.val}
                        />
                      </Pressable>
                    </XStack>
                  );
                })}
              </YStack>
            )}
          </YStack>
        </ScrollView>
      </YStack>

      <CategoryEditorSheet
        open={editorOpen}
        existing={editingCategory}
        initialFlow={selectedFlow}
        onOpenChange={setEditorOpen}
      />
    </SafeAreaView>
  );
});
