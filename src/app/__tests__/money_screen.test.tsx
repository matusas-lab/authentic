import { fireEvent, render, screen } from "@testing-library/react-native";
import { useLocalSearchParams } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { TamaguiProvider } from "tamagui";
import { initializeDefaultBusinessContext } from "@/repositories/business_repository";
import tamaguiConfig from "../../../tamagui.config";
import MoneyScreen from "../(tabs)/money";

jest.mock("expo-router", () => ({
  useLocalSearchParams: jest.fn(() => ({})),
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function renderMoney() {
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
        <MoneyScreen />
      </TamaguiProvider>
    </SafeAreaProvider>,
  );
}

describe("MoneyScreen Sub-Tabs (M2-01)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    initializeDefaultBusinessContext();
  });

  it("defaults to Activity and allows switching to Accounts", async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    await renderMoney();

    expect(
      screen.getByPlaceholderText("Search Transactions"),
    ).toBeTruthy();

    await fireEvent.press(screen.getByText("Accounts"));
    expect(screen.getByText("Bank BALANCE")).toBeTruthy();
  });

  it("opens directly on Accounts when tab=accounts route param is provided", async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ tab: "accounts" });
    await renderMoney();

    expect(screen.getByText("Bank BALANCE")).toBeTruthy();
  });
});
