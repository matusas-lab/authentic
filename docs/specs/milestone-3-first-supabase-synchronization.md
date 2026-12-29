# Specification: Milestone 3 — First Supabase Synchronization (Pre-Auth `pluginRemote`)

## Problem Statement

An Owner's offline financial engine (Milestone 1) and local interface (Milestone 2) currently persist **Transactions**, **Accounts**, **Categories**, **Auto-Categorization Rules**, and **Failed Parses** in local MMKV v4 storage, while reading **Banks** and **SMS Patterns** from bundled offline assets. Before introducing Owner Google OAuth and multi-tenant Row-Level Security (Milestone 4), Authentic lacks proven cloud synchronization and over-the-air catalog updates:

1. **No Remote Persistence**: Local providers have no remote sync adapter (`pluginRemote`) wired to Supabase, so offline mutations never queue for cloud upload, survive restarts to retry on reconnect, or deduplicate against Postgres constraints.
2. **Unresolved Schema & Seed Prerequisites**: `failed_parses.id` is still a server-assigned integer instead of a client-mintable UUID, Cash Wallet (`bank_id = 100`) and full Bank catalog rows are missing from Supabase, and the `(business_id, reference)` unique index parity must be confirmed.
3. **Static Bank & SMS Pattern Catalogs**: Supporting a new Bank or fixing a broken SMS Pattern currently requires an app store release because phones cannot pull updates from Supabase.
4. **Privacy & Integrity Risks**: Cloud synchronization must never upload raw local-only Bank SMS bodies, and over-the-air catalog refreshes must never crash the app on malformed rows or drop Cash Wallet (`bank_id = 100`) referenced by Postgres foreign keys.

## Solution

Deliver Milestone 3 — end-to-end pre-auth Supabase synchronization against the deterministic dev **Business** and `Main Branch` (`dev_*_all` policies) alongside safe client-read-only catalog synchronization:

1. **Pre-Milestone-3 Schema & Seed Alignment**:
   - Migrate `failed_parses.id` to client-mintable UUID, confirm `idx_transactions_business_reference` on `transactions(business_id, reference)`, seed Cash Wallet (`bank_id = 100`) and supported Ethiopian Banks in Supabase, and regenerate TypeScript database types.
2. **Shared Remote Persistence (`pluginRemote`)**:
   - Connect `transactionProvider$`, `accountProvider$`, `categoryProvider$`, `autoCategoryRuleProvider$`, and `failedParseProvider$` to Supabase via a shared `pluginRemote` (`get`, `set`, `offlineBehavior: 'retry'`) scoped to the **Active Business Context**.
   - Queue offline creations and updates in MMKV v4 across app restarts, retry automatically on reconnect, and upsert idempotently against natural deduplication keys (`(business_id, source_fingerprint)` and `idx_transactions_business_reference`).
3. **Strict Local-Only Privacy Boundary**:
   - Keep `transaction_source_sms` strictly local-only in MMKV v4 with no `pluginRemote` so raw Bank SMS bodies never leave the device.
4. **Client-Read-Only Catalog Sync (`banks` & `sms_patterns`)**:
   - Maintain `SELECT`-only RLS on `banks` and `sms_patterns` for mobile clients (no client writes).
   - Run an in-flight-deduplicated incremental fetch (`updated_at > last_synced_at`) on app bootstrap and foreground resume into MMKV v4, falling back to bundled JSON assets when offline.
   - Validate each incoming row individually (schema + `RegExp` compilation), skipping malformed rows without crashing or wiping the last-known-good cache, preserving `bank_id = 100`, and soft-deactivating retired rows via `is_active = false`.
   - Provide a git-validated pre-push workflow so developers can safely test and upsert `banks` and `sms_patterns` updates at any time.

## User Stories

