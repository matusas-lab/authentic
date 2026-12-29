import { FinanceLockSurface } from "@/components/finance-lock-surface";
import { useAuthContext } from "@/hooks/use-auth-context";
import { Redirect } from "expo-router";

export default function GoogleAuthCallbackScreen() {
  const { isLoading } = useAuthContext();

  if (isLoading) {
    return (
      <FinanceLockSurface
        statusText="Completing sign-in..."
        showProgressIndicator
      />
    );
  }

  return <Redirect href="/" />;
}
