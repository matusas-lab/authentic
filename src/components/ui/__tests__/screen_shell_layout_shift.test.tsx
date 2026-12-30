import { render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { TamaguiProvider, Theme } from "tamagui";

import tamaguiConfig from "../../../../tamagui.config";
import { ScreenShell } from "../screen-shell";

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

describe("ScreenShell first-render safe-area layout stability", () => {
  it("applies top safe-area inset synchronously on first render without async NativeSafeAreaView", async () => {
    await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
          <Theme name="dark">
            <ScreenShell>
              <Text>Content</Text>
            </ScreenShell>
          </Theme>
        </TamaguiProvider>
      </SafeAreaProvider>,
    );

    const container = screen.getByTestId("screen-shell-container");
    const flattened = Object.assign(
      {},
      ...(Array.isArray(container.props.style)
        ? container.props.style
        : [container.props.style]),
    );

    // Synchronous top padding = insets.top (44) + 16 = 60 on frame 1 (no async shift)
    expect(flattened.paddingTop).toBe(60);
  });
});
