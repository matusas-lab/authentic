// modules/sms-reader/src/SmsReaderQueryBuilder.ts
import {
  DEFAULT_SMS_COLUMNS,
  OrderBy,
  SmsColumn,
  SmsFilter,
  Sort,
} from "./SmsReader.types";
import type {
  GetInboxSmsOptions,
  NativeInboxSmsArgs,
} from "./SmsReader.types";

/**
 * Builds and normalizes native query arguments for Android SMS ContentResolver,
 * providing 1:1 parity with Totals' `_getArguments` and query parameters.
 */
export function buildGetInboxSmsArgs(
  options: GetInboxSmsOptions = {},
): NativeInboxSmsArgs {
  // 1. Normalize columns / projection (defaults to DEFAULT_SMS_COLUMNS: [ID, ADDRESS, BODY, DATE])
  const columns =
    options.columns && options.columns.length > 0
      ? options.columns.map((c) => (typeof c === "string" ? c : String(c)))
      : [...DEFAULT_SMS_COLUMNS];

  // 3. Normalize filter (WHERE clauses)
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

  // 4. Convenience filters (compose seamlessly with filter)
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

  // 5. Normalize sortOrder
  let sortOrder: string | undefined;
  if (options.sortOrder) {
    if (Array.isArray(options.sortOrder)) {
      sortOrder = options.sortOrder
        .map((o) => (o instanceof OrderBy ? o.value : String(o)))
        .join(", ");
    } else if (
      options.sortOrder === "ASC" ||
      options.sortOrder === "DESC"
    ) {
      sortOrder = `date ${options.sortOrder}`;
    } else {
      sortOrder = String(options.sortOrder);
    }
  }

  return {
    columns,
    projection: columns,
    ...(selection ? { selection } : {}),
    ...(selectionArgs
      ? { selectionArgs, selection_args: selectionArgs }
      : {}),
    ...(sortOrder ? { sortOrder, sort_order: sortOrder } : {}),
    ...(options.limit != null ? { limit: options.limit } : {}),
    ...(options.box ? { box: options.box } : {}),
  };
}
