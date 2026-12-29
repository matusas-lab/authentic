import { router } from "expo-router";

import { CategoriesView } from "@/components/settings/categories-view";

export default function CategoriesScreen() {
  return <CategoriesView onBack={() => router.back()} />;
}