1. As an Owner, I want Transactions created or updated while my phone is offline to persist in MMKV v4 and sync automatically to Supabase when connectivity returns, so that no business ledger data is lost.
2. As an Owner, I want queued offline mutations to survive closing and reopening the app before connectivity returns, so that intermittent network outages never drop pending syncs.
3. As an Owner, I want Accounts, Categories, Auto-Categorization Rules, and Failed Parses created offline to sync to Supabase under my Active Business Context, so that my business configuration and diagnostic records are backed up in the cloud.
4. As an Owner, I want duplicate Transaction ingestions with the same `(business_id, source_fingerprint)` or `(business_id, reference)` to upsert idempotently without creating duplicate cloud rows or failing future syncs, so that my cloud ledger matches my local ledger.
5. As an Owner, I want Failed Parses to use client-minted UUIDs generated offline, so that they can be created, referenced, and synced idempotently without waiting for a server ID round-trip.
6. As an Owner, I want my raw `transaction_source_sms` messages to remain strictly local in MMKV v4 and never upload to Supabase, so that sensitive SMS text never leaves my device.
7. As an Owner, I want my app to check for updated Banks and SMS Patterns in the background on launch and foreground resume using an incremental timestamp cursor, so that I receive new bank support and regex fixes over the air without an app store update.
8. As an Owner, I want concurrent catalog refresh triggers on startup/foreground to deduplicate into a single in-flight request, so that my device does not waste bandwidth or race on cache writes.
9. As an Owner, I want my app to continue parsing Bank SMS offline using cached MMKV catalogs or bundled JSON assets if Supabase is unreachable, so that offline functionality is never degraded.
10. As an Owner, I want newly downloaded SMS Patterns to apply immediately to incoming Bank SMS and manual reparses, so that newly supported Banks and formats work right away.
11. As an Owner, I want malformed remote Bank or SMS Pattern rows (such as invalid regex syntax or missing fields) to be skipped and logged individually without crashing the app or overwriting my working cached patterns, so that a bad remote row never breaks my phone.
12. As an Owner, I want Cash Wallet (`bank_id = 100`) to remain present in Supabase and preserved across all client catalog refreshes, so that Cash Wallet Accounts and Transactions never fail foreign-key checks during sync.
13. As a Developer, I want retired or broken Banks and SMS Patterns to be soft-deactivated (`is_active = false`) rather than hard-deleted, so that phones performing incremental `updated_at` syncs stop using them reliably.
14. As a Developer, I want to edit Bank and SMS Pattern catalogs in git, run automated schema and regex compilation checks locally, and upsert them idempotently to Supabase, so that late-night pattern updates are safe and reproducible.

## Implementation Decisions

- **Pre-M3 Database Migration**: Convert `failed_parses.id` from `bigint` to `uuid` (`gen_random_uuid()`), verify `idx_transactions_business_reference` exists on `transactions(business_id, reference)` using Totals `idx_*` naming, seed Cash Wallet (`bank_id = 100`) alongside Ethiopian Banks in `public.banks`, and regenerate Supabase TypeScript types.
- **Shared Remote Persistence Adapter**: Implement a reusable Legend-State v2 `createSupabaseRemotePlugin` (`get`, `set`, `offlineBehavior: 'retry'`) backed by MMKV v4 (`ObservablePersistMMKVv4`) rather than migrating to Legend-State v3 (`syncedSupabase`) or adding another sync library.
- **Deterministic Dev Context**: Until Milestone 4 replaces `dev_*_all` policies with Google OAuth and multi-tenant RLS, all synced providers scope reads and writes to the deterministic dev Business and `Main Branch` initialized during app bootstrap.
- **Idempotent Upserts & Conflict Handling**: Configure `set` upserts with `onConflict` targeting client-minted UUIDs (`id`) and unique business constraints (`(business_id, source_fingerprint)` and `idx_transactions_business_reference` for Transactions; `(business_id, bank_id, account_match_key)` for Accounts).
- **Local-Only Boundary**: Omit `pluginRemote` on `transaction_source_sms` so raw SMS bodies remain strictly local in MMKV v4.
- **Client-Read-Only Catalog Sync (`banks` & `sms_patterns`)**:
  - Keep `SELECT`-only RLS on `banks` and `sms_patterns` (no `pluginRemote.set` from mobile clients).
  - Fetch from Supabase (`banks` and `sms_patterns` tables) rather than Totals' external Vercel JSON endpoints, preserving Postgres foreign-key consistency with `accounts` and `transactions`.
  - Use an in-flight-deduplicated incremental query (`updated_at > last_synced_at`) on bootstrap and foreground resume, storing validated rows in MMKV v4 and falling back to bundled JSON assets when offline.
  - Validate every remote row per-row (Zod schema + `new RegExp` compilation), skipping and logging invalid rows while keeping the last-known-good MMKV cache intact.
  - Never hard-delete catalog rows in production; deactivate broken or retired entries with `is_active = false` (updating `updated_at`), and always preserve `bank_id = 100` (Cash Wallet).
  - Apply newly synced SMS Patterns to incoming Bank SMS and manual reparses (automatic background reparse of existing Failed Parses on catalog update is deferred).
