import { BIRR_CURRENCY_LOGO } from "@/constants/bank_logos";
import {
  formatCompactCurrencyDelta,
  formatCurrencyAmount,
} from "@/utils/formatters";
import { Image } from "expo-image";
import { Text, type TextProps, XStack, useTheme } from "tamagui";

export function EtbCurrencyLogo({
  size = 16,
  tintColor,
  testID = "etb-currency-logo",
}: {
  readonly size?: number;
  readonly tintColor?: string;
  readonly testID?: string;
}) {
  const theme = useTheme();
  const resolvedTint = tintColor ?? theme?.color?.val;

  return (
    <Image
      testID={testID}
      source={BIRR_CURRENCY_LOGO}
      style={{
        width: Math.round(size * (207 / 217)),
        height: size,
      }}
      tintColor={resolvedTint}
      contentFit="contain"
    />
  );
}

export interface EtbAmountProps {
  readonly amount?: number;
  readonly prefix?: string;
  readonly masked?: boolean;
  readonly compact?: boolean;
  readonly logoSize?: number;
  readonly color?: TextProps["color"];
  readonly fontSize?: TextProps["fontSize"];
  readonly fontWeight?: TextProps["fontWeight"];
  readonly fontFamily?: TextProps["fontFamily"];
  readonly letterSpacing?: TextProps["letterSpacing"];
}

function resolveTintColor(
  theme: ReturnType<typeof useTheme>,
  color: TextProps["color"],
): string | undefined {
  if (typeof color === "string" && color in theme) {
    const val = (theme as Record<string, { val?: string } | undefined>)[color]
      ?.val;
    if (val) return val;
  }
  return theme?.color?.val;
}

export function EtbAmount({
  amount = 0,
  prefix,
  masked = false,
  compact = false,
  logoSize = 14,
  color = "color",
  fontSize,
  fontWeight,
  fontFamily,
  letterSpacing,
}: EtbAmountProps) {
  const theme = useTheme();
  const tintColor = resolveTintColor(theme, color);
  const numericText = masked
    ? "***"
    : compact
      ? formatCompactCurrencyDelta(amount)
      : formatCurrencyAmount(amount);

  return (
    <XStack items="center" justify="center" flexDirection="row" gap={3}>
      {prefix ? (
        <Text
          color={color}
          fontSize={fontSize}
          fontWeight={fontWeight}
          fontFamily={fontFamily}
          letterSpacing={letterSpacing}
        >
          {prefix}
        </Text>
      ) : null}
      <EtbCurrencyLogo size={logoSize} tintColor={tintColor} />
      <Text
        color={color}
        fontSize={fontSize}
        fontWeight={fontWeight}
        fontFamily={fontFamily}
        letterSpacing={letterSpacing}
        self="center"
        style={{
          paddingHorizontal: 0,
          includeFontPadding: false,
          textAlignVertical: "center",
        }}
      >
        {numericText}
      </Text>
    </XStack>
  );
}
