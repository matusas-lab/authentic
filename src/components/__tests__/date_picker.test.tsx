import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { TamaguiProvider } from "tamagui";
import tamaguiConfig from "../../../tamagui.config";
import { TamaguiDatePicker } from "../ui/date-picker";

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

describe("TamaguiDatePicker", () => {
  it("opens the calendar popover/sheet and selects a date in date mode", async () => {
    const onChange = jest.fn();
    await renderWithTamagui(
      <TamaguiDatePicker
        mode="date"
        value="2026-12-13"
        onChange={onChange}
        placeholder="Start YYYY-MM-DD"
      />,
    );

    await fireEvent.press(
      screen.getByLabelText("Open calendar for Start YYYY-MM-DD"),
    );

    await waitFor(() => {
      expect(screen.getByText("December 2026")).toBeTruthy();
    });

    await fireEvent.press(screen.getByLabelText("Select date 2026-12-15"));
    expect(onChange).toHaveBeenCalledWith("2026-12-15");
  });

  it("opens the calendar and time controls in datetime mode", async () => {
    const onChange = jest.fn();
    await renderWithTamagui(
      <TamaguiDatePicker
        mode="datetime"
        value="2026-12-13T10:30:00.000Z"
        onChange={onChange}
        accessibilityLabel="Cash Date Time"
      />,
    );

    await fireEvent.press(screen.getByLabelText("Cash Date Time"));

    await waitFor(() => {
      expect(screen.getByText("December 2026")).toBeTruthy();
      expect(screen.getByText("Time")).toBeTruthy();
    });

    await fireEvent.press(screen.getByLabelText("Select date 2026-12-20"));
    expect(onChange).toHaveBeenCalled();
    const emitted = new Date(onChange.mock.calls[0][0] as string);
    expect(emitted.getFullYear()).toBe(2026);
    expect(emitted.getMonth()).toBe(11);
    expect(emitted.getDate()).toBe(20);
  });
});