- **Git-First Catalog Upsert Workflow**: Treat the repository's bundled Bank and SMS Pattern data as the canonical source of truth, validated locally via Zod + `new RegExp` before running an idempotent upsert to Supabase.

## Testing Decisions

- **Primary Seam (Provider + `pluginRemote` Sync Seam)**: Exercise the real Legend-State v2 providers (`transactionProvider$`, `accountProvider$`, `categoryProvider$`, `autoCategoryRuleProvider$`, `failedParseProvider$`) wired to `ObservablePersistMMKVv4` (in-memory MMKV mock) and `createSupabaseRemotePlugin` against a mocked Supabase client transport. Verify offline queueing, survival across simulated restarts, retry on reconnect, idempotent conflict upserts, and that `transaction_source_sms` never triggers remote writes.
- **Catalog Sync & Asset Validation Seam**: Exercise the read-only catalog sync service against the in-memory MMKV v4 mock and a mocked Supabase query port to verify incremental `updated_at` cursors, in-flight deduplication, `is_active = false` deactivation, per-row Zod + `new RegExp` validation without crashing or wiping valid cache, `bank_id = 100` preservation, and bundled JSON offline fallback. Pair this with a pure validation test over all bundled Bank and SMS Pattern entries.
- **What Makes a Good Test**: Assert on observable provider/MMKV state transitions, idempotent Supabase payload behavior, and crash-free fallback behavior rather than internal implementation details.
- **Prior Art**: Follow the existing Jest + in-memory MMKV v4 + injected-port pattern established in the repository, service, and bootstrap test suites.

## Out of Scope

- Owner Google OAuth login, Business onboarding, and multi-tenant RLS replacing `dev_*_all` (Milestone 4).
- Staff creation, Cashier authentication, and role-based `current_balance` concealment (Milestone 5).
- Supabase Realtime Broadcast and Cashier Verification Notifications across devices (Milestone 6).
- Periodic reporting `.xlsx` export (Milestone 7) and Credit Sales (*Kireda*) ledger UI (Milestone 7b).
- Automatic background reparse of existing Failed Parses triggered immediately upon `sms_patterns` catalog updates.
- In-app UI for Owners or admins to create or edit custom Banks or SMS Patterns.

## Further Notes

- All domain terminology adheres to the Authentic Domain Model (`Business`, `Branch`, `Active Business Context`, `Owner`, `Bank`, `Account`, `Transaction`, `Bank SMS`, `SMS Pattern`, `Source Fingerprint`, `Failed Parse`, `Auto-Categorization Rule`).
- Aligns with ADR 0002 (schema parity and local-only `transaction_source_sms`), ADR 0003 (Legend-State v2 + MMKV v4 + bootstrap), and ADR 0006 (client-read-only catalog sync and safe pattern updates).
