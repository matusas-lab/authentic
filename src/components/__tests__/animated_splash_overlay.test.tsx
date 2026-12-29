import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import * as SplashScreen from "expo-splash-screen";
import { AnimatedSplashOverlay } from "../animated-icon";

jest.mock("expo-splash-screen", () => ({
  hideAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock("expo-image", () => {
  const mockRN = jest.requireActual<typeof import("react-native")>(
    "react-native",
  );
  return {
    Image: (props: Record<string, unknown>) => <mockRN.View {...props} />,
  };
});

jest.mock("react-native-worklets", () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) =>
    fn(...args),
}));

jest.mock("react-native-reanimated", () => {
  const mockRN = jest.requireActual<typeof import("react-native")>(
    "react-native",
  );
  return {
    __esModule: true,
    default: {
      View: mockRN.View,
    },
    Easing: {
      cubic: (t: number) => t,
      elastic: () => (t: number) => t,
      out: (fn: (t: number) => number) => fn,
    },
    Keyframe: class MockKeyframe {
      duration() {
        return this;
      }
      withCallback() {
        return this;
      }
    },
    useSharedValue: (initial: number) => ({ value: initial }),
    useAnimatedStyle: (updater: () => Record<string, unknown>) => updater(),
    withTiming: (
      toValue: number,
      _config?: unknown,
      callback?: (finished: boolean) => void,
    ) => {
      callback?.(true);
      return toValue;
    },
  };
});

describe("AnimatedSplashOverlay", () => {
  beforeEach(() => {
    jest.mocked(SplashScreen.hideAsync).mockClear();
  });

  it("hides SplashScreen once on initial layout even if onLayout fires multiple times and unmounts after fade", async () => {
    const screen = await render(<AnimatedSplashOverlay />);
    const overlay = await screen.findByTestId("animated-splash-overlay");

    await fireEvent(overlay, "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } },
    });
    await fireEvent(overlay, "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } },
    });

    await waitFor(() => {
      expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId("animated-splash-overlay")).toBeNull();
    });
  });

  it("stays visible without hiding SplashScreen while ready=false, then hides and fades once ready=true", async () => {
    const screen = await render(<AnimatedSplashOverlay ready={false} />);
    const overlay = await screen.findByTestId("animated-splash-overlay");

    await fireEvent(overlay, "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } },
    });

    expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
    expect(screen.getByTestId("animated-splash-overlay")).toBeTruthy();

    await screen.rerender(<AnimatedSplashOverlay ready />);

    await waitFor(() => {
      expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId("animated-splash-overlay")).toBeNull();
    });
  });
});
