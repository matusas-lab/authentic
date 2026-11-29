# 01: Totals SMS Collection & Ingestion Engine (`sms-reader` & `sms_service.ts`)

**What to build:**
A robust Android SMS collection and parsing engine that ingests, filters, and normalizes bank text messages from Ethiopian financial institutions (CBE, Telebirr, Awash, Dashen, Bank of Abyssinia) into standardized financial payloads, operating both in real time and across historical inbox scans with full Totals query filtering parity.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] Upgrade `modules/sms-reader` Android Kotlin module to support all query parameters from Totals' `getInboxSms`:
  - `limit?: number` and memory-safe cursor windowing for low-RAM devices (1GB–2GB).
  - `sinceTimestamp?: number` (start date) and `beforeTimestamp?: number` (end date).
  - `sortOrder?: 'ASC' | 'DESC'` by date.
  - `addresses?: string[]` (sender filter, e.g. `['127', 'Telebirr', 'CBE', 'AwashBank']`).
  - `subscriptionId?: number` (dual-SIM slot filter).
- [ ] Implement message classification in `src/services/sms_service.ts` distinguishing OTPs, credit deposits, debit expenses, transfers, balance notifications, and non-financial messages.
- [ ] Parse transaction fields matching Totals' regex patterns, extracting `amount`, `reference`, `creditor`, `receiver`, `time`, `current_balance`, `service_charge`, and `vat`.
- [ ] Compute a deterministic 64-bit FNV-1a `source_fingerprint` across historical and real-time sources to guarantee idempotent deduplication.
- [ ] Persist verbatim incoming text to local-only `transaction_source_sms` table for dispute resolution.
- [ ] Hook `expo-sms-listener` background `BroadcastReceiver` and React Native `AppState` foreground resume catch-up (`syncMissedBankSmsSinceLastCatchup`).
- [ ] Unit tests in `sms_service.test.ts` pass using production Ethiopian bank SMS fixtures with zero TypeScript errors.
