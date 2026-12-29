/**
 * modules/sms-reader/src/SmsReader.types.ts
 *
 * 1:1 Totals Parity Translation of Telephony constants.dart & filter.dart
 * Location: app/lib/sms_handler/constants.dart & filter.dart
 */

/**
 * Standard Android Telephony SMS content provider column projections,
 * matching Totals _SmsProjections definitions.
 */
export const SmsProjections = {
  ID: "_id",
  ORIGINATING_ADDRESS: "originating_address",
  ADDRESS: "address",
  MESSAGE_BODY: "message_body",
  BODY: "body",
  DATE: "date",
  TIMESTAMP: "timestamp",
  DATE_SENT: "date_sent",
  READ: "read",
  SEEN: "seen",
  STATUS: "status",
  SUBJECT: "subject",
  SUBSCRIPTION_ID: "sub_id",
  THREAD_ID: "thread_id",
  TYPE: "type",
  SERVICE_CENTER_ADDRESS: "service_center",
} as const;

/**
 * Standard Android Telephony SMS columns matching Totals SmsColumn.
 */
export const SmsColumn = {
  ID: "_id",
  ADDRESS: "address",
  BODY: "body",
  DATE: "date",
  DATE_SENT: "date_sent",
  READ: "read",
  SEEN: "seen",
  STATUS: "status",
  SUBJECT: "subject",
  SUBSCRIPTION_ID: "sub_id",
  THREAD_ID: "thread_id",
  TYPE: "type",
  SERVICE_CENTER_ADDRESS: "service_center",
} as const;

export type SmsColumnType = (typeof SmsColumn)[keyof typeof SmsColumn];

export const DEFAULT_SMS_COLUMNS: SmsColumnType[] = [
  SmsColumn.ID,
  SmsColumn.ADDRESS,
  SmsColumn.BODY,
  SmsColumn.DATE,
];

export const MAX_CURSOR_WINDOW_LIMIT = 200;
export const DEFAULT_INBOX_BATCH_SIZE = 50;

export const Sort = {
  ASC: "ASC",
  DESC: "DESC",
} as const;

export type SortDirection = (typeof Sort)[keyof typeof Sort];

export class OrderBy {
  readonly column: SmsColumnType | string;
  readonly sort: SortDirection;

  constructor(
    column: SmsColumnType | string,
    sort: SortDirection = Sort.DESC,
  ) {
    this.column = column;
    this.sort = sort;
  }

  get value(): string {
    return `${this.column} ${this.sort}`;
  }
}

/**
 * Filter to be applied to an SMS query operation, matching SQL WHERE clauses.
 * 1:1 translation of Totals' SmsFilter.
 *
 * Example:
 * ```ts
 * SmsFilter.where(SmsColumn.DATE).greaterThanOrEqualTo(lowerBound)
 *   .and(SmsColumn.DATE).lessThanOrEqualTo(upperBound)
 * ```
 */
export class SmsFilter {
  readonly selection: string;
  readonly selectionArgs: string[];

  constructor(selection: string, selectionArgs: string[]) {
    this.selection = selection;
    this.selectionArgs = selectionArgs;
  }

  static where(column: SmsColumnType | string): SmsFilterStatement {
    return new SmsFilterStatement(column);
  }

  and(column: SmsColumnType | string): SmsFilterStatement {
    return new SmsFilterStatement(
      column,
      `${this.selection} AND`,
      [...this.selectionArgs],
    );
  }

  or(column: SmsColumnType | string): SmsFilterStatement {
    return new SmsFilterStatement(
      column,
      `${this.selection} OR`,
      [...this.selectionArgs],
    );
  }
}

export class SmsFilterStatement {
  private readonly column: string;
  private readonly previousFilter: string;
  private readonly previousFilterArgs: string[];

  constructor(
    column: string,
    previousFilter: string = "",
    previousFilterArgs: string[] = [],
  ) {
    this.column = column;
    this.previousFilter = previousFilter;
    this.previousFilterArgs = previousFilterArgs;
  }

  private createFilter(value: string | number, operator: string): SmsFilter {
    const clause = this.previousFilter
      ? `${this.previousFilter} ${this.column} ${operator} ?`
      : `${this.column} ${operator} ?`;
    return new SmsFilter(clause, [...this.previousFilterArgs, String(value)]);
  }

