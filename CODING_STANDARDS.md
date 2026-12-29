# Authentic Coding Standards

Standards and judgement calls for implementation and `/code-review`. Mechanical checks (`require()`/`eval()` bans, `expo-sqlite` bans, `src/models/` import purity, `src/store/` prohibition, ADR numbering, and test typechecking) are enforced by [eslint.config.js](file:///d:/_Web_Dev/side-projects/authentic/eslint.config.js), [scripts/check-guards.mjs](file:///d:/_Web_Dev/side-projects/authentic/scripts/check-guards.mjs), and [tsconfig.json](file:///d:/_Web_Dev/side-projects/authentic/tsconfig.json) rather than duplicated here.

---

## 1. Totals Behavioral Parity & Transitive Translation

- **Inspect Totals Dart before coding:** Before creating or editing any ported file, read the matching Dart source in `D:\_Web_Dev\side-projects\rn-demo\totals-playstore-version-latest\app\lib\` (and `totals-playstore-version\app\lib\`).
- **Preserve exact semantics:** Mirror Totals' business logic, edge cases, normalization sequences, validation, defaults, cascade-delete rules (e.g., `deleteAccount` deleting account transactions, or all bank transactions when deleting the final account for a bank), and function names (e.g. `startSmsIngestion`, `processMessage`, `onBackgroundMessage`, `syncTodayBankSms`, `syncMissedBankSmsSinceLastCatchup`, `syncBankSmsRange`, `retryFailedParse`). Do not simplify, redesign, or drop edge cases during translation.
- **Bottom-up transitive translation:** When a ported Totals file imports another Totals module, inspect and translate that dependency into its matching `src/` layer rather than leaving commented-out repository calls or stubbed `[]` values. At the start of each UI ticket, inspect both the matching Totals Dart screen and its `transaction_provider.dart` / `utils/` helpers, porting any missing pure helper into `src/utils/` or `src/services/` first.
- **Single source of truth for financial math:** Never compute balances, cashflow totals, or ledger aggregations inline inside `src/app/` or `src/components/` (enforced by `npm run check:guards`). Every screen must read shared `computed()` selectors from `src/providers/` backed by pure Totals-ported helpers in `src/utils/`.
- **Excluded Totals subsystems:** Do **not** port `SyncEnqueuer` (`sync_destinations`, `sync_rules`, `sync_outbox`, `sync_runtime_locks`) or `BackgroundRefreshSignalService` (see [ADR 0002](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0002-supabase-schema-and-totals-exclusions.md) and [ADR 0003](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0003-legend-state-v2-mmkv4-sync-and-bootstrap.md)).
- **Milestone 1 scope boundary:** Keep the single-phone on-device flow first (`home_page.dart` parity: onboarding, historical inbox import, accounts, today's transactions, search). Defer owner-to-cashier broadcast and _Kireda_ UI until Supabase sync is active.

---

## 2. Directory Parity, Functional TypeScript & Domain Models

- **1:1 directory parity (idiomatic functional TS):** Keep Totals' structure under `src/` (`models/`, `repositories/`, `services/`, `providers/`, `utils/`, `constants/`, `bootstrap/`) using plain types, `as const` objects, and module functions instead of Dart-style classes (see [ADR 0001](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0001-totals-parity-and-providers-convention.md)).
- **`snake_case` schema-derived models (`src/models/`):**
  - Derive database-backed entity types from `src/lib/supabase/database.types.ts` (`Tables<T>`, `TablesInsert<T>`, `TablesUpdate<T>`).
  - Colocate `as const` constant maps, derived union types, Zod enums/schemas (when shared), and `create<Entity>()` default factories with client UUIDs.
  - Use `z.iso.datetime({ offset: true })` for new `timestamptz` fields and `.refine()` for DB-enforced cross-column invariants when applicable.
  - Retain Totals' exact constant key names (e.g., `manualOwnerAssignment = 'manual'`, `automaticOwnerAssignment = 'automatic'`, `defaultOwnerAssignment = 'default'`, `conflictingOwnerAssignment = 'conflict'`) unless overridden by [GLOSSARY.md](file:///d:/_Web_Dev/side-projects/authentic/GLOSSARY.md) (`Business`/`Branch` replacing `Profile`) or JS/TS reserved words.
  - Port Totals model methods (`normalizeCategoryIds`, `resolvePrimaryCategoryId`, `selectedCategoryIds`, `includesCategory`, `displayReference`, `hasManualOwnerAssignment`, immutable update helpers replacing `copyWith`) as pure exported functions.
  - Keep non-database models (`SmsPattern`, local parsing tokens, local-only `TransactionSourceSms`) in `src/models/` as plain TypeScript types/helpers.

---

## 3. State Management, Persistence & Bootstrap (`Legend-State v2` + `MMKV v4`)

- **Legend-State v2 only (`@legendapp/state@^2.1.15`):**
  - Export Totals-matching observables from `src/providers/` (`transactionProvider$`, `accountProvider$`, `businessProvider$`, `failedParseProvider$`, `autoCategoryRuleProvider$`, `loanDebtProvider$`) and `computed()` snapshots (`FinancialHealthSnapshot`, `TransactionTotals`, `TransactionTrendSeries`).
  - Wrap UI components reading observables in `observer()` from `@legendapp/state/react`.
  - Use `.get()` in reactive render contexts (`observer`, `useSelector`, `<Memo>`) and `.peek()` in callbacks, event handlers, and services.
  - Wrap multi-record/multi-field state mutations in `batch(() => { ... })`.
- **Repositories & MMKV v4 (`src/repositories/`):**
  - Use a custom `ObservablePersistMMKVv4` adapter (`createMMKV()` and `.remove()`), never Legend-State's built-in `ObservablePersistMMKV` (which crashes on `react-native-mmkv@4.x`).
  - Sync remote tables via Legend-State v2 Generic Remote Persistence (`persistObservable(obs$, { local, pluginRemote: { get, set }, remote: { offlineBehavior: 'retry', ... } })`), active against `business_id` (`dev_*_all` policies) until Milestone 4 RLS hardening. Keep `transaction_source_sms` strictly local-only in MMKV v4.
- **Bootstrap & Headless JS:**
  - `src/bootstrap/app_bootstrap.ts` (`BootstrapPhase`, `BootstrapFailure`, `bootstrapApp({ onPhaseChanged })`, `runCritical`, `runNonFatal`) runs in `src/app/_layout.tsx` (hiding splash only on `ready`, or rendering a Tamagui recovery view).
  - `index.ts` (`ExpoSmsListenerBackground`) reuses `app_bootstrap.ts`'s core storage/config initialization before calling `onBackgroundMessage`.

---

## 4. SMS Ingestion & Native Module Seams

- **Follow [ADR 0004](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0004-canonical-sms-seam-and-totals-aligned-ingestion.md):**
  - `modules/sms-reader` and `src/services/sms_service.ts` share one canonical `SmsMessage` shape aligned to `expo-sms-listener` (`id`, `originatingAddress`, `body`, `timestamp`, `subscriptionId`, `dateSent`, `read`, `type`).
  - Enforce `limit <= 200` on every `getInboxSms` query in both TypeScript and `SmsReaderModule.kt`, and use `scanInboxSmsInBatches` (default `50`) for historical/reparse scans.
  - `modules/sms-reader` implements full Totals query filtering: date range (`sinceTimestamp`/`beforeTimestamp` & `SmsFilter`), `limit`, `sortOrder`, sender `addresses`, and dual-SIM `subscriptionId`.
  - In `onBackgroundMessage`, read `SmsBackgroundTaskData` (`originatingAddress`, `body`, `timestamp`) and rely on `getInboxSms` canonical/SIM lookup inside `processMessage` because `expo-sms-listener` payloads omit `id` and `subscriptionId`.
  - Keep `src/services/sms_service.ts` running against real MMKV v4 repositories/providers (local-substitutable in Jest) with optional external ports (`inboxReader`, `smsListener`, `notifier`, `config`, `now`/`sleep`) injected for testability.

---

## 5. UI, Design Tokens & Forms (`Tamagui` + `React Hook Form` + `Zod`)

- **Tamagui & dark theme:** Follow [docs/design-reference/README.md](file:///d:/_Web_Dev/side-projects/authentic/docs/design-reference/README.md) (`01`–`31`) for dark-theme color tokens, typography hierarchy, card/sheet anatomy, and Tamagui primitives (`YStack`, `XStack`, `Card`, `Sheet`, `Button`, `Input`, `Switch`, `Checkbox`, `Separator`).
- **Navigation:** Use Expo Router (`src/app/` routes and `_layout.tsx` navigators; `Link`, `router`, `useLocalSearchParams` from `expo-router`). Keep non-route logic outside `src/app/`.
- **Forms:**
  1. Use React Hook Form + `@hookform/resolvers` (`zodResolver`) for all non-trivial forms.
  2. Define Zod schemas separately from UI components and infer form types from Zod (`z.infer<typeof schema>`).
  3. Use `Controller` for Tamagui/React Native controlled inputs and display field-specific validation errors.
  4. Handle async submissions and loading states with `handleSubmit`; keep Supabase/persistence calls in service/repository functions, never UI components.
  5. Reuse validation schemas across shared application boundaries instead of duplicating validation rules.

---

## 6. Testing Strategy

- Test through deep module seams (e.g. `processMessage`, `syncBankSmsRange`, `onBackgroundMessage`, `getInboxSms` with in-memory MMKV v4 + fake external ports) rather than mocking internal helpers or asserting on trivial pass-through mocks.
- **Two-seam Totals parity testing:**
  1. **Pure parity tests (`src/utils/__tests__/`, `src/providers/__tests__/`):** Encode Totals' exact rules (e.g., Cash Wallet excluded from `TOTAL BALANCE`, single-account `latestParsedBalanceAfter`, `INTERNAL_TRANSFER` excluded from credit/debit totals).
  2. **Cross-screen consistency tests (`src/app/__tests__/`):** Seed identical MMKV v4 state and verify `Home`, `Money > Accounts`, and detail views render matching `ETB` totals and counts.
- Every ported Totals rule or bug fix must have an explicit parity test verifying equivalent inputs produce equivalent outputs.
- **Remote-sync test fixtures:** Tests exercising `pluginRemote` / `flushPendingRemoteSync` must use a real authenticated business UUID fixture; reserve `DEFAULT_PREAUTH_BUSINESS_ID` for local-only and sync-gating tests.
