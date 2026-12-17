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
   - Theme config is defined in [tamagui.config.ts](../../../tamagui.config.ts) using `createTamagui` extending `defaultConfig` from `@tamagui/config/v6` with explicit `themes.dark` and `themes.light` semantic overrides (`background`, `surface`, `sheetSurface`, `borderColor`, `color`, `textSecondary`, `textMuted`, `ctaLight`, `ctaLightText`, `income`, `expense`, `activeToggle`, `iconBadgeBg`).
   - `TamaguiProvider` and the root `<Theme name={themeName}>` are mounted **once** at the root in [src/app/_layout.tsx](../../../src/app/_layout.tsx) driven by `themeMode$` + `useColorScheme()`. Do **not** wrap child screens in redundant `<Theme>` components unless intentionally overriding a localized subtree.
2. **Official Tamagui Theming Over Hardcoded Hexes:**
   - **Never** pass hardcoded dark hexes (or static hexes) to Tamagui component props (`bg`, `color`, `borderColor`, etc.) when building or updating components. In Tamagui v3 + `@tamagui/config/v6`, both semantic theme keys (`bg="background"`, `bg="surface"`, `bg="sheetSurface"`, `borderColor="borderColor"`, `color="color"`, `color="textSecondary"`, `bg="ctaLight"`, `color="ctaLightText"`, `color="income"`, `color="expense"`, `bg="iconBadgeBg"`) and config tokens (`fontFamily="body"` / `"heading"`, `fontSize="1"`..`"10"`, `p="4"`, `gap="3"`, `rounded="4"` / `"pill"`) use **bare names without `$`**. Consume these config tokens so user font/display-size/theme preferences scale and theme the entire UI consistently.
   - For non-Tamagui React Native components/props (`SafeAreaView` `style.backgroundColor`, `SymbolView` `tintColor`, `ActivityIndicator` `color`), call `const theme = useTheme()` from `tamagui` and read `theme.<token>.val` (e.g., `theme.background.val`, `theme.color.val`, `theme.textSecondary.val`).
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
