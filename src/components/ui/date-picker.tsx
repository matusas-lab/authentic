import { useDatePicker } from "@rehookify/datepicker";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable } from "react-native";
import {
  Button,
  Input,
  Sheet,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";
import {
  formatIsoDateString,
  parseIsoDateString,
} from "@/utils/date_formatter";

export interface TamaguiDatePickerProps {
  readonly mode?: "date" | "datetime";
  readonly value: string;
  readonly onChange: (nextValue: string) => void;
  readonly onBlur?: () => void;
  readonly placeholder?: string;
  readonly hasError?: boolean;
  readonly allowClear?: boolean;
  readonly accentColor?: "accent-background" | "red" | "green-500";
  readonly accessibilityLabel?: string;
  readonly testID?: string;
  readonly flex?: number;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function formatDateTimeTriggerLabel(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "Select date & time";
  }
  const day = date.getDate();
  const month = MONTH_NAMES[date.getMonth()] ?? "";
  const year = date.getFullYear();
  const rawHours = date.getHours();
  const period = rawHours >= 12 ? "PM" : "AM";
  const hours12 = rawHours % 12 || 12;
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${day} ${month} ${year} at ${hours12}:${minutes} ${period}`;
}

function formatTimeOnly(date: Date): string {
  const rawHours = date.getHours();
  const period = rawHours >= 12 ? "PM" : "AM";
  const hours12 = rawHours % 12 || 12;
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours12}:${minutes} ${period}`;
}

export function TamaguiDatePicker({
  mode = "date",
  value,
  onChange,
  onBlur,
  placeholder = "YYYY-MM-DD",
  hasError = false,
  allowClear = false,
  accentColor = "accent-background",
  accessibilityLabel,
  testID,
  flex,
}: TamaguiDatePickerProps) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);

  const resolvedDate =
    mode === "datetime"
      ? (() => {
          const parsed = new Date(value);
          return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
        })()
      : parseIsoDateString(value);

  const [offsetDate, setOffsetDate] = useState<Date>(
    () => resolvedDate ?? new Date(),
  );

  const selectedDates = resolvedDate ? [resolvedDate] : [];

  const handleDatesChange = (nextDates: Date[]) => {
    const picked = nextDates[0];
    if (!picked) return;

    if (mode === "datetime") {
      const base = resolvedDate ?? new Date();
      const next = new Date(
        picked.getFullYear(),
        picked.getMonth(),
        picked.getDate(),
        base.getHours(),
        base.getMinutes(),
        0,
        0,
      );
      onChange(next.toISOString());
      return;
    }

    onChange(formatIsoDateString(picked));
    setOpen(false);
  };

  const {
    data: { calendars, weekDays },
    propGetters: { dayButton, addOffset, subtractOffset, setOffset },
  } = useDatePicker({
    selectedDates,
    onDatesChange: handleDatesChange,
    offsetDate,
    onOffsetChange: setOffsetDate,
    dates: { mode: "single" },
    calendar: { startDay: 0 },
  });

  const calendar = calendars[0];
  const selectedTextColor =
    accentColor === "accent-background" ? "accent-color" : "white";

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setOffsetDate(resolvedDate ?? new Date());
    }
    setOpen(nextOpen);
  };

  const handleAdjustTime = (deltaMinutes: number | null) => {
    if (mode !== "datetime") return;
    const next =
      deltaMinutes === null
        ? new Date()
        : new Date((resolvedDate ?? new Date()).getTime() + deltaMinutes * 60_000);
    setOffsetDate(next);
    onChange(next.toISOString());
  };

  const prevMonthProps = subtractOffset({ months: 1 });
  const nextMonthProps = addOffset({ months: 1 });
  const setTodayOffsetProps = setOffset(new Date());

  return (
    <>
      {mode === "datetime" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? "Select date and time"}
          testID={testID}
          onPress={() => handleOpenChange(true)}
        >
          <XStack
            bg="background-hover"
            borderColor={hasError ? "red" : "border-color"}
            borderWidth={1}
            rounded={12}
            px={14}
            py={14}
            justify="center"
            items="center"
            gap={8}
          >
            <SymbolView
              name={{
                ios: "calendar",
                android: "calendar_today",
                web: "calendar_today",
              }}
              size={16}
              tintColor={theme["placeholder-color"]?.val}
            />
            <Text color="color" fontSize={14} fontWeight="600">
              {formatDateTimeTriggerLabel(value)}
            </Text>
          </XStack>
        </Pressable>
      ) : (
        <XStack
          flex={flex}
          bg="background-hover"
          borderColor={hasError ? "red" : "border-color"}
          borderWidth={1}
          rounded={12}
          items="center"
          pr={8}
        >
          <Input
            flex={1}
            bg="transparent"
            borderWidth={0}
            color="color"
            placeholder={placeholder}
            placeholderTextColor="placeholder-color"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            testID={testID}
            accessibilityLabel={accessibilityLabel}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open calendar for ${placeholder}`}
            hitSlop={8}
            onPress={() => handleOpenChange(true)}
          >
            <SymbolView
              name={{
                ios: "calendar",
                android: "calendar_today",
                web: "calendar_today",
              }}
              size={18}
              tintColor={theme["placeholder-color"]?.val}
            />
          </Pressable>
        </XStack>
      )}

      {open && calendar ? (
        <Sheet
          modal
          open={open}
          onOpenChange={handleOpenChange}
          snapPointsMode="fit"
          dismissOnSnapToBottom
        >
          <Sheet.Overlay bg="background" />
          <Sheet.Handle bg="placeholder-color" />
          <Sheet.Container
            bg="background-hover"
            borderTopLeftRadius={20}
            borderTopRightRadius={20}
            p={20}
          >
            <Sheet.Background bg="background-hover" />

            <YStack gap={12} w="100%" maxW={340} self="center">
              {/* Month / Year Header */}
              <XStack justify="space-between" items="center">
                <Button
                  size="sm"
                  circular
                  bg="background-hover"
                  borderColor="border-color"
                  borderWidth={1}
                  accessibilityLabel="Previous month"
                  onPress={() => prevMonthProps.onClick?.(undefined as never)}
                >
                  <SymbolView
                    name={{
                      ios: "chevron.left",
                      android: "chevron_left",
                      web: "chevron_left",
                    }}
                    size={14}
                    tintColor={theme.color?.val}
                  />
                </Button>

                <Text color="color" fontSize={15} fontWeight="700">
                  {calendar.month} {calendar.year}
                </Text>

                <Button
                  size="sm"
                  circular
                  bg="background-hover"
                  borderColor="border-color"
                  borderWidth={1}
                  accessibilityLabel="Next month"
                  onPress={() => nextMonthProps.onClick?.(undefined as never)}
                >
                  <SymbolView
                    name={{
                      ios: "chevron.right",
                      android: "chevron_right",
                      web: "chevron_right",
                    }}
                    size={14}
                    tintColor={theme.color?.val}
                  />
                </Button>
              </XStack>

              {/* Weekday Labels */}
              <XStack>
                {weekDays.map((day) => (
                  <YStack key={day} flex={1} items="center" py={4}>
                    <Text color="placeholder-color" fontSize={11} fontWeight="700">
                      {day}
                    </Text>
                  </YStack>
                ))}
              </XStack>

              {/* Calendar Day Grid */}
              <YStack gap={4}>
                {Array.from(
                  { length: Math.ceil(calendar.days.length / 7) },
                  (_, weekIndex) => (
                    <XStack key={weekIndex} gap={4}>
                      {calendar.days
                        .slice(weekIndex * 7, weekIndex * 7 + 7)
                        .map((dpDay) => {
                          const isoDate = formatIsoDateString(dpDay.$date);
                          const btnProps = dayButton(dpDay);
                          return (
                            <Pressable
                              key={isoDate}
                              style={{ flex: 1 }}
                              accessibilityRole="button"
                              accessibilityLabel={`Select date ${isoDate}`}
                              accessibilityState={{
                                selected: dpDay.selected,
                                disabled: dpDay.disabled,
                              }}
                              disabled={dpDay.disabled}
                              onPress={() => btnProps.onClick?.(undefined as never)}
                            >
                              <YStack
                                h={36}
                                rounded={8}
                                items="center"
                                justify="center"
                                bg={dpDay.selected ? accentColor : "transparent"}
                                borderWidth={
                                  dpDay.now && !dpDay.selected ? 1 : 0
                                }
                                borderColor="border-color"
                              >
                                <Text
                                  color={
                                    dpDay.selected
                                      ? selectedTextColor
                                      : dpDay.inCurrentMonth
                                        ? "color"
                                        : "placeholder-color"
                                  }
                                  fontSize={13}
                                  fontWeight={
                                    dpDay.selected || dpDay.now ? "700" : "500"
                                  }
                                >
                                  {dpDay.day}
                                </Text>
                              </YStack>
                            </Pressable>
                          );
                        })}
                    </XStack>
                  ),
                )}
              </YStack>

              {/* Optional Time Controls for datetime mode */}
              {mode === "datetime" ? (
                <YStack
                  gap={8}
                  pt={8}
                  borderTopWidth={1}
                  borderColor="border-color"
                >
                  <XStack justify="space-between" items="center">
                    <Text color="placeholder-color" fontSize={12} fontWeight="600">
                      Time
                    </Text>
                    <Text color="color" fontSize={14} fontWeight="700">
                      {formatTimeOnly(resolvedDate ?? new Date())}
                    </Text>
                  </XStack>
                  <XStack gap={6} justify="space-between">
                    {[
                      { label: "-1h", mins: -60 },
                      { label: "-15m", mins: -15 },
                      { label: "Now", mins: null },
                      { label: "+15m", mins: 15 },
                      { label: "+1h", mins: 60 },
                    ].map((item) => (
                      <Button
                        key={item.label}
                        flex={1}
                        size="xs"
                        bg="background-hover"
                        borderColor="border-color"
                        borderWidth={1}
                        rounded={8}
                        onPress={() => handleAdjustTime(item.mins)}
                      >
                        <Text color="color" fontSize={11} fontWeight="600">
                          {item.label}
                        </Text>
                      </Button>
                    ))}
                  </XStack>
                </YStack>
              ) : null}

              {/* Footer */}
              <XStack gap={8} pt={4}>
                <Button
                  flex={1}
                  size="sm"
                  bg="background-hover"
                  borderColor="border-color"
                  borderWidth={1}
                  rounded={10}
                  onPress={() => {
                    const now = new Date();
                    setTodayOffsetProps.onClick?.(undefined as never);
                    if (mode === "datetime") {
                      onChange(now.toISOString());
                    } else {
                      onChange(formatIsoDateString(now));
                      setOpen(false);
                    }
                  }}
                >
                  <Text color="color" fontSize={12} fontWeight="600">
                    Today
                  </Text>
                </Button>

                {allowClear && mode === "date" ? (
                  <Button
                    flex={1}
                    size="sm"
                    bg="background-hover"
                    borderColor="border-color"
                    borderWidth={1}
                    rounded={10}
                    onPress={() => {
                      onChange("");
                      setOpen(false);
                    }}
                  >
                    <Text color="placeholder-color" fontSize={12} fontWeight="600">
                      Clear
                    </Text>
                  </Button>
                ) : null}

                {mode === "datetime" ? (
                  <Button
                    flex={1}
                    size="sm"
                    bg={accentColor}
                    rounded={10}
                    onPress={() => setOpen(false)}
                  >
                    <Text
                      color={selectedTextColor}
                      fontSize={12}
                      fontWeight="700"
                    >
                      Done
                    </Text>
                  </Button>
                ) : null}
              </XStack>
            </YStack>
          </Sheet.Container>
        </Sheet>
      ) : null}
    </>
  );
}
