import { Image } from "expo-image";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useRef, useState } from "react";
import { Dimensions, StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  Keyframe,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { AuthenticBrandLogo } from "./authentic-brand-logo";

const INITIAL_SCALE_FACTOR = Dimensions.get("screen").height / 90;
const DURATION = 600;

export interface AnimatedSplashOverlayProps {
  readonly ready?: boolean;
}

export function AnimatedSplashOverlay({
  ready = true,
}: AnimatedSplashOverlayProps = {}) {
  const [visible, setVisible] = useState(true);
  const [hasLaidOut, setHasLaidOut] = useState(false);
  const hasStartedRef = useRef(false);
  const isMountedRef = useRef(true);
  const opacity = useSharedValue(1);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!ready || !hasLaidOut || hasStartedRef.current) return;
    hasStartedRef.current = true;

    const frameId = requestAnimationFrame(() => {
      void SplashScreen.hideAsync()
        .catch(() => {})
        .finally(() => {
          if (!isMountedRef.current) return;
          opacity.value = withTiming(
            0,
            { duration: DURATION, easing: Easing.out(Easing.cubic) },
            (finished) => {
              "worklet";
              if (finished) {
                scheduleOnRN(setVisible, false);
              }
            },
          );
        });
    });

    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [ready, hasLaidOut, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  if (!visible) return null;

  return (
    <Animated.View
      testID="animated-splash-overlay"
      pointerEvents="none"
      onLayout={() => {
        setHasLaidOut(true);
      }}
      style={[styles.splashOverlay, animatedStyle]}
    >
      <AuthenticBrandLogo />
    </Animated.View>
  );
}

const keyframe = new Keyframe({
  0: {
    transform: [{ scale: INITIAL_SCALE_FACTOR }],
  },
  100: {
    transform: [{ scale: 1 }],
    easing: Easing.elastic(0.7),
  },
});

const logoKeyframe = new Keyframe({
  0: {
    transform: [{ scale: 1.3 }],
    opacity: 0,
  },
  40: {
    transform: [{ scale: 1.3 }],
    opacity: 0,
    easing: Easing.elastic(0.7),
  },
  100: {
    opacity: 1,
    transform: [{ scale: 1 }],
    easing: Easing.elastic(0.7),
  },
});

const glowKeyframe = new Keyframe({
  0: {
    transform: [{ rotateZ: "0deg" }],
  },
  100: {
    transform: [{ rotateZ: "7200deg" }],
  },
});

export function AnimatedIcon() {
  return (
    <View style={styles.iconContainer}>
      <Animated.View
        entering={glowKeyframe.duration(60 * 1000 * 4)}
        style={styles.glow}
      >
        <Image
          style={styles.glow}
          source={require("@/assets/images/logo-glow.png")}
        />
      </Animated.View>

      <Animated.View
        entering={keyframe.duration(DURATION)}
        style={styles.background}
      />
      <Animated.View
        style={styles.imageContainer}
        entering={logoKeyframe.duration(DURATION)}
      >
        <AuthenticBrandLogo />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  imageContainer: {
    justifyContent: "center",
    alignItems: "center",
  },
  glow: {
    width: 201,
    height: 201,
    position: "absolute",
  },
  iconContainer: {
    justifyContent: "center",
    alignItems: "center",
    width: 128,
    height: 128,
    zIndex: 100,
  },
  background: {
    // borderRadius: 40,
    // backgroundColor: '#000000',
    width: 128,
    height: 128,
    position: "absolute",
  },
  splashOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#000000",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1000,
  },
});
