import { runHeadlessSmsBackgroundTask } from "../../bootstrap/headless_sms_task";
import { createInMemoryMmkvStorage } from "../../repositories/mmkv_in_memory";
import {
  clearDiagnostics,
  configureDiagnosticStorage,
  diagnosticCount$,
  diagnosticRevision$,
  formatDeviceDiagnosticReport,
  installGlobalErrorHandlers,
  listDiagnostics,
  recordDiagnostic,
  recordQuarantinedTable,
  resetDiagnosticsForTests,
  sanitizeStack,
} from "../device_diagnostics";

describe("device_diagnostics & Headless JS guard", () => {
  beforeEach(() => {
    resetDiagnosticsForTests();
  });

  afterEach(() => {
    resetDiagnosticsForTests();
  });

  it("caps the diagnostic ring to 100 entries, survives storage write errors, and formats a report", () => {
    const backing = createInMemoryMmkvStorage();
    configureDiagnosticStorage(backing);

    for (let i = 0; i < 110; i += 1) {
      recordDiagnostic({
        category: "sms_ingestion",
        severity: "warn",
        code: `CODE_${i}`,
        message: `Event ${i}`,
      });
    }

    const entries = listDiagnostics();
    expect(entries).toHaveLength(100);
    expect(diagnosticCount$.peek()).toBe(100);
    const revBefore = diagnosticRevision$.peek();
    recordDiagnostic({
      category: "sms_ingestion",
      code: "CODE_OVERFLOW",
      message: "Beyond ring cap",
    });
    expect(diagnosticCount$.peek()).toBe(100);
    expect(diagnosticRevision$.peek()).toBe(revBefore + 1);
    expect(entries[0]?.code).toBe("CODE_109");
    expect(entries[99]?.code).toBe("CODE_10");

    // Verify full-disk storage failure does not throw when recording diagnostics
    configureDiagnosticStorage({
      getString: () => undefined,
      set: () => {
        throw new Error("ENOSPC: No space left on device");
      },
      remove: () => {
        throw new Error("ENOSPC");
      },
    });
    const recorded = recordDiagnostic({
      category: "storage_write",
      code: "DISK_FULL",
      error: new Error("write failed"),
    });
    expect(recorded.code).toBe("DISK_FULL");

    recordQuarantinedTable({
      table: "authentic_transactions",
      quarantinedAt: "2026-12-22T00:00:00.000Z",
      byteLength: 128,
      preview: "{corrupt",
      reason: "Unexpected end of JSON input",
    });

    const report = formatDeviceDiagnosticReport({
      ledgerSummaryLines: ["  Accounts: 2 | Transactions: 5"],
    });
    expect(report).toContain("Authentic Device Diagnostic Report");
    expect(report).toContain("authentic_transactions (128 bytes");
    expect(report).toContain("DISK_FULL");

    clearDiagnostics();
    expect(listDiagnostics()).toHaveLength(0);
  });

  it("installs ErrorUtils global handler idempotently and chains to original handler", () => {
    const errorUtils = (
      globalThis as unknown as {
        ErrorUtils?: {
          getGlobalHandler?: () => (error: unknown, isFatal?: boolean) => void;
          setGlobalHandler?: (
            handler: (error: unknown, isFatal?: boolean) => void,
          ) => void;
        };
      }
    ).ErrorUtils;

    const originalSpy = jest.fn();
    let currentHandler: (error: unknown, isFatal?: boolean) => void =
      originalSpy;
    const mockErrorUtils = {
      getGlobalHandler: () => currentHandler,
      setGlobalHandler: (fn: (error: unknown, isFatal?: boolean) => void) => {
        currentHandler = fn;
      },
    };
    (globalThis as unknown as { ErrorUtils?: unknown }).ErrorUtils =
      mockErrorUtils;

    try {
      installGlobalErrorHandlers();
      installGlobalErrorHandlers(); // idempotent

      currentHandler(new Error("Render crash on Android 7"), true);
      expect(originalSpy).toHaveBeenCalledTimes(1);
      const events = listDiagnostics();
      expect(events).toHaveLength(1);
      expect(events[0]?.category).toBe("js_crash");
      expect(events[0]?.code).toBe("FATAL_JS_ERROR");
      expect(events[0]?.message).toContain("Render crash on Android 7");
    } finally {
      resetDiagnosticsForTests();
      (globalThis as unknown as { ErrorUtils?: unknown }).ErrorUtils =
        errorUtils;
    }
  });

  it("runHeadlessSmsBackgroundTask catches storage/init failures and records headless_sms diagnostics", async () => {
    const ok = await runHeadlessSmsBackgroundTask(
      {
        originatingAddress: "CBE",
        body: "Credited ETB 500",
        timestamp: Date.now(),
      },
      {
        initStorage: () => {
          throw new Error("MMKV locked in headless mode");
        },
      },
    );

    expect(ok).toBe(false);
    const events = listDiagnostics();
    expect(events[0]?.category).toBe("headless_sms");
    expect(events[0]?.code).toBe("HEADLESS_SMS_TASK_FAILED");
    expect(events[0]?.message).toContain("MMKV locked in headless mode");
  });

  it("strips local host and Android filesystem prefixes in sanitizeStack", () => {
    const err = new Error("Boom");
    err.stack = [
      "Error: Boom",
      "    at render (D:\\_Web_Dev\\side-projects\\authentic\\src\\app\\_layout.tsx:42:10)",
      "    at helper (/Users/dev/project/modules/sms-reader/index.ts:12:3)",
      "    at anon (/data/user/0/com.authentic/files/bundle.js:1:20)",
    ].join("\n");

    const clean = sanitizeStack(err);
    expect(clean).toContain("src/app/_layout.tsx:42:10");
    expect(clean).toContain("modules/sms-reader/index.ts:12:3");
    expect(clean).not.toContain("D:/_Web_Dev");
    expect(clean).not.toContain("/Users/dev");
    expect(clean).not.toContain("/data/user/0");

    const errWithPathInMsg = new Error(
      "Failed opening /var/mobile/Containers/Data/Application/1234/db.sqlite",
    );
    const recorded = recordDiagnostic({
      category: "storage_open",
      code: "PATH_TEST",
      error: errWithPathInMsg,
    });
    expect(recorded.message).not.toContain("/var/mobile");
    expect(recorded.message).toContain("<path>");
  });
});
