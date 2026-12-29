import { BusinessOnboardingView } from "@/components/onboarding/business-onboarding-view";
import { Stack } from "expo-router";

export default function OnboardingScreen() {
  return (
    <>
      <Stack.Screen options={{ title: "Set Up Your Business" }} />
      <BusinessOnboardingView />
    </>
  );
}
