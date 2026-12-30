// /**
//  * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
//  * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
//  */

import {
  createThemes,
  fromShades,
  levels,
  raise,
  ramp,
  type GetThemeContext,
  type ThemeDefinitionContext,
} from "@tamagui/themes/builder";
import { Platform } from "react-native";

export const Colors = {
  light: {
    text: "#000000",
    background: "#ffffff",
    backgroundElement: "#f4f4f5",
    backgroundSelected: "#e4e4e7",
    textSecondary: "#71717a",
  },
  dark: {
    text: "#ffffff",
    background: "#000000",
    backgroundElement: "#141417",
    backgroundSelected: "#27272a",
    textSecondary: "#a1a1aa",
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: "system-ui",
    serif: "ui-serif",
    rounded: "ui-rounded",
    mono: "ui-monospace",
  },
  default: {
    sans: "normal",
    serif: "serif",
    rounded: "normal",
    mono: "monospace",
  },
  web: {
    sans: "var(--font-display)",
    serif: "var(--font-serif)",
    rounded: "var(--font-rounded)",
    mono: "var(--font-mono)",
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;

export const BrandColors = {
  cream: "#C6C596",
  green: "#1B4D3E",
  red: "#EA362A",
} as const;

export const tokens: { color: Record<string, string> } = {
  color: {
    white: "#ffffff",
    black: "#000000",
    cream: BrandColors.cream,
    green: BrandColors.green,
    "green-500": BrandColors.green,
    red: BrandColors.red,
    "shadow-4": "rgba(0, 0, 0, 0.18)",
    "base-light-50": "#ffffff",
    "base-light-100": "#f4f4f5",
    "base-light-200": "#e4e4e7",
    "base-light-300": "#d4d4d8",
    "base-light-400": "#a1a1aa",
    "base-light-500": "#71717a",
    "base-light-600": "#52525b",
    "base-light-700": "#3f3f46",
    "base-light-800": "#27272a",
    "base-light-900": "#18181b",
    "base-light-950": "#000000",
    "base-dark-50": "#ffffff",
    "base-dark-100": "#f4f4f5",
    "base-dark-200": "#e4e4e7",
    "base-dark-300": "#d4d4d8",
    "base-dark-400": "#a1a1aa",
    "base-dark-500": "#a1a1aa",
    "base-dark-600": "#71717a",
    "base-dark-700": "#3f3f46",
    "base-dark-800": "#27272a",
    "base-dark-900": "#141417",
    "base-dark-950": "#000000",
    "accent-light-50": "#000000",
    "accent-light-100": "#26261a",
    "accent-light-200": "#403f2c",
    "accent-light-300": "#5c5b40",
    "accent-light-400": "#7a7957",
    "accent-light-500": "#9e9d73",
    "accent-light-600": "#c6c596",
    "accent-light-700": "#d1d0a7",
    "accent-light-800": "#e2e1c5",
    "accent-light-900": "#efefdf",
    "accent-light-950": "#fafaf4",
    "accent-dark-50": "#000000",
    "accent-dark-100": "#191911",
    "accent-dark-200": "#26261a",
    "accent-dark-300": "#4c4c36",
    "accent-dark-400": "#666549",
    "accent-dark-500": "#807f5c",
    "accent-dark-600": "#999870",
    "accent-dark-700": "#b0af83",
    "accent-dark-800": "#bcb98d",
    "accent-dark-900": "#d1d0a7",
    "accent-dark-950": "#c6c596",
  },
};

const light = {
  background: 50,
  "background-hover": 100,
  "background-press": 50,
  "background-focus": 100,
  "background-active": "white",
  "border-color": 200,
  "border-color-hover": 300,
  "border-color-press": 200,
  "border-color-focus": 300,
  color: 950,
  "color-hover": 950,
  "color-press": 950,
  "color-focus": 950,
  "placeholder-color": 500,
  "outline-color": 400,
  "shadow-color": "shadow-4",
  "accent-background": "accent-light-600",
  "accent-color": "accent-light-50",
} as const;
const dark = {
  background: 950,
  "background-hover": 900,
  "background-press": 950,
  "background-focus": 900,
  "background-active": 900,
  "border-color": 800,
  "border-color-hover": 700,
  "border-color-press": 800,
  "border-color-focus": 700,
  color: 50,
  "color-hover": 50,
  "color-press": 50,
  "color-focus": 50,
  "placeholder-color": 500,
  "outline-color": 400,
  "shadow-color": "shadow-4",
  "accent-background": "accent-dark-950",
  "accent-color": "accent-dark-50",
} as const;

export const scales = {
  light: {
    1: light,
    2: raise(light, 1),
    3: raise(light, 2),
    4: raise(light, 3),
  },
  dark: {
    1: dark,
    2: raise(dark, -1),
    3: raise(dark, -2),
    4: raise(dark, -3),
  },
} as const;

type Recipe = {
  scheme: "light" | "dark";
  palette: "base-light" | "base-dark" | "accent-light" | "accent-dark";
  level?: 1 | 2 | 3 | 4;
};

export const tree = {
  light: { scheme: "light", palette: "base-light" },
  dark: { scheme: "dark", palette: "base-dark" },
  children: {
    ...levels(),
    accent: ({ parent }: ThemeDefinitionContext) => ({
      palette: parent.scheme === "dark" ? "accent-dark" : "accent-light",
      level: 1,
      children: levels(),
    }),
    inverse: ({ parent }: ThemeDefinitionContext) => {
      const scheme = parent.scheme === "light" ? "dark" : "light";
      return {
        scheme,
        palette: scheme === "dark" ? "base-dark" : "base-light",
        level: 1,
        children: levels(),
      };
    },
  },
} as const;

export function getTheme({ recipe }: GetThemeContext<typeof tokens, Recipe>) {
  const scale = scales[recipe.scheme][recipe.level ?? 1];
  return {
    ...ramp(recipe.palette, recipe.scheme, scale),
    ...fromShades(recipe.palette, scale),
    red: BrandColors.red,
    green: BrandColors.green,
    "green-500": BrandColors.green,
    cream: BrandColors.cream,
  };
}

export const themes = createThemes(tokens, tree, { getTheme });
export type Themes = typeof themes;
