import { useGoogleSignIn } from "@/hooks/use-google-sign-in";
import { isNetworkOnline } from "@/services/network_service";
import { Image } from "expo-image";
import * as Network from "expo-network";
import { useEffect, useState } from "react";
import { Button, Card, Text, YStack } from "tamagui";

export const GOOGLE_LOGO_URI =
  "https://developers.google.com/identity/images/g-logo.png";

export default function GoogleSignInButton() {
  const { errorMessage, isSigningIn, onSignInPress } = useGoogleSignIn();
  const [canLoadLogo, setCanLoadLogo] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void Promise.all([
      Image.getCachePathAsync(GOOGLE_LOGO_URI).catch(() => null),
      Network.getNetworkStateAsync().catch(() => null),
    ]).then(([cachedPath, networkState]) => {
      if (cancelled) return;
      const isCached = Boolean(cachedPath);
      const isOnline = networkState ? isNetworkOnline(networkState) : false;
      setCanLoadLogo(isCached || isOnline);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <YStack gap={8} items="center">
      <Button
        onPress={onSignInPress}
        disabled={isSigningIn}
        opacity={isSigningIn ? 0.6 : 1}
        bg="background-hover"
        borderColor="border-color"
        borderWidth={1}
        rounded={8}
        px={16}
        py={10}
        gap={10}
        flexDirection="row"
        items="center"
        justify="center"
      >
        {canLoadLogo ? (
          <Image
            source={{ uri: GOOGLE_LOGO_URI }}
            cachePolicy="memory-disk"
            onError={() => setCanLoadLogo(false)}
            style={{ width: 20, height: 20 }}
          />
        ) : null}
        <Text fontSize={16} fontWeight="500" color="color">
          {isSigningIn ? "Signing in..." : "Sign in with Google"}
        </Text>
      </Button>
      {errorMessage ? (
        <Card maxW="56">
          <Text fontSize={13} color="red">
            {errorMessage}
          </Text>
        </Card>
      ) : null}
    </YStack>
  );
}
