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

1. **Config & Provider:**
   - Theme config is defined in [tamagui.config.ts](../../../tamagui.config.ts) using `defaultConfig` from `@tamagui/config/v6`.
   - `TamaguiProvider` is mounted at the root in [src/app/_layout.tsx](../../../src/app/_layout.tsx). Avoid nesting redundant `TamaguiProvider` instances in child screens unless intentionally overriding the theme for an isolated subtree (prefer `<Theme name="...">`).
2. **Design Reference & Dark Theme Tokens:**
   - Always check [docs/design-reference/README.md](../../../docs/design-reference/README.md) and the matching screenshots in `docs/design-reference/screenshots/` before building screens, sheets, or cards.
   - Follow Authentic's dark-theme tokens (`#111315` background, `#191C20` card surface, `#1B1E22` sheet/modal surface, `#2A2E35` hairline border, `#F1F3F5` primary text, `#8E95A0` secondary text, `#22C55E` income/credit, `#EF4444` expense/debit).
3. **Primitives & Layout:**
   - Prefer Tamagui primitives (`YStack`, `XStack`, `ZStack`, `View`, `Text`, `Paragraph`, `Card`, `Sheet`, `Button`, `Input`, `Switch`, `Checkbox`, `Separator`, `ScrollView`) over raw React Native `StyleSheet` boilerplate.
   - Use `styled()` with `variants` (`as const`) for reusable design-system components.
4. **Reactivity with Legend-State v2:**
   - Wrap UI components that read Legend-State observables in `observer()` from `@legendapp/state/react`.
   - Use `.get()` inside render and `.peek()` inside event handlers/callbacks (see [../legend-state/SKILL.md](../legend-state/SKILL.md)).
5. **Forms (`React Hook Form` + `Zod`):**
   - Use `react-hook-form` + `@hookform/resolvers` (`zodResolver`) with `Controller` for controlled Tamagui inputs (`Input`, `Switch`, `Checkbox`, `Select`).
   - Keep Zod schemas separate from UI components and keep persistence/service calls outside UI components.
