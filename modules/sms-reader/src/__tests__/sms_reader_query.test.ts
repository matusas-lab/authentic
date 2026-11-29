import {
  SmsColumn,
  SmsFilter,
  OrderBy,
  Sort,
} from "../SmsReader.types";
import { buildGetInboxSmsArgs } from "../SmsReaderQueryBuilder";

describe("SmsReader Totals Parity Query Builder", () => {
  it("builds default arguments with DEFAULT_SMS_COLUMNS and DESC date sort", () => {
    const args = buildGetInboxSmsArgs();
    expect(args.columns).toEqual([
      SmsColumn.ID,
      SmsColumn.ADDRESS,
      SmsColumn.BODY,
      SmsColumn.DATE,
    ]);
    expect(args.selection).toBeUndefined();
    expect(args.selectionArgs).toBeUndefined();
  });

  it("mirrors Totals SmsFilter date range query (greaterThanOrEqualTo and lessThanOrEqualTo)", () => {
    const lowerBound = 1700000000000;
    const upperBound = 1700086400000;

    const filter = SmsFilter.where(SmsColumn.DATE)
      .greaterThanOrEqualTo(lowerBound)
      .and(SmsColumn.DATE)
      .lessThanOrEqualTo(upperBound);

    const sortOrder = [new OrderBy(SmsColumn.DATE, Sort.DESC)];

    const args = buildGetInboxSmsArgs({
      columns: [
        SmsColumn.ID,
        SmsColumn.ADDRESS,
        SmsColumn.BODY,
        SmsColumn.DATE,
        SmsColumn.SUBSCRIPTION_ID,
      ],
      filter,
      sortOrder,
    });

    expect(args.columns).toEqual([
      "_id",
      "address",
      "body",
      "date",
      "sub_id",
    ]);
    expect(args.selection).toBe("date >= ? AND date <= ?");
    expect(args.selectionArgs).toEqual([
      String(lowerBound),
      String(upperBound),
    ]);
    expect(args.sortOrder).toBe("date DESC");
  });

  it("supports inValues filter for bank sender addresses filter", () => {
    const addresses = ["CBE", "Telebirr", "AwashBank"];
    const filter = SmsFilter.where(SmsColumn.ADDRESS).inValues(addresses);

    const args = buildGetInboxSmsArgs({ filter });
    expect(args.selection).toBe("address IN (?,?,?)");
    expect(args.selectionArgs).toEqual(addresses);
  });

  it("supports convenience parameters (sinceTimestamp, beforeTimestamp, addresses, subscriptionId, limit)", () => {
    const args = buildGetInboxSmsArgs({
      sinceTimestamp: 1600000000000,
      beforeTimestamp: 1600050000000,
      addresses: ["127", "Telebirr"],
      subscriptionId: 1,
      limit: 50,
      sortOrder: "ASC",
    });

    expect(args.limit).toBe(50);
    expect(args.sortOrder).toBe("date ASC");
    expect(args.selection).toContain("date >= ?");
    expect(args.selection).toContain("date <= ?");
    expect(args.selection).toContain("address IN (?,?)");
    expect(
      args.selection?.includes("sub_id = ?") ||
        args.selection?.includes("subscription_id = ?"),
    ).toBe(true);
    expect(args.selectionArgs).toContain("1600000000000");
    expect(args.selectionArgs).toContain("1600050000000");
    expect(args.selectionArgs).toContain("Telebirr");
    expect(args.selectionArgs).toContain("1");
  });
});
