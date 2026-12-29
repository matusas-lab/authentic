import React from "react";
import { AppState, Share, type AppStateStatus } from "react-native";
import { mapPersistences } from "@legendapp/state/persist";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import * as Network from "expo-network";
import * as SplashScreen from "expo-splash-screen";
import { createBranch } from "../../models/branch";
import { createBusiness } from "../../models/business";
import { createFailedParse } from "../../models/failed_parse";
import { authState$ } from "../../providers/auth_provider";
import { businessProvider$ } from "../../providers/business_provider";
import { failedParseProvider$ } from "../../providers/failed_parse_provider";
import {
  addFailedParse,
  clearFailedParses,
} from "../../repositories/failed_parse_repository";
import { businessContextBridgeState$ } from "../../services/business_context_bridge";
import { getAuthClaims } from "../../services/auth_service";
import {
  ObservablePersistMMKVv4,
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
} from "../../repositories/mmkv_persistence";
import {
  configureSupabaseRemoteClient,
  getObservablePersistState,
  resetSupabaseRemoteClient,
  type SupabaseQueryResultLike,
  type SupabaseRemoteClientLike,
} from "../../repositories/supabase_remote_plugin";
import { AppErrorBoundary } from "../../components/app-error-boundary";
import {
  listDiagnostics,
  resetDiagnosticsForTests,
} from "../../utils/device_diagnostics";
import {
  __mockClipboardState,
  __resetClipboardMock,
} from "../../services/__mocks__/expo-clipboard";
import {
  __resetLocalAuthenticationMock,
  __setLocalAuthenticationMock,
} from "../../services/__mocks__/expo-local-authentication";
import { resetBiometricAuthForTests } from "../../services/biometric_auth_service";
import { startSmsIngestion } from "../../services/sms_service";
import TabLayout, { ErrorBoundary } from "../_layout";

jest.mock("tamagui", () => {
  const mockRN = jest.requireActual<typeof import("react-native")>("react-native");
  return {
    TamaguiProvider: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
    Theme: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
    useTheme: () => ({
      color: { val: "#F1F3F5" },
      textSecondary: { val: "#9CA3AF" },
      background: { val: "#111315" },
    }),
    YStack: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.View>{children}</mockRN.View>
    ),
    Text: ({ children }: { children?: React.ReactNode }) => (
      <mockRN.Text>{children}</mockRN.Text>
    ),
    Button: ({
      children,
      onPress,
    }: {
      children?: React.ReactNode;
      onPress?: () => void;
    }) => <mockRN.Pressable onPress={onPress}>{children}</mockRN.Pressable>,
  };
});

jest.mock("../../../tamagui.config", () => ({
  __esModule: true,
  tamaguiConfig: {},
  default: {},
}));

jest.mock("expo-font", () => ({
  useFonts: () => [true, null],
}));

jest.mock("expo-splash-screen", () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve()),
  hideAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock("expo-router", () => {
  const mockRN = jest.requireActual<typeof import("react-native")>("react-native");
  function MockStack({ children }: { children?: React.ReactNode }) {
    return <mockRN.View testID="mock-stack">{children}</mockRN.View>;
  }
  function MockScreen({ name }: { name?: string }) {
    return <mockRN.View testID={`screen-${name ?? "unknown"}`} />;
  }
  function MockProtected({
    guard,
    children,
  }: {
    guard: boolean;
    children?: React.ReactNode;
  }) {
    return guard ? <>{children}</> : null;
  }
  MockStack.Screen = MockScreen;
  MockStack.Protected = MockProtected;
  return {
    DarkTheme: { dark: true, colors: {} },
    DefaultTheme: { dark: false, colors: {} },
    ThemeProvider: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
    Stack: MockStack,
  };
});

jest.mock("../../components/animated-icon", () => {
  const mockRN = jest.requireActual<typeof import("react-native")>(
    "react-native",
  );
  return {
    AnimatedSplashOverlay: () => (
      <mockRN.View testID="animated-splash-overlay" />
    ),
  };
});

jest.mock("../../bootstrap/app_bootstrap", () => ({
  BootstrapFailure: class BootstrapFailure extends Error {
    safeSummary = "fail";
    diagnosticDetails = "Diagnostic details for fail";
    reference = "REF";
    phase = "preparing";
  },
  getBootstrapPhaseLabel: () => "Preparing...",
  bootstrapApp: jest.fn(async ({ onPhaseChanged }) => {
    onPhaseChanged("ready");
  }),
}));

