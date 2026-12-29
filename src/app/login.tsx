import { LoginView } from "@/components/login/login-view";
import { Stack } from "expo-router";

export default function LoginScreen() {
  return (
    <>
      <Stack.Screen options={{ title: "Login" }} />
      <LoginView />
    </>
  );
}
