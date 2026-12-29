import {
  SmsColumn,
  SmsFilter,
  OrderBy,
  Sort,
  SmsReadError,
  MAX_CURSOR_WINDOW_LIMIT,
  DEFAULT_INBOX_BATCH_SIZE,
} from "../SmsReader.types";
import { classifySmsReadFailure } from "../SmsReaderErrors";
import { buildGetInboxSmsArgs } from "../SmsReaderQueryBuilder";
import {
  getInboxSms,
  normalizeSmsMessage,
  scanInboxSmsInBatches,
  setNativeSmsReaderModuleLoaderForTests,
} from "../SmsReaderModule";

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

  it("enforces CursorWindow limit clamped to 1..200 and drops duplicate legacy arg keys", () => {
    expect(MAX_CURSOR_WINDOW_LIMIT).toBe(200);
    expect(DEFAULT_INBOX_BATCH_SIZE).toBe(50);

    const defaulted = buildGetInboxSmsArgs();
    expect(defaulted.limit).toBe(200);
    expect(defaulted.sortOrder).toBe("date DESC");
    expect("projection" in defaulted).toBe(false);
    expect("selection_args" in defaulted).toBe(false);
    expect("sort_order" in defaulted).toBe(false);

    expect(buildGetInboxSmsArgs({ limit: 500 }).limit).toBe(200);
    expect(buildGetInboxSmsArgs({ limit: 0 }).limit).toBe(1);
    expect(buildGetInboxSmsArgs({ limit: -15 }).limit).toBe(1);
    expect(buildGetInboxSmsArgs({ limit: 75 }).limit).toBe(75);
  });

  it("normalizes inbox messages to the canonical expo-sms-listener aligned SmsMessage shape", () => {
    const normalized = normalizeSmsMessage({
      _id: 42,
      address: "CBE",
      body: "Credited ETB 100",
      date: 1700000000, // Unix seconds -> ms
      sub_id: 2,
      date_sent: 1699999995,
      read: 1,
      type: 1,
    });

    expect(normalized).toEqual({
      id: "42",
      originatingAddress: "CBE",
      body: "Credited ETB 100",
      timestamp: 1700000000000,
      subscriptionId: 2,
      dateSent: 1699999995000,
      read: true,
      type: 1,
    });
  });

  it("scans inbox in batches (default 50, max 200) without dropping timestamp-boundary duplicates", async () => {
    const dataset = [
      { id: "5", originatingAddress: "CBE", body: "m5", timestamp: 5000 },
      { id: "4", originatingAddress: "CBE", body: "m4", timestamp: 4000 },
      { id: "3", originatingAddress: "CBE", body: "m3", timestamp: 4000 },
      { id: "2", originatingAddress: "CBE", body: "m2", timestamp: 3000 },
      { id: "1", originatingAddress: "CBE", body: "m1", timestamp: 2000 },
    ];
    const observedBatchSizes: number[] = [];
    const seenLimits: number[] = [];

    const reader = jest.fn(async (opts) => {
      seenLimits.push(opts.limit ?? -1);
      const filtered = dataset.filter((item) => {
        if (opts.sinceTimestamp != null && item.timestamp < opts.sinceTimestamp) {
          return false;
        }
        if (
          opts.beforeTimestamp != null &&
          item.timestamp > opts.beforeTimestamp
        ) {
          return false;
        }
        return true;
      });
      return filtered.slice(0, opts.limit ?? 50);
    });

    const collected = await scanInboxSmsInBatches({
      batchSize: 2,
      reader,
      onBatch: (batch) => {
        observedBatchSizes.push(batch.length);
      },
    });

    expect(seenLimits.every((l) => l === 2)).toBe(true);
    expect(collected.map((m) => m.id)).toEqual(["5", "4", "3", "2", "1"]);
    expect(observedBatchSizes).toEqual([2, 1, 2]);

    // Default batch size is 50 and oversized batchSize clamps to 200
    const capReader = jest.fn(async (opts) => {
      expect(opts.limit).toBe(200);
      return [];
    });
    await scanInboxSmsInBatches({ batchSize: 999, reader: capReader });

    const defaultReader = jest.fn(async (opts) => {
      expect(opts.limit).toBe(50);
      return [];
    });
    await scanInboxSmsInBatches({ reader: defaultReader });
  });

  it("includes subscriptionId in native args, handles timestamp=0, drains same-timestamp bursts, and supports collectResults=false", async () => {
    const args = buildGetInboxSmsArgs({ subscriptionId: 2 });
    expect(args.subscriptionId).toBe(2);

    // Same-timestamp burst (> batchSize=2) + timestamp=0 entry should not drop or loop infinitely
    const dataset = [
      { id: "a", originatingAddress: "CBE", body: "b1", timestamp: 4000 },
      { id: "b", originatingAddress: "CBE", body: "b2", timestamp: 4000 },
      { id: "c", originatingAddress: "CBE", body: "b3", timestamp: 4000 },
      { id: "z", originatingAddress: "CBE", body: "zero", timestamp: 0 },
    ];
    const seenBatches: string[][] = [];
    const collected = await scanInboxSmsInBatches({
      batchSize: 2,
      collectResults: false,
      reader: async (opts) => {
        const filtered = dataset.filter((item) => {
          if (opts.sinceTimestamp != null && item.timestamp < opts.sinceTimestamp) {
            return false;
          }
          if (opts.beforeTimestamp != null && item.timestamp > opts.beforeTimestamp) {
            return false;
          }
          return true;
        });
        return filtered.slice(0, opts.limit ?? 50);
      },
      onBatch: (batch) => {
        seenBatches.push(batch.map((m) => m.id ?? ""));
      },
    });

    expect(collected).toEqual([]);
    expect(seenBatches.flat()).toEqual(["a", "b", "c", "z"]);
  });

  it("throws typed SmsReadError and classifies native permission, cursor, and missing module failures", async () => {
    try {
      setNativeSmsReaderModuleLoaderForTests(() => null);
      await expect(getInboxSms()).rejects.toMatchObject({
        name: "SmsReadError",
        code: "MODULE_UNAVAILABLE",
      });

      setNativeSmsReaderModuleLoaderForTests(() => ({
        getInboxSms: async () => {
          const err = new Error("READ_SMS permission not granted");
          (err as Error & { code?: string }).code = "ERR_SMS_PERMISSION_DENIED";
          throw err;
        },
      }));
      await expect(getInboxSms()).rejects.toBeInstanceOf(SmsReadError);
      await expect(getInboxSms()).rejects.toMatchObject({
        code: "PERMISSION_DENIED",
      });

      setNativeSmsReaderModuleLoaderForTests(() => ({
        getInboxSms: async () => {
          const err = new Error("SMS content resolver returned null cursor");
          (err as Error & { code?: string }).code = "ERR_SMS_CURSOR_NULL";
          throw err;
        },
      }));
      await expect(getInboxSms()).rejects.toMatchObject({
        code: "CURSOR_NULL",
      });

      expect(
        classifySmsReadFailure(
          new Error("SecurityException: Permission Denial"),
        ),
      ).toMatchObject({
        code: "PERMISSION_DENIED",
        permissionDenied: true,
      });
      expect(
        classifySmsReadFailure({
          code: "ERR_SMS_CURSOR_READ_FAILED",
          message: "CursorWindowAllocationException",
        }),
      ).toMatchObject({
        code: "CURSOR_READ_FAILED",
        permissionDenied: false,
      });
    } finally {
      setNativeSmsReaderModuleLoaderForTests(null);
    }
  });
});
