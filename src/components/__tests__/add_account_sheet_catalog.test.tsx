import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { TamaguiProvider } from "tamagui";
import tamaguiConfig from "../../../tamagui.config";
import {
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
} from "@/repositories/mmkv_persistence";
import {
  configureSupabaseRemoteClient,
  resetSupabaseRemoteClient,
  type SupabaseDeleteQueryLike,
  type SupabaseSelectQueryLike,
} from "@/repositories/supabase_remote_plugin";
import {
  resetCatalogSyncStateForTests,
  syncCatalogs,
} from "@/services/catalog_sync_service";
import { AddAccountSheet } from "../accounts/add-account-sheet";

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

describe("AddAccountSheet catalog sync UI seam", () => {
  beforeEach(() => {
    configureMmkvFactory(() => createInMemoryMmkvStorage());
    resetCatalogSyncStateForTests();
  });

  afterEach(() => {
    resetCatalogSyncStateForTests();
    resetSupabaseRemoteClient();
    resetMmkvFactory();
  });

  it("renders newly synced active banks, excludes is_active = false banks, and excludes bank_id = 100", async () => {
    configureSupabaseRemoteClient({
      from(table: string) {
        return {
          select() {
            const q: SupabaseSelectQueryLike = {
              eq: () => q,
              gt: () => q,
              order: () => q,
              then: (onfulfilled, onrejected) => {
                if (table === "banks") {
                  return Promise.resolve({
                    data: [
                      {
                        id: 2,
                        code: "AWASH",
                        name: "Awash Bank",
                        short_name: "Awash",
                        sender_ids: '["Awash Bank"]',
                        logo_url: "assets/images/awash.png",
                        mask_pattern: 0,
                        uniform_masking: false,
                        sim_based: false,
                        colors: '["#d97706"]',
                        is_active: false,
                        created_at: "2026-01-01T00:00:00.000Z",
                        updated_at: "2026-04-05T10:00:00.000Z",
                      },
                      {
                        id: 98,
                        code: "SYNCBANK",
                        name: "Synced Horizon Bank",
                        short_name: "Horizon",
                        sender_ids: '["HORIZON"]',
                        logo_url: null,
                        mask_pattern: 0,
                        uniform_masking: false,
                        sim_based: false,
                        colors: '["#123456"]',
                        is_active: true,
                        created_at: "2026-04-05T10:00:00.000Z",
                        updated_at: "2026-04-05T10:00:00.000Z",
                      },
                      {
                        id: 100,
                        code: "CASH",
                        name: "Cash",
                        short_name: "Cash",
                        sender_ids: "[]",
                        logo_url: "assets/images/cash.png",
                        mask_pattern: 0,
                        uniform_masking: false,
                        sim_based: false,
                        colors: '["#0f766e"]',
                        is_active: true,
                        created_at: "2026-01-01T00:00:00.000Z",
                        updated_at: "2026-04-05T10:00:00.000Z",
                      },
                    ],
                    error: null,
                  }).then(onfulfilled, onrejected);
                }
                return Promise.resolve({
                  data: [
                    {
                      id: "horizon-pattern-1",
                      bank_id: 98,
                      sender_id: "HORIZON",
                      regex: "Horizon ETB (?<amount>[\\d,.]+)",
                      type: "CREDIT",
                      description: "Horizon Credit",
                      is_active: true,
                      version: 1,
                      created_at: "2026-04-05T10:00:00.000Z",
                      updated_at: "2026-04-05T10:00:00.000Z",
                    },
                  ],
                  error: null,
                }).then(onfulfilled, onrejected);
              },
            };
            return q;
          },
          upsert: () => Promise.resolve({ data: null, error: null }),
          delete: () => {
            const d: SupabaseDeleteQueryLike = {
              eq: () => d,
              in: () => d,
              then: (onfulfilled, onrejected) =>
                Promise.resolve({ data: null, error: null }).then(
                  onfulfilled,
                  onrejected,
                ),
            };
            return d;
          },
        };
      },
    });

    await syncCatalogs();

    await render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <TamaguiProvider config={tamaguiConfig} defaultTheme="dark">
          <AddAccountSheet open={true} onOpenChange={() => {}} />
        </TamaguiProvider>
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Select Bank")).toBeTruthy();
    });

    fireEvent.press(screen.getByLabelText("Select Bank"));

    await waitFor(() => {
      expect(screen.getByText("Synced Horizon Bank")).toBeTruthy();
    });

    expect(screen.queryByText("Awash Bank")).toBeNull();
    expect(screen.queryByText("Cash")).toBeNull();
  });
});