jest.mock("../../services/sms_service", () => ({
  startSmsIngestion: jest.fn(async () => ({ stop: jest.fn() })),
}));

jest.mock("../../services/auth_service", () => {
  const actual = jest.requireActual("../../services/auth_service");
  return {
    ...actual,
    getAuthClaims: jest.fn(async () => ({
      claims: { sub: "user-owner-1" },
      errorMessage: null,
    })),
    fetchActiveBusinessMembership: jest.fn(async () => null),
    onAuthStateChange: jest.fn(() => ({ unsubscribe: jest.fn() })),
  };
});

const REAL_BUSINESS_ID = "11111111-1111-4111-8111-111111111111";
const REAL_BRANCH_ID = "22222222-2222-4222-8222-222222222222";

function seedAuthenticatedBusiness() {
  const business = createBusiness({
    id: REAL_BUSINESS_ID,
    name: "Abyssinia Coffee",
    created_by: "user-owner-1",
  });
  const branch = createBranch({
    id: REAL_BRANCH_ID,
    business_id: REAL_BUSINESS_ID,
    name: "Main Branch",
    is_main: true,
    is_active: true,
  });
  businessProvider$.set({
    businesses: { [business.id]: business },
    branches: { [branch.id]: branch },
    activeBusinessId: business.id,
    activeBranchId: branch.id,
  });
  businessContextBridgeState$.set({
    status: "restored",
    needsOnboarding: false,
    lastError: null,
  });
}

function createLayoutSyncTransport(initialOnline = true) {
  let online = initialOnline;
  const tables = new Map<string, Map<string, Record<string, unknown>>>();

  const getStore = (table: string) => {
    let store = tables.get(table);
    if (!store) {
      store = new Map();
      tables.set(table, store);
    }
    return store;
  };

  const client: SupabaseRemoteClientLike = {
    from(table: string) {
      const store = getStore(table);
      return {
        select() {
          const query = {
            eq() {
              return query;
            },
            then<TResult1 = SupabaseQueryResultLike<unknown[]>>(
              onfulfilled?:
                | ((
                    value: SupabaseQueryResultLike<unknown[]>,
                  ) => TResult1 | PromiseLike<TResult1>)
                | null,
            ) {
              if (!online) {
                return Promise.resolve({
                  data: null,
                  error: { message: "Offline" },
                }).then(onfulfilled);
              }
              return Promise.resolve({
                data: Array.from(store.values()),
                error: null,
              }).then(onfulfilled);
            },
          };
          return query;
        },
        upsert(values: Record<string, unknown>[]) {
          if (!online) {
            return Promise.resolve({
              data: null,
              error: { message: "Offline" },
            });
          }
          for (const row of values) {
            if (typeof row.id === "string") store.set(row.id, row);
          }
          return Promise.resolve({ data: values, error: null });
        },
        delete() {
          const query = {
            eq() {
              return query;
            },
            in() {
              return query;
            },
            then<TResult1 = SupabaseQueryResultLike<unknown[]>>(
              onfulfilled?:
                | ((
                    value: SupabaseQueryResultLike<unknown[]>,
                  ) => TResult1 | PromiseLike<TResult1>)
                | null,
            ) {
              return Promise.resolve({ data: null, error: null }).then(onfulfilled);
            },
          };
          return query;
        },
      };
    },
  };

  return {
    client,
    getStore,
    setOnline(next: boolean) {
      online = next;
    },
  };
}

