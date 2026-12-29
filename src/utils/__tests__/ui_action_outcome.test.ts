import { Linking } from "react-native";
import {
  listDiagnostics,
  resetDiagnosticsForTests,
} from "../device_diagnostics";
import {
  formatActionFailure,
  openAppSystemSettings,
  runUiAction,
} from "../ui_action_outcome";

describe("ui_action_result seam", () => {
  beforeEach(() => {
    resetDiagnosticsForTests();
  });

  it("extracts readable failure messages", () => {
    expect(formatActionFailure(new Error("Disk full"), "Fallback")).toBe(
      "Disk full",
    );
    expect(formatActionFailure("Plain error", "Fallback")).toBe("Plain error");
    expect(formatActionFailure(null, "Fallback")).toBe("Fallback");
  });

  it("returns ok=true on success without emitting diagnostics", async () => {
    const outcome = await runUiAction({
      fn: async () => "saved-id",
      code: "TEST_SUCCESS",
      fallbackMessage: "Failed",
    });

    expect(outcome).toEqual({
      ok: true,
      data: "saved-id",
      errorMessage: null,
    });
    expect(listDiagnostics()).toHaveLength(0);
  });

  it("catches thrown errors, records diagnostic entry, and returns ok=false", async () => {
    const outcome = await runUiAction({
      fn: async () => {
        throw new Error("MMKV quota exceeded");
      },
      category: "ui_render",
      code: "SHEET_SAVE_FAILED",
      fallbackMessage: "Could not save item",
      context: { sheet: "cash" },
    });

    expect(outcome).toEqual({
      ok: false,
      errorMessage: "MMKV quota exceeded",
    });

    const entries = listDiagnostics();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.code).toBe("SHEET_SAVE_FAILED");
    expect(entries[0]?.severity).toBe("error");
    expect(entries[0]?.context).toEqual({ sheet: "cash" });
  });

  it("flags structured permission denial failures via checkResult", async () => {
    const outcome = await runUiAction({
      fn: async () => ({ permissionDenied: true, errors: 1 }),
      category: "sms_ingestion",
      code: "SMS_PERM_CHECK",
      fallbackMessage: "SMS sync failed",
      checkResult: (res) =>
        res.permissionDenied
          ? { errorMessage: "Permission required", permissionDenied: true }
          : null,
    });

    expect(outcome.ok).toBe(false);
    expect(outcome.permissionDenied).toBe(true);
    expect(outcome.errorMessage).toBe("Permission required");
    expect(listDiagnostics()[0]?.severity).toBe("warn");
  });

  it("opens Android settings via Linking.openSettings and handles Linking errors safely", async () => {
    const openSpy = jest
      .spyOn(Linking, "openSettings")
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error("No activity found"));

    const okresult = await openAppSystemSettings();
    expect(okresult.ok).toBe(true);

    const failresult = await openAppSystemSettings();
    expect(failresult.ok).toBe(false);
    expect(failresult.errorMessage).toBe("No activity found");

    openSpy.mockRestore();
  });
});
