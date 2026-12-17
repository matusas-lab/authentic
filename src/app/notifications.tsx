import { router } from "expo-router";

import { NotificationsView } from "@/components/settings/notifications-view";

export default function NotificationsScreen() {
  return <NotificationsView onBack={() => router.back()} />;
}
