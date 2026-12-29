import {
  CASH_WALLET_BANK_ID,
  buildBankUpsertPlan,
  buildSmsPatternUpsertPlan,
  upsertCatalogToSupabase,
} from "../lib/catalog-upsert.mjs";

describe("Catalog upsert planner & executor", () => {
  it("preserves Cash Wallet (bank_id = 100) and soft-deactivates removed banks without hard-deleting", () => {
    const gitBanks = [
      {
        id: 1,
        name: "Commercial Bank Of Ethiopia",
        shortName: "CBE",
        codes: ["CBE"],
        image: "assets/images/cbe.png",
        maskPattern: 3,
        uniformMasking: true,
        simBased: false,
        colors: ["#1b0b2e", "#3a0f5c"],
      },
    ];

    const existingRemoteBanks = [
      { id: 1, is_active: true },
      { id: 15, is_active: true }, // Removed from git -> should soft-deactivate
      { id: 16, is_active: false }, // Already inactive -> no redundant update
      { id: CASH_WALLET_BANK_ID, is_active: true }, // Cash Wallet -> MUST be preserved
    ];

    const plan = buildBankUpsertPlan(gitBanks, existingRemoteBanks, "2026-12-20T00:00:00.000Z");

    expect(plan.upsertRows).toHaveLength(1);
    expect(plan.upsertRows[0]).toMatchObject({
      id: 1,
      code: "CBE",
      is_active: true,
    });
    expect(plan.deactivateIds).toEqual([15]);
    expect(plan.deactivateIds).not.toContain(CASH_WALLET_BANK_ID);
  });

  it("matches sms_patterns idempotently by (bank_id, sender_id, md5(regex)) and soft-deactivates stale patterns", () => {
    const existingRegex = "You\\s+have\\s+received\\s+ETB\\s*(?<amount>[\\d,]+)";
    const staleRegex = "Old\\s+removed\\s+pattern";
    const newRegex = "New\\s+added\\s+pattern";

    const gitPatterns = [
      {
        bankId: 1,
        senderId: "CBE",
        regex: existingRegex,
        type: "CREDIT",
        description: "Updated description",
        refRequired: true,
        hasAccount: true,
        hasFees: false,
        mapping: { amount: 1 },
      },
      {
        bankId: 1,
        senderId: "CBE",
        regex: newRegex,
        type: "DEBIT",
        description: "New pattern",
      },
    ];

    const existingRemotePatterns = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        bank_id: 1,
        sender_id: "CBE",
        regex: existingRegex,
        is_active: false, // Re-activated when present in git
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        bank_id: 1,
        sender_id: "CBE",
        regex: staleRegex,
        is_active: true, // Removed from git -> soft-deactivate
      },
    ];

    const plan = buildSmsPatternUpsertPlan(
      gitPatterns,
      existingRemotePatterns,
      "2026-12-20T00:00:00.000Z",
    );

    expect(plan.updateRows).toHaveLength(1);
    expect(plan.updateRows[0]).toMatchObject({
      id: "11111111-1111-4111-8111-111111111111",
      bank_id: 1,
      sender_id: "CBE",
      description: "Updated description",
      is_active: true,
    });
    expect(plan.insertRows).toHaveLength(1);
    expect(plan.insertRows[0]).toMatchObject({
      bank_id: 1,
      sender_id: "CBE",
      regex: newRegex,
      is_active: true,
    });
    expect(plan.deactivateIds).toEqual(["22222222-2222-4222-8222-222222222222"]);
  });

  it("aborts before any Supabase write when catalog validation fails", async () => {
    const fromMock = jest.fn();
    const fakeSupabase = { from: fromMock };

    await expect(
      upsertCatalogToSupabase({
        supabase: fakeSupabase,
        banksJson: { banks: [] },
        smsPatternsJson: [
          {
            bankId: 1,
            senderId: "CBE",
            regex: "[invalid-regex",
            type: "DEBIT",
          },
        ],
      }),
    ).rejects.toThrow(/validation failed/i);

    expect(fromMock).not.toHaveBeenCalled();
  });

  it("never calls delete() on Supabase tables during live upsert", async () => {
    const calls: string[] = [];
    const makeTableStub = (rows: unknown[]) => ({
      select: () => Promise.resolve({ data: rows, error: null }),
      upsert: (payload: unknown[]) => {
        calls.push(`upsert:${payload.length}`);
        return Promise.resolve({ error: null });
      },
      insert: (payload: unknown[]) => {
        calls.push(`insert:${payload.length}`);
        return Promise.resolve({ error: null });
      },
      update: (payload: Record<string, unknown>) => ({
        in: (_col: string, ids: unknown[]) => {
          calls.push(`update:${JSON.stringify(payload)}:${ids.length}`);
          return Promise.resolve({ error: null });
        },
      }),
      delete: () => {
        throw new Error("Hard delete must never be called!");
      },
    });

    const fakeSupabase = {
      from: (table: string) => {
        if (table === "banks") {
          return makeTableStub([
            { id: 1, is_active: true },
            { id: 99, is_active: true },
            { id: CASH_WALLET_BANK_ID, is_active: true },
          ]);
        }
        if (table === "sms_patterns") {
          return makeTableStub([
            {
              id: "stale-id-1",
              bank_id: 1,
              sender_id: "CBE",
              regex: "old",
              is_active: true,
            },
          ]);
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const summary = await upsertCatalogToSupabase({
      supabase: fakeSupabase,
      banksJson: {
        banks: [
          {
            id: 1,
            name: "Commercial Bank Of Ethiopia",
            shortName: "CBE",
            codes: ["CBE"],
            image: "assets/images/cbe.png",
            maskPattern: 3,
            uniformMasking: true,
            simBased: false,
            colors: ["#1b0b2e", "#3a0f5c"],
          },
        ],
      },
      smsPatternsJson: [
        {
          bankId: 1,
          senderId: "CBE",
          regex: "new\\s+pattern",
          type: "CREDIT",
          description: "New",
        },
      ],
    });

    expect(summary.banks.deactivated).toBe(1);
    expect(summary.smsPatterns.inserted).toBe(1);
    expect(summary.smsPatterns.deactivated).toBe(1);
    expect(calls).toContain('update:{"is_active":false,"updated_at":"' + summary.timestamp + '"}:1');
  });
});
