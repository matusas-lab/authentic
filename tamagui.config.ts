// import { animations } from "@tamagui/config/animations-rn";
// import { defaultConfig } from "@tamagui/config/v6";
// import { createFont, createTamagui, createTokens, isWeb } from "tamagui";

// const fontSize = {
//   ...defaultConfig.fonts.body.size,
//   1: 11,
//   2: 12,
//   3: 13,
//   4: 14,
//   5: 15,
//   6: 16,
//   7: 18,
//   8: 20,
//   9: 24,
//   10: 30,
// };

// const lineHeight = {
//   ...defaultConfig.fonts.body.lineHeight,
//   1: 16,
//   2: 18,
//   3: 19,
//   4: 20,
//   5: 22,
//   6: 24,
//   7: 26,
//   8: 28,
//   9: 32,
//   10: 36,
//   12: 36,
// };

// const weight = {
//   1: "400",
//   2: "400",
//   3: "500",
//   4: "500",
//   5: "600",
//   6: "600",
//   7: "700",
//   8: "700",
//   9: "800",
//   10: "800",
// } as const;

// const letterSpacing = {
//   1: 0.4,
//   2: 0.2,
//   3: 0,
//   4: 0,
//   5: 0,
//   6: -0.2,
//   7: -0.3,
//   8: -0.4,
//   9: -0.5,
//   10: -0.6,
// } as const;

// const interFace = {
//   400: { normal: "Inter_400Regular" },
//   500: { normal: "Inter_500Medium" },
//   600: { normal: "Inter_600SemiBold" },
//   700: { normal: "Inter_700Bold" },
//   800: { normal: "Inter_800ExtraBold" },
// } as const;

// const bodyFont = createFont({
//   family: isWeb ? "Inter, Helvetica, Arial, sans-serif" : "Inter_400Regular",
//   size: fontSize,
//   lineHeight,
//   weight,
//   letterSpacing,
//   face: interFace,
// });

// const headingFont = createFont({
//   family: isWeb ? "Inter, Helvetica, Arial, sans-serif" : "Inter_400Regular",
//   size: fontSize,
//   lineHeight,
//   weight,
//   letterSpacing,
//   face: interFace,
// });

// const size = {
//   ...defaultConfig.tokens.size,
//   0: 0,
//   1: 4,
//   2: 8,
//   3: 12,
//   4: 16,
//   5: 20,
//   6: 24,
//   7: 32,
//   8: 38,
//   9: 46,
//   10: 56,
// };

// const space = {
//   ...defaultConfig.tokens.space,
//   0: 0,
//   1: 4,
//   2: 8,
//   3: 12,
//   4: 16,
//   5: 20,
//   6: 24,
//   7: 32,
//   "-1": -4,
//   "-2": -8,
// };

// const radius = {
//   ...defaultConfig.tokens.radius,
//   0: 0,
//   1: 4,
//   2: 8,
//   3: 10,
//   4: 12,
//   5: 14,
//   6: 16,
//   7: 20,
//   pill: 999,
// };

// export const tokens = createTokens({
//   ...defaultConfig.tokens,
//   size,
//   space,
//   radius,
//   zIndex: {
//     0: 0,
//     1: 100,
//     2: 200,
//     modal: 1000,
//   },
//   color: {
//     ...defaultConfig.tokens.color,
//     white: "#FFFFFF",
//     black: "#000000",
//     charcoal: "#111315",
//     surfaceDark: "#191C20",
//     sheetDark: "#1B1E22",
//     borderDark: "#2A2E35",
//     textLight: "#F1F3F5",
//     textSecondaryDark: "#8E95A0",
//     textMutedDark: "#5A616B",
//     ctaDark: "#E5E7EB",
//     iconBadgeDark: "#252930",
//     slateLight: "#F8FAFC",
//     surfaceHoverLight: "#F1F5F9",
//     borderLight: "#E2E8F0",
//     textDark: "#0F172A",
//     textSecondaryLight: "#475569",
//     textMutedLight: "#94A3B8",
//     greenDark: "#22C55E",
//     greenLight: "#16A34A",
//     redDark: "#EF4444",
//     redLight: "#DC2626",
//   },
// });