  equals(value: string | number): SmsFilter {
    return this.createFilter(value, "=");
  }

  greaterThan(value: string | number): SmsFilter {
    return this.createFilter(value, ">");
  }

  lessThan(value: string | number): SmsFilter {
    return this.createFilter(value, "<");
  }

  greaterThanOrEqualTo(value: string | number): SmsFilter {
    return this.createFilter(value, ">=");
  }

  lessThanOrEqualTo(value: string | number): SmsFilter {
    return this.createFilter(value, "<=");
  }

  notEqualTo(value: string | number): SmsFilter {
    return this.createFilter(value, "!=");
  }

  like(value: string): SmsFilter {
    return this.createFilter(value, "LIKE");
  }

  inValues(values: (string | number)[]): SmsFilter {
    const placeholders = values.map(() => "?").join(",");
    const clause = this.previousFilter
      ? `${this.previousFilter} ${this.column} IN (${placeholders})`
      : `${this.column} IN (${placeholders})`;
    return new SmsFilter(clause, [
      ...this.previousFilterArgs,
      ...values.map(String),
    ]);
  }

  between(from: string | number, to: string | number): SmsFilter {
    const clause = this.previousFilter
      ? `${this.previousFilter} ${this.column} BETWEEN ? AND ?`
      : `${this.column} BETWEEN ? AND ?`;
    return new SmsFilter(clause, [
      ...this.previousFilterArgs,
      String(from),
      String(to),
    ]);
  }
}

/**
 * Canonical SMS message aligned with `expo-sms-listener` (`originatingAddress`, `body`, `timestamp`).
 */
export interface SmsMessage {
  id?: string | null;
  originatingAddress: string;
  body: string;
  timestamp: number;
  subscriptionId?: number | null;
  dateSent?: number | null;
  read?: boolean | null;
  type?: number | null;
}

export type SmsReadErrorCode =
  | "PERMISSION_DENIED"
  | "MODULE_UNAVAILABLE"
  | "CONTEXT_UNAVAILABLE"
  | "CURSOR_NULL"
  | "QUERY_FAILED"
  | "CURSOR_READ_FAILED"
  | "UNKNOWN";

export class SmsReadError extends Error {
  readonly code: SmsReadErrorCode;
  readonly nativeCode: string | null;
  readonly cause?: unknown;

  constructor(params: {
    code: SmsReadErrorCode;
    message: string;
    nativeCode?: string | null;
    cause?: unknown;
  }) {
    super(params.message);
    this.name = "SmsReadError";
    this.code = params.code;
    this.nativeCode = params.nativeCode ?? null;
    this.cause = params.cause;
  }
}

export interface SmsReadFailureClassification {
  readonly code: SmsReadErrorCode;
  readonly permissionDenied: boolean;
  readonly message: string;
}

/**
 * Canonical arguments passed to Android native getInboxSms query.
 */
export interface NativeInboxSmsArgs {
  columns: string[];
  selection?: string;
  selectionArgs?: string[];
  sortOrder: string;
  limit: number;
  box?: "inbox" | "sent" | "draft" | "all";
  subscriptionId?: number;
}

/**
 * Options accepted by getInboxSms, providing 1:1 parity with Totals' getInboxSms.
 */
export interface GetInboxSmsOptions {
  columns?: (SmsColumnType | string)[];
  filter?: SmsFilter | { selection: string; selectionArgs: (string | number)[] };
  sortOrder?: (OrderBy | string)[] | string;
  limit?: number;
  box?: "inbox" | "sent" | "draft" | "all";

  // Query filtering parameters matching Totals query arguments
  sinceTimestamp?: number;
  beforeTimestamp?: number;
  addresses?: string[];
  subscriptionId?: number;
}

/**
 * Options accepted by `scanInboxSmsInBatches`.
 */
export interface ScanInboxSmsInBatchesOptions extends GetInboxSmsOptions {
  batchSize?: number;
  collectResults?: boolean;
  reader?: (options: GetInboxSmsOptions) => Promise<SmsMessage[]>;
  onBatch?: (
    batch: SmsMessage[],
    batchIndex: number,
  ) => Promise<boolean | void> | boolean | void;
}
