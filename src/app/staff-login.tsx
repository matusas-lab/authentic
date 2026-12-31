import { Stack } from "expo-router";
import { StaffLoginView } from "@/components/login/staff-login-view";

export default function StaffLoginScreen() {
  return (
    <>
      <Stack.Screen options={{ title: "Staff Sign In" }} />
      <StaffLoginView />
    </>
  );
}
