import { View } from "react-native";

export const BRAND_MARK_COLORS = {
  sage: "#c6c596",
  red: "#ea362a",
  green: "#1b4d3e",
} as const;

const COLORS = {
  cream: "#C6C596",
  green: "#1B4D3E",
  red: "#EA362A",
} as const;

type AuthenticLogoProps = {
  size?: number;
};

const logoGrid = [
  [COLORS.cream, COLORS.cream, null, null],
  [COLORS.green, null, COLORS.red, null],
  [COLORS.green, COLORS.cream, COLORS.red, COLORS.red],
  [COLORS.green, null, null, COLORS.red],
] as const;

export function AuthenticBrandLogo({ size = 40 }: AuthenticLogoProps) {
  const cellSize = size / 4;

  return (
    <View
      testID="authentic-brand-logo"
      accessibilityRole="image"
      accessibilityLabel="Authentic Brand logo"
      style={{
        width: size,
        height: size,
        overflow: "hidden",
      }}
    >
      {logoGrid.map((row, rowIndex) => (
        <View key={rowIndex} style={{ flexDirection: "row" }}>
          {row.map((color, colIndex) => (
            <View
              key={colIndex}
              style={{
                width: cellSize,
                height: cellSize,
                backgroundColor: color ?? "transparent",
              }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}
