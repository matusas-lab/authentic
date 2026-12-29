# Authentic — Updated MVP Implementation Roadmap

## Project objective

Build **Authentic** as an offline-first bank SMS financial monitoring application for Ethiopian businesses, translating Totals' proven financial engine into Expo + TypeScript + Tamagui + Legend-State v2 + MMKV v4 + Supabase.

The complete MVP allows a **Business** **Owner** and **Branch** **Cashiers** to:

- Collect historical and incoming **Bank SMS** messages from the owner's Android phone.
- Parse messages into normalized **Transactions** with deterministic **Source Fingerprints** (`source_fingerprint`).
- Persist transactions, **Accounts**, and **Failed Parses** synchronously offline via **Legend-State v2** + **MMKV v4** (`ObservablePersistMMKVv4`).
- Support **Cash Wallet** (`bank_id = 100`) manual Income/Expense entries and Totals' synthetic Cash `CREDIT` counterpart on ATM withdrawals.
- Display Totals-parity transaction cards, account balances, and financial summaries in **Tamagui** (dark theme per [docs/design-reference/README.md](file:///d:/_Web_Dev/side-projects/authentic/docs/design-reference/README.md)).
- Synchronize local transactions and accounts with **Supabase** via Legend-State v2 Generic Remote Persistence (`pluginRemote`) against the **Active Business Context** (`active_business_id`, `active_branch_id`).
- Authenticate Owners using Google OAuth, create a **Business** with a `Main Branch`, and enforce multi-tenant RLS.
- Create **Cashier** staff accounts (Business code + Username + Password) and deliver real-time sanitized payment **Verification Notifications** via Supabase Realtime Broadcast while strictly concealing owner `current_balance` on cashier devices.
- Search, filter, and export periodic/lifetime business transaction reports to Excel (`.xlsx`).

The implementation prioritizes the actual financial logic and edge cases handled by the Totals Flutter application (`D:\_Web_Dev\side-projects\rn-demo\totals-playstore-version-latest\app\lib\`) wherever that logic applies to Authentic.

---

# 1. Fixed technology stack

| Layer                | Technology                                                                                            |
| -------------------- | ----------------------------------------------------------------------------------------------------- |
| Mobile application   | Expo SDK 57                                                                                           |
| Navigation           | Expo Router (`src/app/`)                                                                              |
| UI & Styling         | Tamagui (`^3.3.3`, dark tokens in `docs/design-reference/README.md`)                                  |
| Forms & Validation   | React Hook Form + Zod + `@hookform/resolvers`                                                         |
| Language             | TypeScript (`snake_case` DB models derived from `database.types.ts`)                                  |
| State management     | Legend-State v2 (`@legendapp/state` `^2.1.15`)                                                        |
| Local persistence    | MMKV v4 (`react-native-mmkv` `^4.3.2` + `react-native-nitro-modules`)                                 |
| Backend              | Supabase (PostgreSQL + Auth + Realtime Broadcast)                                                     |
| Owner authentication | Supabase Auth (Google OAuth)                                                                          |
| Database types       | Supabase-generated `src/lib/supabase/database.types.ts` (`TEXT + CHECK` + colocated `as const` maps)  |
| SMS collection       | `modules/sms-reader` (`getInboxSms`) + `expo-sms-listener`                                            |
| SMS parsing          | `src/services/sms_service.ts` + `src/utils/pattern_parser.ts`                                         |
| Remote persistence   | Legend-State v2 Generic Remote Persistence (`pluginRemote: { get, set }`, `offlineBehavior: 'retry'`) |
| Notifications        | `expo-notifications`                                                                                  |
| Excel export         | Expo-compatible XLSX generation and file sharing                                                      |

Do not migrate to Legend-State v3 (`syncedSupabase`).

Do not introduce TinyBase, WatermelonDB, PowerSync, Redis, or another synchronization framework.

## 1.1 MMKV v4 requirements (Legend-State persistence) & Auth storage

Use MMKV v4 (`ObservablePersistMMKVv4`) for all Legend-State persistence across the app, replacing `@react-native-async-storage/async-storage` everywhere except Supabase Auth `auth.storage` in `src/lib/supabase/client.ts` and `src/lib/supabase/supabase.web.ts` (which intentionally keep `AsyncStorage` per Milestone 4 decision, enforced via an explicit two-file allowlist in `eslint.config.js`). There is no production customer data requiring migration.

Use MMKV v4 with its Nitro Modules dependency. Test native behavior with a development build or physical Android device (`npx expo run:android` / EAS development build), not Expo Go.

Important compatibility requirement:

`@legendapp/state@2.1.15`'s built-in `ObservablePersistMMKV` calls `new MMKV()` and `.delete()`, which crashes on `react-native-mmkv@4.x` (`createMMKV()` and `.remove()`). Always use a custom `ObservablePersistMMKVv4` adapter in `src/repositories/` backed by `createMMKV()` and `.remove()`.

The desired outcome is:

**Legend-State v2 observables (`src/providers/`) → Repositories & Persistence (`src/repositories/`) → MMKV v4 (`ObservablePersistMMKVv4`) + Supabase (`pluginRemote`).**

## 1.2 Architecture layers & persistence responsibility

Follow Totals' 1:1 directory and layer structure in idiomatic functional TypeScript (see [ADR 0001](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0001-totals-parity-and-providers-convention.md) and [ADR 0003](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0003-legend-state-v2-mmkv4-sync-and-bootstrap.md)):

- **`src/models/`**: Strictly pure (`snake_case` `Tables<T>`, `TablesInsert<T>`, `TablesUpdate<T>` from `database.types.ts`, colocated `as const` constant maps & derived TS unions + Zod schemas, `create<Entity>()` factories, and pure domain helpers). Never import Legend-State, MMKV, or Supabase here.
- **`src/repositories/`**: Persistence & sync boundary (`ObservablePersistMMKVv4`, shared `createSupabaseRemotePlugin`, and Totals repository logic such as `transaction_repository.ts` and `account_repository.ts` for auto-categorization, `Africa/Addis_Ababa` calendar buckets, and Supabase/MMKV reads & writes).
- **`src/providers/`**: Legend-State v2 observables (`transactionProvider$`, `accountProvider$`, `businessProvider$`, `autoCategoryRuleProvider$`, `loanDebtProvider$`, `failedParseProvider$`), `persistObservable` bindings, and `computed()` aggregations. Never use `src/store/` or generic store naming.
- **`src/services/` & `src/utils/`**: SMS collection, classification, regex parsing, account identity normalization, duplicate detection, and reparsing.
- **`src/bootstrap/app_bootstrap.ts`**: Functional TypeScript port of `app_bootstrap.dart` (`BootstrapPhase`, `BootstrapFailure`, `bootstrapApp({ onPhaseChanged })`, `runCritical`, `runNonFatal`), called by `src/app/_layout.tsx` (hiding splash only when ready or rendering Tamagui recovery UI), with its storage/MMKV initialization step reused by `index.ts` (`ExpoSmsListenerBackground`).

Keep `transaction_source_sms` strictly local-only in MMKV v4 (never synced remotely). The application must remain 100% functional offline, and a locally persisted transaction must never depend on a successful Supabase request.

---

# 2. Reference implementation — Totals Flutter application

## Objective

Use the Totals Flutter application (`D:\_Web_Dev\side-projects\rn-demo\totals-playstore-version-latest\app\lib\`) as the canonical reference implementation throughout development. Before creating, editing, or translating any file in Authentic, inspect its corresponding Dart source file and dependencies (bottom-up Transitive Dependency Translation — no stubbed imports or commented-out repository calls).

### 2.1 Execution path & UI reference

Follow the execution path:

**Screens (`src/app/`) → Providers (`src/providers/`) → Services (`src/services/`) → Repositories (`src/repositories/`) → MMKV v4 / Supabase**

For all UI screens, sheets, cards, and dark-theme tokens, follow [docs/design-reference/README.md](file:///d:/_Web_Dev/side-projects/authentic/docs/design-reference/README.md) (`01`–`31`) and the Form Management Standards in `AGENTS.md` (Tamagui + React Hook Form + Zod + `@hookform/resolvers`).

### 2.2 Business logic to translate

Prioritize existing Totals logic that applies to Authentic:

1. Historical SMS retrieval (`modules/sms-reader` `getInboxSms` with full Totals filtering parity).
2. Realtime & headless SMS collection (`expo-sms-listener` per [docs/expo-sms-listener.md](file:///d:/_Web_Dev/side-projects/authentic/docs/expo-sms-listener.md) + `index.ts`).
3. Message classification (`sms_message_classifier.ts`).
4. Bank SMS parsing (`pattern_parser.ts`).
5. Transaction normalization & fee/VAT decomposition (`vat`, `service_charge`).
6. Duplicate transaction prevention (3-stage check: `source_fingerprint` / `source_message_id`, exact `reference`, Dashen exact amount+balance, plus 2-minute anchored reparse window).
7. Bank/account identification (`account_identity.ts`, masked accounts `1****4623`, `is_default` fallback, `owner_assignment_source`).
8. Dual-SIM attribution (`sms_subscription_id` / `source_subscription_id`).
9. Transaction date and time interpretation (`Africa/Addis_Ababa` calendar buckets `year`, `month`, `day`, `week`).
10. Balance extraction, account updates, and Cash Wallet (`bank_id = 100`) + ATM withdrawal synthetic Cash `CREDIT` leg.
11. Failed parsing diagnostics and historical reparsing (`failed_parses`, `account_transaction_reparse_service.ts`).
12. Transaction ordering, search, filtering, and aggregation (`computed()` snapshots, `TransactionTotals`, `TransactionTrendSeries`).
13. Currency and number formatting.
14. Data export and report calculations.

### 2.3 Database naming, index conventions, and exclusions

Preserve Totals table names when the business meaning matches, using `snake_case` columns matching `src/lib/supabase/database.types.ts` and `GLOSSARY.md` terminology (`Business` / `Branch` replacing `Profile`).

- **Enum strategy:** Keep `TEXT + CHECK (...)` constraints in Postgres and colocate Totals `as const` constant maps, derived TypeScript unions, and Zod enums in `src/models/` (per `AGENTS.md` and `ADR 0003`).
- **Index naming convention:** Follow Totals' `idx_<table>_<columns>` naming convention (e.g., `idx_transactions_business_reference`, `idx_categories_name_flow`, `idx_categories_builtInKey`) rather than verbose `uq_*` names.

| Existing Totals table                                                                                                                                                                            | Authentic decision                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `transactions`                                                                                                                                                                                   | Retain (`type` `'CREDIT'`\|`'DEBIT'`, `vat`, `service_charge`, writable `smallint` `year`/`month`/`day`/`week`, `flow_type`, `business_id`, `branch_id`, `source_fingerprint`, `source_subscription_id`, `owner_assignment_source`) |
| `accounts`                                                                                                                                                                                       | Retain (`account_number_masked`, `account_match_key`, `is_default`, `sms_subscription_id`, `business_id`, `branch_id`)                                                                                                              |
| `banks`                                                                                                                                                                                          | Retain (read-only Supabase catalog + bundled JSON seed, including CBE, Awash, BOA, Dashen, Telebirr, and Cash Wallet `id = 100`)                                                                                                    |
| `sms_patterns`                                                                                                                                                                                   | Retain (read-only Supabase catalog + `assets/sms_patterns.json` fallback)                                                                                                                                                           |
| `failed_parses`                                                                                                                                                                                  | Retain (diagnostic inspection & regex reparsing)                                                                                                                                                                                    |
| `categories`                                                                                                                                                                                     | Retain (business chart of accounts)                                                                                                                                                                                                 |
| `transaction_source_sms`                                                                                                                                                                         | Retain strictly **local-only** in MMKV v4 (never synced remotely)                                                                                                                                                                   |
| `auto_category_rules`                                                                                                                                                                            | Retain (counterparty classification via `normalized_counterparty`)                                                                                                                                                                  |
| `loan_debt_entries`                                                                                                                                                                              | Retain schema/sync foundation (Kireda UI deferred to Milestone 7b / post-MVP)                                                                                                                                                       |
| `loan_debt_repayments`                                                                                                                                                                           | Retain schema/sync foundation (Kireda UI deferred to Milestone 7b / post-MVP)                                                                                                                                                       |
| `profiles`                                                                                                                                                                                       | Replace with `businesses`, `branches`, `business_members`, `branch_memberships` (`active_business_id`, `active_branch_id`)                                                                                                          |
| `user_accounts`, `budgets`, `auto_category_prompt_dismissals`, `receiver_category_mappings`, `reimbursement_allocations`, `sync_destinations`, `sync_rules`, `sync_outbox`, `sync_runtime_locks` | **Exclude** (Legend-State `pluginRemote` replaces `SyncEnqueuer`; `Budget` and `Shared` Totals tabs are excluded from Authentic)                                                                                                    |

---

# 3. Milestone 0 — Database schema foundation and generated types ✅ (Mostly Done — 3 Pre-M3 Checks Open)

- [x] Schema designed and verified against Totals conventions (`16` tables in `public`: `accounts`, `auto_category_rules`, `banks`, `branch_memberships`, `branches`, `business_members`, `businesses`, `categories`, `device_assignments`, `device_bank_accounts`, `devices`, `failed_parses`, `loan_debt_entries`, `loan_debt_repayments`, `sms_patterns`, `transactions`).
- [x] RLS enabled on all `16` tables with temporary pre-auth `dev_*_all` policies for Milestone 3 testing.
- [x] TypeScript types generated in `src/lib/supabase/database.types.ts` and verified with `tsc`.
- [ ] **Pre-M3 Supabase verification checks:**
  1. Confirm `failed_parses.id` is migrated from `bigint` (`number` in current `database.types.ts`) to client-mintable `uuid` (`string`) and regenerate `database.types.ts`.
  2. Confirm unique index `idx_transactions_business_reference` on `transactions(business_id, reference)` (using Totals `idx_*` naming, not `uq_*`).
  3. Confirm Cash Wallet (`id = 100`) is seeded in `public.banks` alongside CBE, Awash, BOA, Dashen, and Telebirr.

---

# 4. Milestone 1 — Local SMS Engine, Repositories, Providers & Bootstrap (Pre-Auth, Offline)

**Objective:** Build the complete offline Totals-parity ingestion, persistence, and state engine before UI screens (M2) and Supabase remote sync (M3). Must run 100% offline with zero Supabase dependency.

### Priority Focus & Core Capabilities

1. **Pure `snake_case` Models (`src/models/`):** Derive entity types from `database.types.ts` (`Tables<T>`, `TablesInsert<T>`, `TablesUpdate<T>`), colocate Totals `as const` maps (including `manualOwnerAssignment`, `automaticOwnerAssignment`, `defaultOwnerAssignment`, `conflictingOwnerAssignment`), Zod schemas, `create<Entity>()` factories, and pure domain helpers.
2. **Repositories & MMKV v4 (`src/repositories/`):** Implement `ObservablePersistMMKVv4` (`createMMKV()`, `.remove()`), `transaction_repository.ts`, `account_repository.ts`, `failed_parse_repository.ts`, `transaction_source_sms_repository.ts`, and `auto_category_rule_repository.ts`. Eliminate `@react-native-async-storage/async-storage` (including migrating `src/lib/supabase/client.ts` auth storage to MMKV v4).
3. **Legend-State v2 Providers (`src/providers/`):** Replace legacy `src/providers/store.ts` and `src/providers/smsStore.ts` with `transaction_provider.ts` (`transactionProvider$`), `account_provider.ts` (`accountProvider$`), `business_provider.ts` (`businessProvider$`), `failed_parse_provider.ts` (`failedParseProvider$`), `auto_category_rule_provider.ts`, and `loan_debt_provider.ts`.
4. **Bootstrap & Headless/Foreground Lifecycle (`src/bootstrap/app_bootstrap.ts`):** Functional port of `app_bootstrap.dart` wired into `src/app/_layout.tsx` (splash gating + Tamagui `BootstrapFailure` UI) and reused by `index.ts` (`ExpoSmsListenerBackground`). Initialize deterministic dev `Business` + `Main Branch` in `business_provider$` / MMKV for pre-auth use.
5. **SMS Capture, Parsing & Account Attribution:**
   - Full `modules/sms-reader` `getInboxSms` query filtering + `account_identity.ts` (Ethiopian phone normalization, masked account matching `1****4623`, `is_default` fallback).
   - Fix `sms_service.ts` (`registerIncomingSmsListener` per `docs/expo-sms-listener.md`, wire `processMessageInternal` to real repositories/providers, Cash Wallet `bank_id = 100` + ATM synthetic `CREDIT` leg, Totals-parity local transaction notifications).
   - Fix the 4 failing tests in `src/services/__tests__/sms_service.test.ts` and add parity tests for providers/repositories.
   - Port `account_transaction_reparse_service.ts` for reprocessing `failed_parses` and historical batches.
   - Implement `AppState` foreground resume catch-up (`syncMissedBankSmsSinceLastCatchup`).

### Progress & Status (Verified Against Repo)

- [x] Custom native module `modules/sms-reader` created with Kotlin `ContentResolver` implementation and Expo SDK 57 Web fallback (`registerWebModule`).
- [x] Memory-safe cursor windowing and batch limits implemented in Kotlin.
- [x] Skeleton headless JS task registration in `index.ts` (`ExpoSmsListenerBackground` — currently calls legacy `smsStore.ts`, needs wiring to `app_bootstrap` + `sms_service.ts`).
- [x] `src/utils/sms_message_classifier.ts`, `src/utils/pattern_parser.ts`, `src/utils/sms_transaction_source.ts`, `src/utils/transaction_duplicate_detector.ts`, `src/constants/cash_constants.ts`, `src/models/transaction_source_sms.ts` created (`20/24` Jest tests passing).
- [ ] Implement `src/repositories/observable_persist_mmkv_v4.ts` (`ObservablePersistMMKVv4`) and migrate `src/lib/supabase/client.ts` auth storage off `AsyncStorage`.
- [ ] Refactor `src/models/` (`transaction.ts`, `account.ts`, `bank.ts`, `business.ts`, `branch.ts`, `failed_parse.ts`, `auto_category_rule.ts`, `loan_debt_entry.ts`, `loan_debt_repayment.ts`) to `snake_case` `database.types.ts` types + Totals constants & pure helpers.
- [ ] Port `account_identity.dart` to `src/utils/account_identity.ts`.
- [ ] Implement `src/repositories/` (`transaction_repository.ts`, `account_repository.ts`, `failed_parse_repository.ts`, `transaction_source_sms_repository.ts`, etc.).
- [ ] Implement `src/providers/` (`transaction_provider.ts`, `account_provider.ts`, `business_provider.ts`, `failed_parse_provider.ts`) and remove legacy `store.ts` / `smsStore.ts`.
- [ ] Implement `src/bootstrap/app_bootstrap.ts` (including deterministic dev `Business` + `Main Branch` seed) and wire into `src/app/_layout.tsx` and `index.ts`.
- [ ] Fix `registerIncomingSmsListener` & wire `processMessageInternal` in `src/services/sms_service.ts` (including Cash Wallet `bank_id = 100` ATM leg, local notifications, and fixing the 4 failing tests in `sms_service.test.ts`).
- [ ] Implement `AppState` foreground resume catch-up (`syncMissedBankSmsSinceLastCatchup`).
- [ ] Port `account_transaction_reparse_service.dart` to `src/services/account_transaction_reparse_service.ts`.

---

# 5. Milestone 2 — Local Totals UI (`Home`, `Money`, `Business Settings`)

**Objective:** Build Authentic's local offline UI in Tamagui (`observer()`) + React Hook Form + Zod matching Totals' single-phone experience (`docs/design-reference/README.md` screenshots `01`–`31`), backed exclusively by local MMKV observables.

### In-Scope Totals Screens & Flows

- **Navigation Shell:** `Home`, `Money` (`Activity` | `Accounts`), and `Business Settings` (`You`). Totals' **Budget** and **Shared** tabs are explicitly excluded.
- **Home (`src/app/index.tsx`):**
  - Empty / Onboarding Gate (`GET STARTED` card when 0 accounts registered; suppresses financial totals until ≥1 account exists).
  - Populated Dashboard: `TOTAL BALANCE` card (privacy eye toggle, Today / This Week breakdown), quick actions (`Expense` / `Income` for Cash Wallet `bank_id = 100`), `Today` transactions list + catch-up refresh, and `Income vs Expense` (`7D` / `30D`) chart.
- **Money > Accounts & Detail Flows:**
  - `Accounts` 2-column grid (configured bank cards + `DetectedBanksWidget` auto-discovered banks with `+ Tap to add`).
  - `AddAccountSheet` (Tamagui `Sheet` + RHF + Zod validation, prefilled bank & holder name, `Sync SMS History` switch; `is_default` and dual-SIM slot selection UI deferred post-MVP).
  - `BankDetailView` (bank balance summary, Cash Wallet quick actions `Expense` / `Income` / `Clear Wallet` / `Set Amount`, `AccountsSummaryList` with live reparse progress, `Other transactions`).
  - `AccountDetailPage` (search by counterparty/reference, `All | Credits | Debits`, date range & category filters, multi-select delete, `CategorizeTransactionSheet`, `AccountActionsSheet`).
  - `AccountReparseSheet` & `AccountReparseResultPage` (`Imported` vs `Removed duplicates` audit inspector).
- **Money > Activity:** Searchable/paginated ledger + summary metrics bar + `FilterTransactionsSheet` + `TransactionDetailsSheet` (including `View Original SMS` from local `transaction_source_sms`; `Financial Health` score card deferred post-MVP).
- **Business Settings (`You`):** Preferences (Theme, Calendar `GC`/`EC`, Categories, Notifications, Failed Parsings inspector).

---

# 6. Milestone 3 — First Supabase Synchronization (Pre-Auth `pluginRemote`)

**Objective:** Prove that Legend-State v2 Generic Remote Persistence (`pluginRemote: { get, set }` + `offlineBehavior: 'retry'`) synchronizes locally persisted records to Supabase against `dev_*_all` policies before Milestone 4 Auth/RLS hardening.

### Scope & Invariants

- **Shared `createSupabaseRemotePlugin` (`src/repositories/supabase_remote_plugin.ts`):** Used by `transactionProvider$`, `accountProvider$`, `autoCategoryRuleProvider$`, `loanDebtProvider$`, and `failedParseProvider$` (unpaused against the deterministic dev `Business` + `Main Branch` initialized in `app_bootstrap.ts` / `businessProvider$`).
- **Client-read-only catalogs (`banks` & `sms_patterns`):** `SELECT`-only RLS for mobile clients (updated by developers in Supabase via git-validated upserts from `assets/sms_patterns.json` and bank seed data—never hard-deleted, soft-disabled via `is_active = false`). On bootstrap/foreground, clients run an in-flight-deduplicated incremental fetch (`updated_at > last_synced_at`) into MMKV v4 with per-row Zod + `new RegExp` validation (skipping malformed rows without wiping valid cache), bundled JSON assets as offline fallback, and `bank_id = 100` (Cash Wallet) preserved for FK integrity. New patterns apply to incoming SMS and manual reparses.
- **Local-only boundary:** `transaction_source_sms` has **no** `pluginRemote` and never leaves the device.
- **Idempotency & offline retry:** Offline creations/updates queue in MMKV v4, survive app restarts, retry on reconnect, and deduplicate via `(business_id, source_fingerprint)` and `idx_transactions_business_reference`.

---

# 7. Milestone 4 — Owner Authentication, Business Onboarding, and RLS

**Objective:** Connect the synchronization flow to authenticated Business Owners and replace pre-auth `dev_*_all` policies.

- **Owner Google Login:** Supabase Auth with Hybrid Google Sign-In (native `@react-native-google-signin/google-signin` + `signInWithIdToken` when Google Play Services is available, automatic `signInWithOAuth` + `WebBrowser.openAuthSessionAsync` fallback when `PLAY_SERVICES_NOT_AVAILABLE`), with session persistence via `AsyncStorage` in `src/lib/supabase/client.ts`.
- **Business Onboarding:** Atomic creation via `SECURITY INVOKER` Postgres RPC (`onboard_owner_business`) of `Business`, `Main Branch`, Owner `business_members` / `branch_memberships`, and `tracking_started_at`, clearing `DEFAULT_PREAUTH_BUSINESS_ID` local dev seed data on first onboarding.
- **Auth → Business Context Bridge (`src/services/business_context_bridge.ts`):** Loads the Owner's active `businesses`, `branches`, and user-scoped `branch_memberships` post-sign-in (with MMKV offline fallback when Supabase is unreachable), signals `needsOnboarding` when no business exists, gates `pluginRemote` / `flushPendingRemoteSync` when `activeBusinessId` is `null` or `DEFAULT_PREAUTH_BUSINESS_ID`, and resets context on sign-out.
- **Owner Device Registration & Heartbeat (`M4T8`):** Non-fatal background registration of the Owner's `sms_source` device into `public.devices` + `public.device_assignments` (and `last_seen_at` updates) using a `SecureStore`-persisted `device_key` (MMKV fallback) with a partial unique index `idx_devices_business_device_key` on `(business_id, device_key) WHERE device_key IS NOT NULL` for idempotent upserts, populated from `getDeviceContextSummary()` + `Device.deviceName`. Persists `active_device_id` locally in MMKV and retries on foreground/reconnect without blocking offline usage. Built behind a clean `device_registration_service` + `device_repository` seam so `device_bank_accounts` mapping can be added post-MVP without rewrites.
- **Business Suspension & Subscription-Ready Entitlement Seam (`M4T9`):** Align `src/models/business.ts` `BUSINESS_STATUSES` (`'active' | 'suspended'`) with `public.businesses.status` (`businesses_status_check`), add `suspension_reason` (`'subscription_expired' | 'payment_failed' | 'admin_suspended' | null`) + `suspended_at` columns, and protect `status`/`suspension_reason`/`suspended_at` from owner self-reactivation in Postgres (`BEFORE UPDATE` trigger / RLS). Keep `fetchBusinesses()` status-agnostic so existing suspended businesses sync to local MMKV without triggering re-onboarding (`needs_onboarding`), refresh active business status on foreground/reconnect, expose `isBusinessSuspended$` / `canUsePaidFeatures$` selectors to gate paid cloud features (preserving local offline ledger/SMS core) with server-side RLS enforcement, and render the live `Active` / `Suspended` status + owner-only reactivation request card in `SettingsTab`—keeping `businesses.status` as the enforcement projection for a future `subscriptions` table.
- **Multi-Tenant RLS:** Strict row-level policies enforcing `business_id` (`private.get_my_business_ids`), `branch_id` (`private.can_access_branch` on `devices`, `accounts`, and `transactions` — full business access for `owner`/`admin`, `branch_memberships` or `branch_id IS NULL` for `manager`/`cashier`/`viewer`), and role boundaries.

---

# 8. Milestone 5 — Staff Creation and Cashier Authentication

**Objective:** Allow Owners to create Cashier accounts with usernames and passwords (no email required) and enforce Cashier privacy rules.

- Owner creates cashiers with username + temporary password (resolved via `businesses.normalized_code`).
- Cashier login form (Tamagui + RHF + Zod): Business code + Username + Password.
- **Cashier Device Registration:** Reuse `device_registration_service` via a `SECURITY DEFINER` RPC on Cashier login to upsert `cashier_terminal` into `public.devices` + `public.device_assignments` while keeping `devices` RLS restricted to `owner`/`admin`/`manager`.
- **Strict Role-Based `current_balance` Concealment:** Mask/omit account balances (`current_balance`, `balance`, lifetime revenue) on Cashier sessions at both RLS/projection and UI layers.

---

# 9. Milestone 6 — Supabase Broadcast and Real-Time Cashier Verification

**Objective:** Real-time transaction delivery from Owner SMS-source devices to Cashier checkout devices using Supabase Realtime Broadcast.

- Database trigger / broadcast dispatches curated payload explicitly excluding owner `current_balance` and account balances.
- Private business/branch channel authorization.
- **Cashier Verification Notification:** High-priority heads-up lock-screen notification (`expo-notifications`) with haptic vibration and sound displaying `{ sender, amount, currency, bank, reference, time }` for rapid checkout verification.
- **Cashier Daily Sales Summary:** Today's direct sales total and transaction count only (no lifetime totals).
- **Deferred Background Sync & Closed-App Push Evaluation:** Revisit adding `expo-background-task` + `expo-task-manager` (WorkManager / `BGTaskScheduler`, ≥15 min deferrable OS schedule) if an offline SMS-source device killed by the OS must flush queued MMKV mutations to Cashier devices without reopening the app or receiving a new SMS; also pair Realtime Broadcast with remote push notifications (`expo-notifications` + FCM/APNs via Edge Function) for closed Cashier devices.

---

# 10. Milestone 7 — Periodic Reporting, Advanced Filtering, and Excel Export

**Objective:** Timezone-aware (`Africa/Addis_Ababa`) reporting using pre-computed `year`/`month`/`day`/`week` calendar buckets and `.xlsx` export.

- Reporting periods: Today, Yesterday, Last 7 days, Last 30 days, Current month, Custom range, Lifetime (Owner).
- Indexed/paginated Supabase queries and Excel `.xlsx` workbook generation with zero private `transaction_source_sms` or unauthorized balance data exported.

---

# 11. Milestone 7b / Post-MVP — Credit Sales ("Kireda") Ledger, Settlement Linking & Multi-Device Bank Mapping

**Objective:** Build customer credit sales (_Kireda_) workflows on top of the `loan_debt_entries`, `loan_debt_repayments`, and `flow_type` (`'DIRECT_SALE'` vs `'DEBT_SETTLEMENT'`) schema foundation already retained in Milestones 0–3, and extend device registration for multi-SMS-source setups.

- Customer credit ledger UI (`loan_debt_entries`), customer statements, and collection reminders.
- Linking incoming bank transfers to open receivables (`loan_debt_repayments`) and tagging settled transfers as `'DEBT_SETTLEMENT'` so they decrement receivables without double-counting daily sales revenue.
- **Multi-SMS-Source Device Bank Mapping (`device_bank_accounts`):** Layer per-device bank account linking onto `device_registration_service` when businesses operate multiple `sms_source` phones.

---

# 12. Final MVP Definition of Done

1. Owner Google sign-in + Business & Main Branch creation.
2. Owner SMS-source device registration & historical SMS import (`modules/sms-reader` `getInboxSms`).
3. Incoming foreground + headless SMS collection (`expo-sms-listener` + `index.ts` + `app_bootstrap.ts`).
4. Shared Totals-parity parsing pipeline + Cash Wallet (`bank_id = 100`) + `account_transaction_reparse_service.ts`.
5. Synchronous local persistence with Legend-State v2 + `ObservablePersistMMKVv4` (`AsyncStorage` for Supabase Auth Storage).
6. Deterministic `source_fingerprint` + `idx_transactions_business_reference` deduplication.
7. Tamagui Totals-parity UI (`Home`, `Money`, `Business Settings`, excluding `Budget`/`Shared`).
8. Offline-capable Legend-State v2 `pluginRemote` sync to Supabase surviving app restarts.
9. Staff account creation + Cashier login (`Business code + Username + Password`).
10. Real-time Broadcast + Cashier Verification Notification with haptics + strict `current_balance` concealment.
11. Cashier daily-only summary vs Owner lifetime & periodic summaries (`Africa/Addis_Ababa`).
12. Excel (`.xlsx`) report export.
