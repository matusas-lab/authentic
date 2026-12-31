import {
  AuthenticBrandLogo,
  BRAND_MARK_COLORS,
} from "@/components/authentic-brand-logo";
import { useGoogleSignIn } from "@/hooks/use-google-sign-in";
import { businessContextBridgeState$ } from "@/services/business_context_bridge";
import { useSelector } from "@legendapp/state/react";
import { Image } from "expo-image";
import { Link } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import {
  Pressable,
  Text as RNText,
  ScrollView,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Card, Text, Theme, View } from "tamagui";
import { GOOGLE_LOGO_URI } from "../social-auth-buttons/google/google-sign-in-button";

const color = {
  black: "#000000",
  white: "#ffffff",
  grey: "#a1a1aa",
  border: "#71717a",
  khaki: BRAND_MARK_COLORS.sage,
} as const;

const font = {
  brand: { fontFamily: "Jost_600SemiBold" },
  heading: { fontFamily: "InstrumentSans_700Bold" },
  regular: { fontFamily: "SpaceGrotesk_400Regular" },
  semi: { fontFamily: "SpaceGrotesk_600SemiBold" },
  bold: { fontFamily: "SpaceGrotesk_700Bold" },
} as const;

type Props = {
  readonly onGoogle?: () => void;
  readonly onSignIn?: () => void;
};

function openLegalUrl(path: string) {
  void WebBrowser.openBrowserAsync(`https://authentic.et/${path}`).catch(
    () => {},
  );
}

function LegalLink({
  label,
  path,
}: {
  readonly label: string;
  readonly path: string;
}) {
  return (
    <RNText
      accessibilityRole="link"
      style={[
        font.regular,
        {
          color: color.khaki,
          fontSize: 12,
          lineHeight: 20,
          textDecorationLine: "underline",
        },
      ]}
      onPress={() => openLegalUrl(path)}
    >
      {label}
    </RNText>
  );
}

export function LoginContent({ onGoogle, onSignIn }: Props) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { errorMessage, isSigningIn, onSignInPress } = useGoogleSignIn();
  const bridgeStatus = useSelector(() =>
    businessContextBridgeState$.status.get(),
  );
  const bridgeError = useSelector(() =>
    businessContextBridgeState$.lastError.get(),
  );
  const displayedError =
    errorMessage ?? (bridgeStatus === "suspended" ? bridgeError : null);

  // 52px at the 390px design width, scaled down on narrower phones
  const headline = Math.min(52, (52 * width) / 390);
  const handleGoogle = onGoogle ?? onSignInPress;

  return (
    <ScrollView
      testID="login-safe-area"
      style={{ flex: 1, backgroundColor: color.black }}
      contentContainerStyle={{ flexGrow: 1 }}
      bounces={false}
    >
      <View
        grow={1}
        px={24}
        // py={10}
        pt={Math.max(64, insets.top + 12)}
        pb={Math.max(24, insets.bottom)}
      >
        <View grow={1} w="100%" maxW={440} self="center">
          {/* Brand Header */}
          <View flexDirection="row" items="center" gap={12}>
            <AuthenticBrandLogo size={64} />
            <Text
              style={font.brand}
              color={color.khaki}
              fontSize={32}
              letterSpacing={-0.5}
            >
              Authentic
            </Text>
          </View>

          {/* Hero Section */}
          {/* <View grow={1} gap="14" py="16"> */}
          <View grow={1} pt={54} gap={28} justify="center" pb={62}>
            <RNText
              accessibilityRole="header"
              style={[
                font.heading,
                {
                  color: color.grey,
                  fontSize: headline,
                  lineHeight: Math.round(headline * 1.1),
                  textTransform: "uppercase",
                },
              ]}
            >
              {"Your\nDigital\nMoney.\n"}
              <RNText
                style={[
                  font.heading,
                  {
                    color: color.khaki,
                    fontSize: headline,
                    lineHeight: Math.round(headline * 1.1),
                  },
                ]}
              >
                {"Under \nControl."}
              </RNText>
            </RNText>
            {/* <RNText
                style={[
                  font.regular,
                  {
                    color: color.grey,
                    fontSize: 16,
                    lineHeight: 25.6,
                  },
                ]}
              >
                Every payment, every customer debt, every expense automatically
                organized so you always know where your business stands.
              </RNText> */}
            <RNText
              style={[
                font.regular,
                {
                  color: color.grey,
                  fontSize: 16,
                  lineHeight: 25.6,
                },
              ]}
            >
              Every payment. Every expense. Every customer debt. All in one
              place, giving you complete control and a clear picture of your
              business finances.
            </RNText>
          </View>

          {/* Bottom Actions & Legal */}
          <View gap={12}>
            <Text
              style={font.regular}
              color={color.grey}
              fontSize={14}
              text="center"
              mb={4}
            >
              Start your journey with <Text color="red">Authentic</Text>
            </Text>

            {/* wher */}

            <Pressable
              testID="google-sign-in-button"
              accessibilityRole="button"
              disabled={isSigningIn}
              onPress={handleGoogle}
              style={({ pressed }) => ({
                height: 54,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: color.black,
                borderWidth: 1.25,
                borderStyle: "solid",
                borderColor: color.khaki,
                opacity: isSigningIn ? 0.6 : pressed ? 0.7 : 1,
              })}
            >
              <View gap="5" flexDirection="row" justify="center" items="center">
                <Image
                  source={{ uri: GOOGLE_LOGO_URI }}
                  cachePolicy="memory-disk"
                  style={{ width: 20, height: 20 }}
                />

                <Text style={font.semi} color={color.khaki} fontSize={16}>
                  {isSigningIn ? "Signing in..." : "Continue with Google"}
                </Text>
              </View>
            </Pressable>
          </View>
          {displayedError ? (
            <Card
              testID="login-error-card"
              p={12}
              rounded={0}
              borderWidth={1}
              borderColor="red"
              bg="background-hover"
            >
              <Text fontSize={13} color="red" text="center">
                {displayedError}
              </Text>
            </Card>
          ) : null}

          <View
            flexDirection="row"
            justify="center"
            items="center"
            gap={6}
            pt={20}
            pb={16}
            mt={20}
          >
            <Text style={font.regular} fontSize={14}>
              Are you a staff member?
            </Text>
            <Link
              href="/staff-login"
              testID="sign-in-link-button"
              accessibilityRole="button"
              disabled={isSigningIn}
              onPress={onSignIn}
              style={{
                paddingHorizontal: 4,
                justifyContent: "center",
                opacity: 1,
              }}
            >
              <Text
                style={font.bold}
                color={color.khaki}
                fontSize={14}
                textDecorationLine="underline"
              >
                Sign in here
              </Text>
            </Link>
          </View>

          <RNText
            style={[
              font.regular,
              {
                color: color.grey,
                fontSize: 12,
                lineHeight: 20.4,
                textAlign: "center",
                paddingTop: 12,
              },
            ]}
          >
            {"By clicking continue, you agree to our\n"}
            <LegalLink label="Terms of Service" path="terms" />
            {" and "}
            <LegalLink label="Privacy Policy" path="privacy" />
            {".\n"}
            <LegalLink label="Security" path="security" />
          </RNText>
          {/* </View> */}
        </View>
      </View>
    </ScrollView>
  );
}

export function LoginView() {
  return (
    <Theme name="dark">
      <LoginContent />
    </Theme>
  );
}
