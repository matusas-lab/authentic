# sms-reader (Custom Expo Module)

The `sms-reader` module is Authentic's custom native Android module for querying historical SMS messages from the device's Telephony ContentProvider, built with 1:1 parity to Totals' `Telephony.instance.getInboxSms`.

Location: [modules/sms-reader/](file:///d:/_Web_Dev/side-projects/authentic/modules/sms-reader/)
Module Index: [modules/sms-reader/index.ts](file:///d:/_Web_Dev/side-projects/authentic/modules/sms-reader/index.ts)

---

## Import Rules

- **NEVER use CommonJS `require()`**: Dynamic `require()` is strictly prohibited.
- **NEVER call `requireNativeModule` directly in application code**: Always import from the module index.
- **Always use ES Module static imports**:
  ```typescript
  import * as SmsReader from "../../modules/sms-reader";
  // or named imports:
  import {
    getInboxSms,
    SmsColumn,
    SmsFilter,
    OrderBy,
    Sort,
  } from "../../modules/sms-reader";
  ```

---

## Core API Reference

### `getInboxSms(options?: GetInboxSmsOptions): Promise<SmsMessage[]>`
Primary method to retrieve SMS messages from the inbox. 1:1 parity with Totals' `Telephony.instance.getInboxSms`.

> **IMPORTANT**: The function name is **`getInboxSms`** (never `getInboxMessages`).

#### Usage Example:
```typescript
import {
  getInboxSms,
  SmsColumn,
  SmsFilter,
  OrderBy,
  Sort,
} from "../../modules/sms-reader";

// Query today's bank SMS with 1:1 Totals parity
const lowerBound = new Date().setHours(0, 0, 0, 0).toString();
const upperBound = Date.now().toString();

const filter = SmsFilter.where(SmsColumn.DATE)
  .greaterThanOrEqualTo(lowerBound)
  .and(SmsColumn.DATE)
  .lessThanOrEqualTo(upperBound);

const messages = await getInboxSms({
  columns: [
    SmsColumn.ID,
    SmsColumn.ADDRESS,
    SmsColumn.BODY,
    SmsColumn.DATE,
    SmsColumn.SUBSCRIPTION_ID,
  ],
  filter,
  sortOrder: [new OrderBy(SmsColumn.DATE, Sort.DESC)],
  limit: 200, // Safe ceiling for low-memory cashier devices
});
```

---

### `scanInboxSmsInBatches(options?: ScanInboxSmsInBatchesOptions): Promise<SmsMessage[]>`
Memory-safe paginated inbox scan defaulting to `batchSize: 50` (hard-clamped to `1..200`, `MAX_CURSOR_WINDOW_LIMIT = 200`). Deduplicates across timestamp boundaries and optionally invokes `onBatch(batch, batchIndex)` as pages arrive.

```typescript
const messages = await scanInboxSmsInBatches({
  sinceTimestamp: startMs,
  beforeTimestamp: endMs,
  batchSize: 50,
  onBatch: async (batch) => {
    // Process 50 messages per CursorWindow without OOM on 1GB-2GB devices
  },
});
```

---

## Query Options (`GetInboxSmsOptions`)

| Property | Type | Description | Totals Parity |
|---|---|---|---|
| `columns` | `(SmsColumnType \| string)[]` | Projection columns to fetch. Defaults to `[ID, ADDRESS, BODY, DATE]`. | `columns: List<SmsColumn>` |
| `filter` | `SmsFilter \| { selection: string; selectionArgs: (string \| number)[] }` | SQL selection filter built with `SmsFilter.where(...)`. | `filter: SmsFilter?` |
| `sortOrder` | `(OrderBy \| string)[] \| string` | Query sort order. e.g. `[new OrderBy(SmsColumn.DATE, Sort.DESC)]` or `'DESC'`. Defaults to `'date DESC'`. | `sortOrder: List<OrderBy>?` |
| `limit` | `number` | Maximum rows per query, clamped to `1..200` (`MAX_CURSOR_WINDOW_LIMIT = 200`) in both TypeScript and Kotlin. Defaults to `200`. | Totals CursorWindow guard |
| `sinceTimestamp` | `number` | Filter messages received on or after this timestamp (`date >= ?`). | `sinceTimestamp` |
| `beforeTimestamp` | `number` | Filter messages received on or before this timestamp (`date <= ?`). | `beforeTimestamp` |
| `addresses` | `string[]` | Filter by sender address list (`address IN (?, ?)`). | `addresses` |
| `subscriptionId` | `number` | Filter by SIM slot / subscription ID (`sub_id = ? OR subscription_id = ?`). | `subscriptionId` |
| `box` | `'inbox' \| 'sent' \| 'draft' \| 'all'` | Target SMS mailbox. Defaults to `'inbox'`. | Content URI target |

---

## Returned Message Schema (`SmsMessage`)

Aligned 1:1 with `expo-sms-listener`'s `SmsMessage` / `SmsBackgroundTaskData` (`originatingAddress`, `body`, `timestamp`), enriched with inbox metadata (`id`, `subscriptionId`, `dateSent`, `read`, `type`):

```typescript
export interface SmsMessage {
  id?: string | null;
  originatingAddress: string;         // Sender address / short code
  body: string;                       // Raw SMS message content
  timestamp: number;                  // Unix epoch timestamp in milliseconds
  subscriptionId?: number | null;     // Dual-SIM subscription identifier
  dateSent?: number | null;           // Unix epoch timestamp in milliseconds
  read?: boolean | null;
  type?: number | null;
}
```

---

## Filter Builder Reference (`SmsFilter`)

Construct SQL WHERE queries safely without raw SQL concatenation:

```typescript
// 1. Where clause
SmsFilter.where(SmsColumn.ADDRESS).equals('127')

// 2. Chaining with AND
SmsFilter.where(SmsColumn.DATE).greaterThanOrEqualTo(startTime)
  .and(SmsColumn.DATE).lessThanOrEqualTo(endTime)

// 3. IN clause
SmsFilter.where(SmsColumn.ADDRESS).inValues(['CBE', 'Telebirr', 'AwashBank'])

// 4. LIKE clause
SmsFilter.where(SmsColumn.BODY).like('%Credited%')
```

---

## Android Native Verification & Logcat Capture

`modules/sms-reader/android/src/main/java/expo/modules/smsreader/SmsReaderModule.kt` is not exercised by Jest (the JS fallback returns `[]` when the native module is absent). Verify Kotlin/CursorWindow changes on an Android dev build or emulator and capture logs:

```bash
adb logcat -c && adb logcat -v time ReactNativeJS:V ExpoSmsListener:V SmsReader:V *:S | tee .scratch/android-sms.log
```
