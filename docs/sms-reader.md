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

## Query Options (`GetInboxSmsOptions`)

| Property | Type | Description | Totals Parity |
|---|---|---|---|
| `columns` | `(SmsColumnType \| string)[]` | Projection columns to fetch. Defaults to `[ID, ADDRESS, BODY, DATE]`. | `columns: List<SmsColumn>` |
| `filter` | `SmsFilter \| { selection: string; selectionArgs: (string \| number)[] }` | SQL selection filter built with `SmsFilter.where(...)`. | `filter: SmsFilter?` |
| `sortOrder` | `(OrderBy \| string)[] \| string` | Query sort order. e.g. `[new OrderBy(SmsColumn.DATE, Sort.DESC)]` or `'DESC'`. | `sortOrder: List<OrderBy>?` |
| `limit` | `number` | Maximum number of messages to return (prevents 2MB CursorWindow crashes on low-RAM devices). | Totals batch limit |
| `sinceTimestamp` | `number` | Filter messages received on or after this timestamp (`date >= ?`). | `sinceTimestamp` |
| `beforeTimestamp` | `number` | Filter messages received on or before this timestamp (`date <= ?`). | `beforeTimestamp` |
| `addresses` | `string[]` | Filter by sender address list (`address IN (?, ?)`). | `addresses` |
| `subscriptionId` | `number` | Filter by SIM slot / subscription ID (`sub_id = ? OR subscription_id = ?`). | `subscriptionId` |
| `box` | `'inbox' \| 'sent' \| 'draft' \| 'all'` | Target SMS mailbox. Defaults to `'inbox'`. | Content URI target |

---

## Returned Message Schema (`SmsMessage`)

```typescript
export interface SmsMessage {
  id?: string | number | null;
  _id?: string | number | null;
  address?: string | null;            // Sender address / short code
  originatingAddress?: string | null;
  body?: string | null;               // Raw SMS message content
  date?: number | null;               // Unix epoch timestamp in milliseconds
  timestamp?: number | null;
  dateSent?: number | null;
  sentAt?: number | null;
  read?: boolean | null;
  seen?: boolean | null;
  status?: number | null;
  subject?: string | null;
  subscriptionId?: number | null;     // Dual-SIM subscription identifier
  sub_id?: number | null;
  threadId?: string | number | null;
  type?: number | null;
  serviceCenterAddress?: string | null;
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
