import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable } from "react-native";
import {
  Button,
  ScrollView,
  Sheet,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

import type { Category, CategoryFlow } from "@/models/category";
import { resolveCategoryIconOption } from "@/models/category_form";
import {
  MAX_QUICK_CATEGORIZE_PER_FLOW,
  setQuickCategorizeCategories,
} from "@/providers/notification_settings_provider";

export interface QuickCategorizeSheetProps {
  readonly open: boolean;
  readonly flow: CategoryFlow;
  readonly categories: readonly Category[];
  readonly selectedIds: readonly string[];
  readonly onOpenChange: (open: boolean) => void;
}

export function QuickCategorizeSheet({
  open,
  flow,
  categories,
  selectedIds,
  onOpenChange,
}: QuickCategorizeSheetProps) {
  const theme = useTheme();
  const [draftIds, setDraftIds] = useState<string[] | null>(null);
  const currentDraft = draftIds ?? selectedIds;

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setDraftIds(null);
    }
    onOpenChange(nextOpen);
  };

  if (!open) {
    return null;
  }

  const toggleDraft = (id: string) => {
    const base = draftIds ?? [...selectedIds];
    if (base.includes(id)) {
      setDraftIds(base.filter((item) => item !== id));
      return;
    }
    if (base.length >= MAX_QUICK_CATEGORIZE_PER_FLOW) {
      return;
    }
    setDraftIds([...base, id]);
  };

  const handleSave = () => {
    setQuickCategorizeCategories(flow, currentDraft);
    setDraftIds(null);
    onOpenChange(false);
  };

  return (
    <Sheet
      modal
      open={open}
      onOpenChange={handleOpenChange}
      snapPoints={[75]}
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
      >
        <YStack flex={1} p="5" gap="4">
          <YStack gap="1">
            <Text
              fontFamily="heading"
              color="color"
              fontSize="7"
              fontWeight="700"
              testID="quick-cat-sheet-title"
            >
              {flow === "income"
                ? "Quick Income Categories"
                : "Quick Expense Categories"}
            </Text>
            <Text fontFamily="body" color="placeholder-color" fontSize="3">
              Select up to {MAX_QUICK_CATEGORIZE_PER_FLOW} categories for quick
              actions
            </Text>
          </YStack>

          <ScrollView
            flex={1}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ gap: 10, paddingBottom: 12 }}
          >
            {categories.map((cat) => {
              const selected = currentDraft.includes(cat.id);
              const iconOption = resolveCategoryIconOption(cat.icon_key);

              return (
                <Pressable
                  key={cat.id}
                  onPress={() => toggleDraft(cat.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  testID={`quick-cat-option-${cat.id}`}
                >
                  <XStack
                    items="center"
                    gap="3"
                    p="3"
                    rounded="4"
                    bg="background-hover"
                    borderWidth={selected ? 1.5 : 1}
                    borderColor={selected ? "color" : "border-color"}
                  >
                    <YStack
                      w="8"
                      h="8"
                      rounded="3"
                      bg="background-hover"
                      items="center"
                      justify="center"
                    >
                      <SymbolView
                        name={iconOption.icon}
                        size={16}
                        tintColor={theme.color?.val}
                      />
                    </YStack>
                    <Text
                      flex={1}
                      fontFamily="body"
                      color="color"
                      fontSize="4"
                      fontWeight="600"
                    >
                      {cat.name}
                    </Text>
                    <YStack
                      w="5"
                      h="5"
                      rounded={999}
                      bg={selected ? "accent-background" : "transparent"}
                      borderWidth={selected ? 0 : 1.5}
                      borderColor="placeholder-color"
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
                          tintColor={theme["accent-color"]?.val}
                        />
                      ) : null}
                    </YStack>
                  </XStack>
                </Pressable>
              );
            })}
          </ScrollView>

          <XStack gap="2.5">
            <Button
              flex={1}
              bg="transparent"
              borderColor="border-color"
              borderWidth={1}
              rounded="4"
              color="placeholder-color"
              onPress={() => handleOpenChange(false)}
              testID="quick-cat-cancel-button"
            >
              Cancel
            </Button>
            <Button
              flex={1}
              bg="accent-background"
              rounded="4"
              color="accent-color"
              fontWeight="700"
              onPress={handleSave}
              testID="quick-cat-save-button"
            >
              Save
            </Button>
          </XStack>
        </YStack>
      </Sheet.Container>
    </Sheet>
  );
}
