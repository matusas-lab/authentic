/**
 * src/utils/platform.ts
 *
 * Lightweight platform helper that avoids loading raw React Native Flow types
 * in test and non-bundled Node environments.
 */

if (typeof (globalThis as any).__DEV__ === "undefined") {
  (globalThis as any).__DEV__ = true;
}

let currentPlatform = "android";

try {
  // Check if running in React Native without triggering static bundler resolution in Node tests
  const isRN =
    typeof (globalThis as any).HermesInternal !== "undefined" ||
    typeof (globalThis as any).__fbBatchedBridge !== "undefined" ||
    typeof (globalThis as any).nativeFabricUIManager !== "undefined";

  if (isRN) {
    const dynamicRequire = (0, eval)("require");
    const rn = dynamicRequire("react-native");
    if (rn?.Platform?.OS) {
      currentPlatform = rn.Platform.OS;
    }
  } else if (typeof process !== "undefined" && process.env?.EXPO_OS) {
    currentPlatform = process.env.EXPO_OS;
  }
} catch {
  // Fallback in Node or test environments
  currentPlatform = "android";
}

export const Platform = {
  get OS() {
    return currentPlatform;
  },
  select<T>(spec: { ios?: T; android?: T; default?: T }): T | undefined {
    if (currentPlatform === "android" && spec.android !== undefined) {
      return spec.android;
    }
    if (currentPlatform === "ios" && spec.ios !== undefined) {
      return spec.ios;
    }
    return spec.default;
  },
};
