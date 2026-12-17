import { router } from "expo-router";

import { ToolsView } from "@/components/settings/tools-view";

export default function ToolsScreen() {
  return (
    <ToolsView
      onBack={() => router.back()}
      onOpenFailedParsings={() => router.push("/failed-parsings")}
    />
  );
}
