---
name: tamagui
description: "Use when building or updating any UI, screens, sheets, cards, forms, themes, or styling with Tamagui (tamagui ^3.3.3 + @tamagui/config/v6) in this Expo / React Native project."
---

# Tamagui UI Skill & Reference Guide

This skill provides project-specific rules and the local Tamagui `llms.txt` reference for building Authentic's UI with **Tamagui** (`tamagui` `^3.3.3`, `@tamagui/config/v6`) in Expo SDK 57 / React Native.

---

## 1. Local `llms.txt` Reference (Read Before Guessing APIs)

Full Tamagui API & component documentation lives in:
- [references/llms.txt](references/llms.txt)

Because `llms.txt` is large, **locate before reading**:
1. Search for the component, hook, or styling topic using `git grep -n` or `grep -n` on `.agents/skills/tamagui/references/llms.txt` (e.g. `grep -n "## ui/sheet" .agents/skills/tamagui/references/llms.txt` or `grep -n "Sheet" .agents/skills/tamagui/references/llms.txt`).
2. Read only the relevant slice with `StartLine` / `EndLine`.

---

## 2. Authentic Project Setup & Rules

1. **Config & Provider (`https://tamagui.dev/docs/core/configuration`):**
   - Theme config is defined in [tamagui.config.ts](../../../tamagui.config.ts) (`createTamagui` extending `defaultConfig` from `@tamagui/config/v6` with `animations` from `@tamagui/config/animations-rn`) and [src/constants/theme.ts](../../../src/constants/theme.ts) (`@tamagui/themes/builder`). Read those two files as the single source of truth for valid theme keys and shorthands (`onlyAllowShorthands` is active via `@tamagui/config/v6`).
   - `TamaguiProvider` and the root `<Theme name={themeName}>` are mounted **once** at the root in [src/app/_layout.tsx](../../../src/app/_layout.tsx) driven by `themeMode$` + `useColorScheme()`. Do **not** wrap child screens in redundant `<Theme>` components unless intentionally overriding a localized subtree.
2. **Official Tamagui Theming Over Hardcoded Hexes:**
   - **Never** pass hardcoded dark hexes (or static hexes) to Tamagui component props (`bg`, `color`, `borderColor`, etc.) when building or updating components. Both semantic theme keys from [src/constants/theme.ts](../../../src/constants/theme.ts) (`background`, `background-hover`, `background-active`, `border-color`, `color`, `placeholder-color`, `accent-background`, `accent-color`, plus `@tamagui/config/v6` palette tokens like `green-500`, `red`, `white`, `orange`, `blue`) and config tokens (`fontFamily="body"` / `"heading"`, `fontSize="1"`..`"10"`, `p="4"`, `gap="3"`, `rounded="4"`) use **bare names without `$`**.
   - For non-Tamagui React Native components/props (`SafeAreaView` `style.backgroundColor`, `SymbolView` `tintColor`, `ActivityIndicator` `color`), call `const theme = useTheme()` from `tamagui` and read `theme[<token>]?.val` (e.g., `theme.background?.val`, `theme.color?.val`, `theme["placeholder-color"]?.val`).
   - Always check [docs/design-reference/README.md](../../../docs/design-reference/README.md) and the matching screenshots in `docs/design-reference/screenshots/` for layout, hierarchy, and visual parity.
3. **Primitives & Layout:**
   - Prefer Tamagui primitives (`YStack`, `XStack`, `ZStack`, `View`, `Text`, `Paragraph`, `Card`, `Sheet`, `Button`, `Input`, `Switch`, `Checkbox`, `Separator`, `ScrollView`) over raw React Native `StyleSheet` boilerplate.
   - Use `styled()` with `variants` (`as const`) for reusable design-system components.
4. **Reactivity with Legend-State v2:**
   - Wrap UI components that read Legend-State observables in `observer()` from `@legendapp/state/react`.
   - Use `.get()` inside render and `.peek()` inside event handlers/callbacks (see [../legend-state/SKILL.md](../legend-state/SKILL.md)).
5. **Forms (`React Hook Form` + `Zod`):**
   - Use `react-hook-form` + `@hookform/resolvers` (`zodResolver`) with `Controller` for controlled Tamagui inputs (`Input`, `Switch`, `Checkbox`, `Select`).
   - Keep Zod schemas separate from UI components and keep persistence/service calls outside UI components.

---

## 3. Component Testing (RNTL v14)

- Use [src/app/__tests__/onboarding_screen.test.tsx](../../../src/app/__tests__/onboarding_screen.test.tsx) as the canonical test harness: mock `tamagui` with RN primitives, `await render(...)` and `await fireEvent.press(...)` (RNTL v14 is async), and pass a single string child to `<Button>` (e.g. ``{`${name} (${mask})`}``) so text renders inside `<Text>`.