// const authenticThemes = {
//   ...defaultConfig.themes,
//   dark: {
//     ...defaultConfig.themes.dark,
//     background: tokens.color.charcoal,
//     backgroundHover: tokens.color.surfaceDark,
//     backgroundPress: tokens.color.sheetDark,
//     backgroundFocus: tokens.color.surfaceDark,
//     color: tokens.color.textLight,
//     colorHover: tokens.color.textLight,
//     colorPress: tokens.color.ctaDark,
//     colorFocus: tokens.color.textLight,
//     borderColor: tokens.color.borderDark,
//     borderColorHover: "#3A404A",
//     borderColorFocus: tokens.color.ctaDark,
//     surface: tokens.color.surfaceDark,
//     sheetSurface: tokens.color.sheetDark,
//     sheetOverlay: "rgba(0, 0, 0, 0.65)",
//     textSecondary: tokens.color.textSecondaryDark,
//     textMuted: tokens.color.textMutedDark,
//     ctaLight: tokens.color.ctaDark,
//     ctaLightText: tokens.color.charcoal,
//     income: tokens.color.greenDark,
//     incomeBadgeBg: "rgba(34, 197, 94, 0.14)",
//     expense: tokens.color.redDark,
//     expenseText: tokens.color.white,
//     expenseBadgeBg: "rgba(239, 68, 68, 0.14)",
//     info: "#60A5FA",
//     infoBadgeBg: "rgba(96, 165, 250, 0.14)",
//     warning: "#FBBF24",
//     warningBadgeBg: "rgba(251, 191, 36, 0.14)",
//     activeToggle: tokens.color.ctaDark,
//     iconBadgeBg: tokens.color.iconBadgeDark,
//   },
//   light: {
//     ...defaultConfig.themes.light,
//     background: tokens.color.slateLight,
//     backgroundHover: tokens.color.surfaceHoverLight,
//     backgroundPress: tokens.color.borderLight,
//     backgroundFocus: tokens.color.surfaceHoverLight,
//     color: tokens.color.textDark,
//     colorHover: tokens.color.textDark,
//     colorPress: "#1E293B",
//     colorFocus: tokens.color.textDark,
//     borderColor: tokens.color.borderLight,
//     borderColorHover: "#CBD5E1",
//     borderColorFocus: tokens.color.textDark,
//     surface: tokens.color.white,
//     sheetSurface: tokens.color.white,
//     sheetOverlay: "rgba(15, 23, 42, 0.45)",
//     textSecondary: tokens.color.textSecondaryLight,
//     textMuted: tokens.color.textMutedLight,
//     ctaLight: tokens.color.charcoal,
//     ctaLightText: tokens.color.slateLight,
//     income: tokens.color.greenLight,
//     incomeBadgeBg: "rgba(22, 163, 74, 0.12)",
//     expense: tokens.color.redLight,
//     expenseText: tokens.color.white,
//     expenseBadgeBg: "rgba(220, 38, 38, 0.12)",
//     info: "#2563EB",
//     infoBadgeBg: "rgba(37, 99, 235, 0.12)",
//     warning: "#D97706",
//     warningBadgeBg: "rgba(217, 119, 6, 0.12)",
//     activeToggle: tokens.color.charcoal,
//     iconBadgeBg: tokens.color.borderLight,
//   },
// };

// export const config = createTamagui({
//   ...defaultConfig,
//   animations,
//   fonts: {
//     ...defaultConfig.fonts,
//     heading: headingFont,
//     body: bodyFont,
//   },
//   tokens,
//   themes: authenticThemes,
//   media: {
//     ...defaultConfig.media,
//     sm: { maxWidth: 860 },
//     gtSm: { minWidth: 860 + 1 },
//     short: { maxHeight: 820 },
//     hoverable: { hover: "hover" },
//     touchable: { pointer: "coarse" },
//   },
//   shorthands: defaultConfig.shorthands,
//   settings: {
//     ...defaultConfig.settings,
//     disableSSR: true,
//   },
// });

// export type AppConfig = typeof config;

// declare module "tamagui" {
//   interface TamaguiCustomConfig extends AppConfig {}

//   interface TypeOverride {
//     groupNames(): "card" | "header" | "sheet";
//   }
// }

// export default config;

import { animations } from "@tamagui/config/animations-rn";
import { defaultConfig } from "@tamagui/config/v6";
import { createTamagui } from "tamagui";
import { BrandColors, themes } from "./src/constants/theme";

export const config = createTamagui({
  ...defaultConfig,
  animations,
  tokens: {
    ...defaultConfig.tokens,
    color: {
      ...defaultConfig.tokens.color,
      cream: BrandColors.cream,
      green: BrandColors.green,
      "green-500": BrandColors.green,
      red: BrandColors.red,
    },
  },
  themes,
});

export type AppConfig = typeof config;

declare module "tamagui" {
  interface TamaguiCustomConfig extends AppConfig {}
}

export default config;
