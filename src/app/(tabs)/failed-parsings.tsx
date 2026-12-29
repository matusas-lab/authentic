import { router } from "expo-router";

import { FailedParsingsView } from "@/components/settings/failed-parsings-view";

export default function FailedParsingsScreen() {
  return <FailedParsingsView onBack={() => router.back()} />;
}
