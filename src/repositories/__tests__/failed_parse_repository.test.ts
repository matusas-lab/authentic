import { mapPersistences } from "@legendapp/state/persist";
import {
  ObservablePersistMMKVv4,
  configureMmkvFactory,
  createInMemoryMmkvStorage,
  resetMmkvFactory,
} from "../mmkv_persistence";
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

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
        id: 101,
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        sender: "CBE",
        body: "Older unrecognized debit alert",
        reason: "No matching pattern found",
        received_at: "2026-04-01T08:00:00.000Z",
      }),
    );

    const newer = addFailedParse(
      createFailedParse({
        id: 102,
        business_id: DEFAULT_PREAUTH_BUSINESS_ID,
        sender: "Telebirr",
        body: "Newer unrecognized transfer alert",
        reason: "No matching pattern found",
        received_at: "2026-04-01T10:00:00.000Z",
      }),
    );

    expect(older.client_id).toMatch(UUID_V4_REGEX);
    expect(newer.client_id).toMatch(UUID_V4_REGEX);
    expect(older.client_id).not.toBe(newer.client_id);

    expect(failedParseProvider$.byId[older.client_id].peek()?.body).toBe(
      "Older unrecognized debit alert",
    );
    expect(failedParseList$.get().map((item) => item.client_id)).toEqual([
      newer.client_id,
      older.client_id,
    ]);
    expect(
      getAllFailedParses(DEFAULT_PREAUTH_BUSINESS_ID).map((item) => item.id),
    ).toEqual([102, 101]);

    deleteFailedParse(older.client_id);
    expect(getAllFailedParses()).toHaveLength(1);

    deleteFailedParsesByIds([newer.client_id]);
    expect(getAllFailedParses()).toHaveLength(0);
  });
});
