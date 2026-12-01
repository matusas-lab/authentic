# 0004: Canonical Bank SMS Seam and Totals-Aligned Ingestion Adapters

Status: accepted

Authentic's Bank SMS ingestion module (`src/services/sms_service.ts`) and Android inbox reader (`modules/sms-reader`) share one canonical `SmsMessage` shape aligned to `expo-sms-listener` (`id`, `originatingAddress`, `body`, `timestamp`, `subscriptionId`, `dateSent`, `read`, `type`), enforce a hard `200`-row `CursorWindow` ceiling across TypeScript and Kotlin, keep Totals' exact function names (`startSmsIngestion`, `processMessage`, `onBackgroundMessage`, `syncTodayBankSms`, `syncMissedBankSmsSinceLastCatchup`, `syncBankSmsRange`, `retryFailedParse`), run against local-substitutable MMKV v4 repositories/providers, and accept optional external ports (`inboxReader`, `smsListener`, `notifier`, `config`, `now`/`sleep`) for testing.

## Considered Options

- **Minimal 3-entry-point `ingestSms` union vs. Totals-named Design 3**: Rejected collapsing all callers into a single `ingestSms` union because keeping Totals' exact function names preserves 1:1 parity with `sms_service.dart` and minimizes translation friction.
- **Thick `ledger` mock port vs. local-substitutable MMKV v4 stand-in**: Rejected wrapping `src/repositories/` and `src/providers/` behind a multi-method mock `ledger` port; running the real repositories/providers against an in-memory MMKV v4 stand-in tests persistence, calendar bucketing, and `batch()` atomicity through one deep seam.
- **Retaining `address`/`date` on `SmsReader` vs. aligning to `expo-sms-listener`**: Aligned `SmsReader` output to `{ originatingAddress, body, timestamp }` (matching `expo-sms-listener`'s `SmsMessage` / `SmsBackgroundTaskData`) so live, headless, catch-up, and inbox paths share one canonical payload without `src/models/types.ts` glue.

## Consequences

- `onBackgroundMessage` reads `SmsBackgroundTaskData` (`{ originatingAddress, body, timestamp }`) via `expo-sms-listener` and retains `modules/sms-reader` (`getInboxSms`) canonical/SIM lookup because `expo-sms-listener` broadcasts omit `id` and `subscriptionId`.
- `modules/sms-reader` clamps every `getInboxSms` query to `<= 200` rows in both TypeScript and Kotlin and exposes `scanInboxSmsInBatches` (default `50`) for safe historical/reparse scans on 1GB–2GB Android devices.
- Shallow/duplicated helpers (`src/models/types.ts`, `eval`-based `src/utils/platform.ts`) are deleted, `SmsMessageClassifier` becomes plain functional exports, and cross-seam bugs (`selectedCategoryIds` → `category_ids`, explicit `banks` + `receivedAt` in `pattern_parser.ts`, `null` return in `bank_sender_matcher.ts`) are fixed inside the ingestion implementation.
