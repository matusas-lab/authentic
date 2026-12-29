// modules/sms-reader/src/SmsReaderQueryBuilder.ts
import {
  DEFAULT_SMS_COLUMNS,
  MAX_CURSOR_WINDOW_LIMIT,
  OrderBy,
  SmsFilter,
} from "./SmsReader.types";
import type {
  GetInboxSmsOptions,
  NativeInboxSmsArgs,
} from "./SmsReader.types";

/**
 * Clamps a native inbox query limit to `1..MAX_CURSOR_WINDOW_LIMIT` (200)
 * to prevent 2MB Android CursorWindow crashes on low-RAM devices.
 */
export function clampInboxLimit(
  limit?: number | null,
  fallback: number = MAX_CURSOR_WINDOW_LIMIT,
): number {
  const effective =
    typeof limit === "number" && Number.isFinite(limit) ? limit : fallback;
  const truncated = Math.trunc(effective);
  if (truncated < 1) return 1;
  if (truncated > MAX_CURSOR_WINDOW_LIMIT) return MAX_CURSOR_WINDOW_LIMIT;
  return truncated;
}

/**
 * Builds and normalizes canonical native query arguments for Android SMS ContentResolver,
 * providing 1:1 parity with Totals' `_getArguments` and query parameters.
 */
export function buildGetInboxSmsArgs(
  options: GetInboxSmsOptions = {},
): NativeInboxSmsArgs {
  const columns =
    options.columns && options.columns.length > 0
      ? options.columns.map((c) => (typeof c === "string" ? c : String(c)))
      : [...DEFAULT_SMS_COLUMNS];

  const clauses: string[] = [];
  const argsList: string[] = [];

  if (options.filter) {
    if (options.filter instanceof SmsFilter) {
      if (options.filter.selection) {
        clauses.push(options.filter.selection);
        argsList.push(...options.filter.selectionArgs);
      }
    } else if (
      typeof options.filter === "object" &&
      "selection" in options.filter
    ) {
      if (options.filter.selection) {
        clauses.push(options.filter.selection);
        argsList.push(...options.filter.selectionArgs.map(String));
      }
    }
  }

  if (options.sinceTimestamp != null && options.sinceTimestamp > 0) {
    clauses.push("date >= ?");
    argsList.push(String(options.sinceTimestamp));
  }

  if (options.beforeTimestamp != null && options.beforeTimestamp > 0) {
    clauses.push("date <= ?");
    argsList.push(String(options.beforeTimestamp));
  }

  if (options.addresses && options.addresses.length > 0) {
    const placeholders = options.addresses.map(() => "?").join(",");
    clauses.push(`address IN (${placeholders})`);
    argsList.push(...options.addresses.map(String));
  }

  if (options.subscriptionId != null) {
    clauses.push("(sub_id = ? OR subscription_id = ?)");
    argsList.push(
      String(options.subscriptionId),
      String(options.subscriptionId),
    );
  }

  const selection = clauses.length > 0 ? clauses.join(" AND ") : undefined;
  const selectionArgs = argsList.length > 0 ? argsList : undefined;

  let sortOrder = "date DESC";
  if (options.sortOrder) {
    if (Array.isArray(options.sortOrder) && options.sortOrder.length > 0) {
      sortOrder = options.sortOrder
        .map((o) => (o instanceof OrderBy ? o.value : String(o)))
        .join(", ");
    } else if (
      options.sortOrder === "ASC" ||
      options.sortOrder === "DESC"
    ) {
      sortOrder = `date ${options.sortOrder}`;
    } else if (typeof options.sortOrder === "string" && options.sortOrder.trim()) {
      sortOrder = options.sortOrder.trim();
    }
  }

  const limit = clampInboxLimit(options.limit);

  return {
    columns,
    ...(selection ? { selection } : {}),
    ...(selectionArgs ? { selectionArgs } : {}),
    sortOrder,
    limit,
    ...(options.box ? { box: options.box } : {}),
    ...(options.subscriptionId != null
      ? { subscriptionId: options.subscriptionId }
      : {}),
  };
}
