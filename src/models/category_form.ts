import type { ComponentProps } from "react";
import type { SymbolView } from "expo-symbols";
import { z } from "zod";
import { categoryFlowSchema } from "./category";

export const CATEGORY_EDITOR_TYPES = [
  "regular",
  "essential",
  "uncategorized",
] as const;

export type CategoryEditorType = (typeof CATEGORY_EDITOR_TYPES)[number];

export const categoryFormSchema = z.object({
  name: z.string().trim().min(1, "Category name is required"),
  flow: categoryFlowSchema,
  type: z.enum(CATEGORY_EDITOR_TYPES),
  recurring: z.boolean(),
  is_cogs: z.boolean(),
  is_tax_deductible: z.boolean(),
  description: z.string().trim().optional(),
  icon_key: z.string().nullable(),
  color_key: z.string().nullable(),
});

export type CategoryFormValues = z.infer<typeof categoryFormSchema>;

export interface CategoryIconOption {
  readonly key: string;
  readonly label: string;
  readonly icon: ComponentProps<typeof SymbolView>["name"];
}

export const CATEGORY_ICON_OPTIONS: readonly CategoryIconOption[] = [
  {
    key: "banknote",
    label: "Sales",
    icon: { ios: "banknote.fill", android: "payments", web: "payments" },
  },
  {
    key: "house",
    label: "Rent",
    icon: { ios: "house.fill", android: "home", web: "home" },
  },
  {
    key: "cart",
    label: "Inventory",
    icon: { ios: "cart.fill", android: "shopping_cart", web: "shopping_cart" },
  },
  {
    key: "fork.knife",
    label: "Food",
    icon: { ios: "fork.knife", android: "restaurant", web: "restaurant" },
  },
  {
    key: "cross.case",
    label: "Health",
    icon: { ios: "cross.case.fill", android: "local_hospital", web: "local_hospital" },
  },
  {
    key: "doc.text",
    label: "Bills",
    icon: { ios: "doc.text.fill", android: "receipt", web: "receipt" },
  },
  {
    key: "wallet",
    label: "Savings",
    icon: { ios: "wallet.bifold.fill", android: "savings", web: "savings" },
  },
  {
    key: "gift",
    label: "Gifts",
    icon: { ios: "gift.fill", android: "card_giftcard", web: "card_giftcard" },
  },
  {
    key: "bolt",
    label: "Utilities",
    icon: { ios: "bolt.fill", android: "bolt", web: "bolt" },
  },
  {
    key: "car",
    label: "Transport",
    icon: { ios: "car.fill", android: "directions_car", web: "directions_car" },
  },
  {
    key: "tshirt",
    label: "Clothing",
    icon: { ios: "tshirt.fill", android: "checkroom", web: "checkroom" },
  },
  {
    key: "iphone",
    label: "Airtime",
    icon: { ios: "iphone", android: "smartphone", web: "smartphone" },
  },
  {
    key: "leaf",
    label: "Wellness",
    icon: { ios: "leaf.fill", android: "spa", web: "spa" },
  },
  {
    key: "airplane",
    label: "Travel",
    icon: { ios: "airplane", android: "flight", web: "flight" },
  },
  {
    key: "tag",
    label: "General",
    icon: { ios: "tag.fill", android: "label", web: "label" },
  },
  {
    key: "person.2",
    label: "Payroll",
    icon: { ios: "person.2.fill", android: "groups", web: "groups" },
  },
];

export interface CategoryColorOption {
  readonly key: string;
  readonly label: string;
  readonly hex: string;
}

export const CATEGORY_COLOR_OPTIONS: readonly CategoryColorOption[] = [
  { key: "blue", label: "Blue", hex: "#3B82F6" },
  { key: "emerald", label: "Emerald", hex: "#10B981" },
  { key: "amber", label: "Amber", hex: "#F59E0B" },
  { key: "red", label: "Red", hex: "#EF4444" },
  { key: "rose", label: "Rose", hex: "#FB7185" },
  { key: "magenta", label: "Magenta", hex: "#D946EF" },
  { key: "purple", label: "Purple", hex: "#8B5CF6" },
  { key: "indigo", label: "Indigo", hex: "#6366F1" },
  { key: "teal", label: "Teal", hex: "#14B8A6" },
  { key: "mint", label: "Mint", hex: "#34D399" },
  { key: "orange", label: "Orange", hex: "#F97316" },
  { key: "peach", label: "Peach", hex: "#FB923C" },
  { key: "yellow", label: "Yellow", hex: "#EAB308" },
  { key: "cyan", label: "Cyan", hex: "#06B6D4" },
  { key: "sky", label: "Sky", hex: "#0EA5E9" },
  { key: "lime", label: "Lime", hex: "#84CC16" },
  { key: "pink", label: "Pink", hex: "#EC4899" },
  { key: "brown", label: "Brown", hex: "#92400E" },
  { key: "slate", label: "Slate", hex: "#64748B" },
];

export function resolveCategoryIconOption(
  iconKey: string | null | undefined,
): CategoryIconOption {
  return (
    CATEGORY_ICON_OPTIONS.find((opt) => opt.key === iconKey) ??
    CATEGORY_ICON_OPTIONS[0]
  );
}

export function resolveCategoryColorHex(
  colorKey: string | null | undefined,
  fallbackHex: string,
): string {
  return (
    CATEGORY_COLOR_OPTIONS.find((opt) => opt.key === colorKey)?.hex ??
    fallbackHex
  );
}
