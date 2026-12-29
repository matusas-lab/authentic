import { useState } from "react";
import { Pressable } from "react-native";
import { Button, Sheet, Text, XStack, YStack } from "tamagui";

import {
  type AppCalendarMode,
  setCalendarMode,
} from "@/providers/business_provider";
import { formatCalendarDate } from "@/utils/date_formatter";

export interface CalendarPickerSheetProps {
  readonly open: boolean;
  readonly currentMode: AppCalendarMode;
  readonly onOpenChange: (open: boolean) => void;
}

const CALENDAR_OPTIONS: readonly {
  readonly value: AppCalendarMode;
  readonly label: string;
}[] = [
  { value: "gc", label: "Gregorian Calendar (GC)" },
  { value: "ec", label: "Ethiopian Calendar (EC)" },
];

export function CalendarPickerSheet({
  open,
  currentMode,
  onOpenChange,
}: CalendarPickerSheetProps) {
  const [draftMode, setDraftMode] = useState<AppCalendarMode | null>(null);
  const selectedMode = draftMode ?? currentMode;

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      setDraftMode(null);
    }
    onOpenChange(nextOpen);
  };

  const handleApply = () => {
    setCalendarMode(selectedMode);
    setDraftMode(null);
    onOpenChange(false);
  };

  if (!open) {
    return null;
  }

  const todayPreview = formatCalendarDate(new Date(), selectedMode);

  return (
    <Sheet
      modal
      open={open}
      onOpenChange={handleClose}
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
      >
        <YStack p="5" gap="4">
          <Text
            fontFamily="heading"
            color="color"
            fontSize="8"
            fontWeight="700"
            testID="calendar-sheet-title"
          >
            Calendar
          </Text>

          <YStack gap="3" accessibilityRole="radiogroup">
            {CALENDAR_OPTIONS.map((option) => {
              const checked = selectedMode === option.value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked }}
                  accessibilityLabel={option.label}
                  testID={`calendar-option-${option.value}`}
                  onPress={() => setDraftMode(option.value)}
                >
                  <XStack items="center" gap="3" py="1.5">
                    <YStack
                      w="5"
                      h="5"
                      rounded={999}
                      borderWidth={2}
                      borderColor={checked ? "accent-background" : "placeholder-color"}
                      items="center"
                      justify="center"
                    >
                      {checked ? (
                        <YStack
                          w="2.5"
                          h="2.5"
                          rounded={999}
                          bg="accent-background"
                        />
                      ) : null}
                    </YStack>
                    <Text
                      fontFamily="body"
                      color="color"
                      fontSize="6"
                      fontWeight="700"
                    >
                      {option.label}
                    </Text>
                  </XStack>
                </Pressable>
              );
            })}
          </YStack>

          <Text fontFamily="body" color="placeholder-color" fontSize="2">
            Preview: {todayPreview}
          </Text>

          <XStack gap="2.5" pt="1">
            <Button
              flex={1}
              bg="transparent"
              borderColor="border-color"
              borderWidth={1}
              rounded="4"
              color="placeholder-color"
              fontFamily="body"
              fontSize="4"
              fontWeight="600"
              testID="calendar-cancel-button"
              onPress={() => handleClose(false)}
            >
              Cancel
            </Button>
            <Button
              flex={1}
              bg="accent-background"
              rounded="4"
              color="accent-color"
              fontFamily="body"
              fontSize="4"
              fontWeight="700"
              testID="calendar-apply-button"
              onPress={handleApply}
            >
              Apply
            </Button>
          </XStack>
        </YStack>
      </Sheet.Container>
    </Sheet>
  );
}
