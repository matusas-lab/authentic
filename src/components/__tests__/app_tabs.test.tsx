import { render, screen, fireEvent } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { TamaguiProvider } from "tamagui";
import tamaguiConfig from "../../../tamagui.config";
import {
  AUTHENTIC_TABS,
  type AppTabBarProps,
  DarkTabBar,
} from "../app-tabs";

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function renderWithTamagui(ui: React.ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
        {ui}
      </TamaguiProvider>
    </SafeAreaProvider>,
  );
}

function createMockTabBarProps(activeIndex = 0): {
  props: AppTabBarProps;
  navigate: jest.Mock;
} {
  const navigate = jest.fn();
  const routes = AUTHENTIC_TABS.map((tab, index) => ({
    key: `${tab.name}-${index}`,
    name: tab.name,
    params: undefined,
  }));

  const descriptors = Object.fromEntries(
    AUTHENTIC_TABS.map((tab, index) => [
      routes[index].key,
      {
        route: routes[index],
        options: {
          title: tab.label,
          tabBarAccessibilityLabel: tab.accessibilityLabel,
        },
        navigation: {} as never,
        render: () => null,
      },
    ]),
  );

  const props = {
    state: {
      index: activeIndex,
      key: "tab-state",
      routeNames: AUTHENTIC_TABS.map((t) => t.name),
      routes,
      stale: false as const,
      type: "tab" as const,
      history: [],
    },
    descriptors,
    navigation: {
      emit: jest.fn(() => ({ defaultPrevented: false })),
      navigate,
    } as unknown as AppTabBarProps["navigation"],
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
  } as unknown as AppTabBarProps;

  return { props, navigate };
}

describe("Three-Tab Navigation Shell (M2-01)", () => {
  it("renders Home, Money, and You (Business Settings) tabs and excludes Budget and Shared", async () => {
    const { props } = createMockTabBarProps(0);
    await renderWithTamagui(<DarkTabBar {...props} />);

    expect(screen.getByText("Home")).toBeTruthy();
    expect(screen.getByText("Money")).toBeTruthy();
    expect(screen.getByText("You")).toBeTruthy();
    expect(screen.getByLabelText("Business Settings")).toBeTruthy();

    expect(screen.queryByText("Budget")).toBeNull();
    expect(screen.queryByText("Shared")).toBeNull();
    expect(screen.queryByText("Explore")).toBeNull();
  });

  it("navigates to the pressed tab route", async () => {
    const { props, navigate } = createMockTabBarProps(0);
    await renderWithTamagui(<DarkTabBar {...props} />);

    await fireEvent.press(screen.getByText("Money"));
    expect(navigate).toHaveBeenCalledWith("money", undefined);

    await fireEvent.press(screen.getByLabelText("Business Settings"));
    expect(navigate).toHaveBeenCalledWith("settings", undefined);
  });
});
