import { Stack } from "expo-router";
import { SetPasswordView } from "@/components/login/set-password-view";

export default function SetPasswordScreen() {
  return (
    <>
      <Stack.Screen options={{ title: "Set Your Password" }} />
      <SetPasswordView />
    </>
  );
}
