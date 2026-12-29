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
    backgroundElement: "#F0F0F3",
    backgroundSelected: "#E0E1E6",
    textSecondary: "#60646C",
  },
  dark: {
    text: "#ffffff",
    background: "#000000",
    backgroundElement: "#212225",
    backgroundSelected: "#2E3135",
    textSecondary: "#B0B4BA",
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

export const tokens: { color: Record<string, string> } = {
  color: {
    white: "#ffffff",
    black: "#000000",
    "shadow-4": "rgba(0, 0, 0, 0.18)",
    "base-light-50": "hsla(0, 0%, 100%, 1)",
    "base-light-100": "hsla(0, 0%, 96%, 1)",
    "base-light-200": "hsla(0, 0%, 92%, 1)",
    "base-light-300": "hsla(0, 0%, 87%, 1)",
    "base-light-400": "hsla(0, 0%, 82%, 1)",
    "base-light-500": "hsla(0, 0%, 73%, 1)",
    "base-light-600": "hsla(0, 0%, 64%, 1)",
    "base-light-700": "hsla(0, 0%, 54%, 1)",
    "base-light-800": "hsla(0, 0%, 45%, 1)",
    "base-light-900": "hsla(0, 0%, 8%, 1)",
    "base-light-950": "hsla(0, 0%, 0%, 1)",
    "base-dark-50": "hsla(0, 0%, 100%, 1)",
    "base-dark-100": "hsla(0, 0%, 94%, 1)",
    "base-dark-200": "hsla(0, 0%, 55%, 1)",
    "base-dark-300": "hsla(0, 0%, 47%, 1)",
    "base-dark-400": "hsla(0, 0%, 39%, 1)",
    "base-dark-500": "hsla(0, 0%, 30%, 1)",
    "base-dark-600": "hsla(0, 0%, 22%, 1)",
    "base-dark-700": "hsla(0, 0%, 16%, 1)",
    "base-dark-800": "hsla(0, 0%, 10%, 1)",
    "base-dark-900": "hsla(0, 0%, 5%, 1)",
    "base-dark-950": "hsla(0, 0%, 0%, 1)",
    "accent-light-50": "hsla(0, 0%, 8%, 1)",
    "accent-light-100": "hsla(0, 0%, 14%, 1)",
    "accent-light-200": "hsla(0, 0%, 19%, 1)",
    "accent-light-300": "hsla(0, 0%, 25%, 1)",
    "accent-light-400": "hsla(0, 0%, 31%, 1)",
    "accent-light-500": "hsla(0, 0%, 38%, 1)",
    "accent-light-600": "hsla(0, 0%, 44%, 1)",
    "accent-light-700": "hsla(0, 0%, 50%, 1)",
    "accent-light-800": "hsla(0, 0%, 88%, 1)",
    "accent-light-900": "hsla(0, 0%, 94%, 1)",
    "accent-light-950": "hsla(0, 0%, 100%, 1)",
    "accent-dark-50": "hsla(0, 0%, 0%, 1)",
    "accent-dark-100": "hsla(0, 0%, 6%, 1)",
    "accent-dark-200": "hsla(0, 0%, 12%, 1)",
    "accent-dark-300": "hsla(0, 0%, 50%, 1)",
    "accent-dark-400": "hsla(0, 0%, 56%, 1)",
    "accent-dark-500": "hsla(0, 0%, 63%, 1)",
    "accent-dark-600": "hsla(0, 0%, 69%, 1)",
    "accent-dark-700": "hsla(0, 0%, 75%, 1)",
    "accent-dark-800": "hsla(0, 0%, 81%, 1)",
    "accent-dark-900": "hsla(0, 0%, 86%, 1)",
    "accent-dark-950": "hsla(0, 0%, 92%, 1)",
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
  };
}

export const themes = createThemes(tokens, tree, { getTheme });
export type Themes = typeof themes;