describe("TabLayout foreground & network remote sync", () => {
  beforeEach(() => {
    mapPersistences.delete(ObservablePersistMMKVv4);
    configureMmkvFactory(() => createInMemoryMmkvStorage());
    clearFailedParses();
    seedAuthenticatedBusiness();
    authState$.set({
      claims: undefined,
      profile: undefined,
      isLoading: true,
    });
    jest.mocked(getAuthClaims).mockResolvedValue({
      claims: { sub: "user-owner-1" },
      errorMessage: null,
    });
    resetBiometricAuthForTests();
    __resetLocalAuthenticationMock();
    __resetClipboardMock();
  });

  afterEach(() => {
    clearFailedParses();
    resetSupabaseRemoteClient();
    mapPersistences.delete(ObservablePersistMMKVv4);
    resetMmkvFactory();
    resetDiagnosticsForTests();
    resetBiometricAuthForTests();
    __resetLocalAuthenticationMock();
    __resetClipboardMock();
    jest.restoreAllMocks();
  });

  it("flushes pending remote sync on ready, on AppState active, and on Network reconnect, and cleans up on unmount", async () => {
    const transport = createLayoutSyncTransport(false);
    configureSupabaseRemoteClient(transport.client);

    const first = addFailedParse(
      createFailedParse({
        business_id: REAL_BUSINESS_ID,
        sender: "CBE",
        body: "Queued before layout mount",
        received_at: "2026-04-01T08:00:00.000Z",
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(transport.getStore("failed_parses").size).toBe(0);

    // Go online right as TabLayout mounts
    transport.setOnline(true);

    let appStateListener: ((state: AppStateStatus) => void) | null = null;
    const removeAppState = jest.fn();
    jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((_type, listener) => {
        appStateListener = listener as (state: AppStateStatus) => void;
        return { remove: removeAppState } as unknown as ReturnType<
          typeof AppState.addEventListener
        >;
      });

    let networkListener: ((state: Network.NetworkState) => void) | null = null;
    const removeNetwork = jest.fn();
    jest
      .spyOn(Network, "addNetworkStateListener")
      .mockImplementation((listener) => {
        networkListener = listener;
        return { remove: removeNetwork };
      });

    const screen = await render(<TabLayout />);

    await waitFor(() => {
      expect(screen.getByTestId("mock-stack")).toBeTruthy();
      expect(transport.getStore("failed_parses").has(first.id)).toBe(true);
    });
    expect(
      getObservablePersistState(failedParseProvider$)?.getPendingChanges?.(),
    ).toEqual({});

    // Queue another offline mutation, then simulate Network reconnect
    transport.setOnline(false);
    const second = addFailedParse(
      createFailedParse({
        business_id: REAL_BUSINESS_ID,
        sender: "Telebirr",
        body: "Queued while offline",
        received_at: "2026-04-01T09:00:00.000Z",
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(transport.getStore("failed_parses").has(second.id)).toBe(false);

    transport.setOnline(true);
    await act(async () => {
      networkListener?.({ isConnected: true, isInternetReachable: true });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(transport.getStore("failed_parses").has(second.id)).toBe(true);

    // Queue a third offline mutation, then simulate AppState becoming active
    transport.setOnline(false);
    const third = addFailedParse(
      createFailedParse({
        business_id: REAL_BUSINESS_ID,
        sender: "DashenBank",
        body: "Queued before foreground resume",
        received_at: "2026-04-01T10:00:00.000Z",
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(transport.getStore("failed_parses").has(third.id)).toBe(false);

    transport.setOnline(true);
    await act(async () => {
      appStateListener?.("active");
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(transport.getStore("failed_parses").has(third.id)).toBe(true);

    await screen.unmount();
    expect(removeNetwork).toHaveBeenCalledTimes(1);
    expect(removeAppState).toHaveBeenCalledTimes(1);
  });

  it("catches render crashes in AppErrorBoundary and Expo Router ErrorBoundary, records diagnostics, and shares report", async () => {
    const shareSpy = jest
      .spyOn(Share, "share")
      .mockResolvedValue({ action: Share.sharedAction });
    const consoleErrorSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});

    let shouldThrow = true;
    function Bomb() {
      if (shouldThrow) {
        throw new Error("Android 7 WebView/Tamagui render crash");
      }
      return null;
    }

    const screen = await render(
      <AppErrorBoundary>
        <Bomb />
      </AppErrorBoundary>,
    );

    expect(screen.getByText("Something went wrong")).toBeTruthy();
    expect(
      screen.getByText("Android 7 WebView/Tamagui render crash"),
    ).toBeTruthy();
    expect(
      screen.getByText(/Authentic Device Diagnostic Report/),
    ).toBeTruthy();
    expect(listDiagnostics()[0]?.code).toBe("REACT_ERROR_BOUNDARY");

    await fireEvent.press(screen.getByText("Share Diagnostics"));
    expect(shareSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("REACT_ERROR_BOUNDARY"),
      }),
    );

    shareSpy.mockRejectedValueOnce(new Error("No Share app installed"));
    await fireEvent.press(screen.getByText("Share Diagnostics"));
    await waitFor(() => {
      expect(screen.getByText("No Share app installed")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("Copy Diagnostics"));
    await waitFor(() => {
      expect(__mockClipboardState.lastText).toContain("REACT_ERROR_BOUNDARY");
      expect(screen.getByText("Diagnostic details copied")).toBeTruthy();
    });

    shouldThrow = false;
    await fireEvent.press(screen.getByText("Try Again"));
    expect(screen.queryByText("Something went wrong")).toBeNull();

    const retryFn = jest.fn();
    const rootBoundaryScreen = await render(
      <ErrorBoundary
        error={new Error("Root route failure")}
        retry={retryFn}
      />,
    );
    expect(rootBoundaryScreen.getByText("Root route failure")).toBeTruthy();
    expect(listDiagnostics()[0]?.code).toBe("EXPO_ROUTER_ERROR_BOUNDARY");

    consoleErrorSpy.mockRestore();
  });

  it("renders inline diagnostics and safety reassurance on bootstrap failure, and recovers on Retry Startup", async () => {
    const appBootstrapMock = jest.requireMock("../../bootstrap/app_bootstrap") as {
      bootstrapApp: jest.Mock;
      BootstrapFailure: new (args: { phase: string; error: unknown }) => Error;
    };

    appBootstrapMock.bootstrapApp
      .mockRejectedValueOnce(
        new appBootstrapMock.BootstrapFailure({
          phase: "openingDatabase",
          error: new Error("Disk busy"),
        }),
      )
      .mockImplementationOnce(async ({ onPhaseChanged }) => {
        onPhaseChanged("ready");
      });

    const screen = await render(<TabLayout />);

    await waitFor(() => {
      expect(screen.getByText("Unable to start Authentic")).toBeTruthy();
      expect(
        screen.getByText(/will not reset or delete your local data/i),
      ).toBeTruthy();
      expect(screen.getByText("Diagnostic details for fail")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("Copy Diagnostics"));
    await waitFor(() => {
      expect(__mockClipboardState.lastText).toContain(
        "Diagnostic details for fail",
      );
      expect(screen.getByText("Diagnostic details copied")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("Retry Startup"));
    await waitFor(() => {
      expect(screen.getByTestId("mock-stack")).toBeTruthy();
    });
  });

  it("triggers biometric unlock on startup, holds lock surface on cancel, and unlocks on retry tap", async () => {
    jest.mocked(startSmsIngestion).mockClear();

    __setLocalAuthenticationMock({
      hasHardware: true,
      isEnrolled: true,
      securityLevel: 3,
      nextResult: { success: false, error: "user_cancel" },
    });

    const screen = await render(<TabLayout />);

    await waitFor(() => {
      expect(
        screen.getByText("Unlock canceled. Tap below to try again."),
      ).toBeTruthy();
      expect(screen.getByText("Tap to unlock")).toBeTruthy();
    });
    expect(screen.queryByTestId("mock-stack")).toBeNull();
    expect(startSmsIngestion).not.toHaveBeenCalled();

    __setLocalAuthenticationMock({
      nextResult: { success: true },
    });
    await fireEvent.press(screen.getByText("Tap to unlock"));

    await waitFor(() => {
      expect(screen.getByTestId("mock-stack")).toBeTruthy();
      expect(startSmsIngestion).toHaveBeenCalledTimes(1);
    });
  });

  it("does not show FinanceLockSurface when device has no biometrics or passcode enrolled", async () => {
    __setLocalAuthenticationMock({
      hasHardware: false,
      isEnrolled: false,
      securityLevel: 0,
    });

    const screen = await render(<TabLayout />);

    await waitFor(() => {
      expect(screen.getByTestId("mock-stack")).toBeTruthy();
    });
    expect(screen.queryByText("Unlocking your finances...")).toBeNull();
    expect(screen.queryByText("Tap to unlock")).toBeNull();
  });

  it("defers SplashScreen.hideAsync on normal unlocked startup so AnimatedSplashOverlay handles it", async () => {
    jest.mocked(SplashScreen.hideAsync).mockClear();
    __setLocalAuthenticationMock({
      hasHardware: false,
      isEnrolled: false,
      securityLevel: 0,
    });

    const screen = await render(<TabLayout />);

    await waitFor(() => {
      expect(screen.getByTestId("mock-stack")).toBeTruthy();
      expect(screen.getByTestId("animated-splash-overlay")).toBeTruthy();
    });
    expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
  });

  it("hides SplashScreen for biometric lock and does not re-show AnimatedSplashOverlay after unlock", async () => {
    jest.mocked(SplashScreen.hideAsync).mockClear();
    __setLocalAuthenticationMock({
      hasHardware: true,
      isEnrolled: true,
      securityLevel: 3,
      nextResult: { success: false, error: "user_cancel" },
    });

    const screen = await render(<TabLayout />);

    await waitFor(() => {
      expect(screen.getByText("Tap to unlock")).toBeTruthy();
    });
    expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);

    __setLocalAuthenticationMock({
      nextResult: { success: true },
    });
    await fireEvent.press(screen.getByText("Tap to unlock"));

    await waitFor(() => {
      expect(screen.getByTestId("mock-stack")).toBeTruthy();
    });
    expect(screen.queryByTestId("animated-splash-overlay")).toBeNull();
  });

  it("renders login screen and keeps SMS ingestion and remote sync paused when unauthenticated", async () => {
    jest.mocked(startSmsIngestion).mockClear();
    jest.mocked(getAuthClaims).mockResolvedValue({
      claims: null,
      errorMessage: null,
    });
    businessProvider$.set({
      businesses: {},
      branches: {},
      activeBusinessId: null,
      activeBranchId: null,
    });
    businessContextBridgeState$.set({
      status: "signed_out",
      needsOnboarding: false,
      lastError: null,
    });
    const transport = createLayoutSyncTransport(true);
    configureSupabaseRemoteClient(transport.client);
    addFailedParse(
      createFailedParse({
        business_id: REAL_BUSINESS_ID,
        sender: "CBE",
        body: "Should stay local while unauthenticated",
        received_at: "2026-04-01T08:00:00.000Z",
      }),
    );

    const screen = await render(<TabLayout />);

    await waitFor(() => {
      expect(screen.getByTestId("screen-login")).toBeTruthy();
    });
    expect(screen.queryByTestId("screen-(tabs)")).toBeNull();
    expect(screen.queryByTestId("screen-onboarding")).toBeNull();
    expect(startSmsIngestion).not.toHaveBeenCalled();
    expect(transport.getStore("failed_parses").size).toBe(0);
  });

  it("renders onboarding gate and keeps SMS ingestion and remote sync paused when session has no business", async () => {
    jest.mocked(startSmsIngestion).mockClear();
    businessProvider$.set({
      businesses: {},
      branches: {},
      activeBusinessId: null,
      activeBranchId: null,
    });
    businessContextBridgeState$.set({
      status: "needs_onboarding",
      needsOnboarding: true,
      lastError: null,
    });
    const transport = createLayoutSyncTransport(true);
    configureSupabaseRemoteClient(transport.client);

    const screen = await render(<TabLayout />);

    await waitFor(() => {
      expect(screen.getByTestId("screen-onboarding")).toBeTruthy();
    });
    expect(screen.queryByTestId("screen-(tabs)")).toBeNull();
    expect(screen.queryByTestId("screen-login")).toBeNull();
    expect(startSmsIngestion).not.toHaveBeenCalled();
    expect(transport.getStore("failed_parses").size).toBe(0);
  });

  it("waits for both bootstrap ready and auth resolution before rendering RootNavigator", async () => {
    let resolveClaims: ((value: { claims: { sub: string } | null; errorMessage: string | null }) => void) | null =
      null;
    jest.mocked(getAuthClaims).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveClaims = resolve;
        }),
    );

    const screen = await render(<TabLayout />);

    // Bootstrap is ready, but auth claims are still pending: RootNavigator must not mount yet
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId("mock-stack")).toBeNull();

    await act(async () => {
      resolveClaims?.({ claims: { sub: "user-owner-1" }, errorMessage: null });
    });

    await waitFor(() => {
      expect(screen.getByTestId("mock-stack")).toBeTruthy();
      expect(screen.getByTestId("screen-(tabs)")).toBeTruthy();
    });
  });

  it("shows loading state instead of offline-no-cache error while business context is restoring", async () => {
    businessProvider$.set({
      businesses: {},
      branches: {},
      activeBusinessId: null,
      activeBranchId: null,
    });
    businessContextBridgeState$.set({
      status: "restoring",
      needsOnboarding: false,
      lastError: null,
    });

    const screen = await render(<TabLayout />);

    await waitFor(() => {
      expect(screen.getByText("Loading your business...")).toBeTruthy();
    });
    expect(
      screen.queryByText("Unable to load your business offline."),
    ).toBeNull();
  });
});
