import { mapPersistences } from "@legendapp/state/persist";
import {
  ObservablePersistMMKVv4,
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
} from "../mmkv_persistence";
import { UUID_V4_REGEX } from "../../models/_id";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../../models/business";
import { createFailedParse } from "../../models/failed_parse";
import {
  failedParseList$,
  failedParseProvider$,
} from "../../providers/failed_parse_provider";
import {
  addFailedParse,
  clearFailedParses,
  deleteFailedParse,
  deleteFailedParsesByIds,
  getAllFailedParses,
} from "../failed_parse_repository";

describe("failed_parse_repository & failedParseProvider$", () => {
  beforeEach(() => {
    const backing = createInMemoryMmkvStorage();
    configureMmkvFactory(() => backing);
    mapPersistences.delete(ObservablePersistMMKVv4);
    clearFailedParses();
  });

  afterEach(() => {
    resetMmkvFactory();
  });

  it("persists failed parses with client-minted UUIDs sorted newest-first and supports deletion", () => {
    const older = addFailedParse(
      createFailedParse({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        sender: "CBE",
        body: "Older unrecognized debit alert",
        reason: "No matching pattern found",
        received_at: "2026-04-01T08:00:00.000Z",
      }),
    );

    const newer = addFailedParse(
      createFailedParse({
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        sender: "Telebirr",
        body: "Newer unrecognized transfer alert",
        reason: "No matching pattern found",
        received_at: "2026-04-01T10:00:00.000Z",
      }),
    );

    expect(older.id).toMatch(UUID_V4_REGEX);
    expect(newer.id).toMatch(UUID_V4_REGEX);
    expect(older.client_id).toBe(older.id);
    expect(newer.client_id).toBe(newer.id);
    expect(older.id).not.toBe(newer.id);

    expect(failedParseProvider$.byId[older.client_id].peek()?.body).toBe(
      "Older unrecognized debit alert",
    );
    expect(failedParseList$.get().map((item) => item.id)).toEqual([
      newer.id,
      older.id,
    ]);
    expect(
      getAllFailedParses(DEFAULT_PREAUTH_BUSINESS_ID).map((item) => item.id),
    ).toEqual([newer.id, older.id]);

    deleteFailedParse(older.id);
    expect(getAllFailedParses()).toHaveLength(1);

    deleteFailedParsesByIds([newer.id]);
    expect(getAllFailedParses()).toHaveLength(0);
  });
});
