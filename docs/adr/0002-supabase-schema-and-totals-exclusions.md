# 0002: Supabase Schema Parity, Offline Sync Columns, and Totals Table Exclusions

Authentic targets full behavioral parity with Totals' SQLite schema while supporting multi-tenant offline-first sync (Legend-State v2 + MMKV v4) and Ethiopian retail workflows (*Kireda* credit sales, cashier privacy, dual-SIM). We retain `transaction_source_sms` strictly in local MMKV storage and exclude 10 non-MVP/Totals-legacy tables (`profiles`, `budgets`, `reimbursement_allocations`, `receiver_category_mappings`, `auto_category_prompt_dismissals`, `user_accounts`, `sync_destinations`, `sync_rules`, `sync_outbox`, `sync_runtime_locks`) from Supabase.

## Considered Options

- **Postgres `GENERATED ALWAYS` calendar buckets vs. writable `smallint` columns with trigger fallback**: Rejected `GENERATED ALWAYS` because Legend-State v2 syncs local `Transaction` payloads that already contain `year`, `month`, `day`, and `week` in `Africa/Addis_Ababa`; Postgres rejects `INSERT`/`UPDATE` payloads that supply values for generated-always columns.
- **UUIDs vs. SQLite auto-increment `bigint` IDs**: Adopted client-mintable UUIDs across business tables (`loan_debt_entries`, `loan_debt_repayments`, `auto_category_rules`, `sms_patterns`, targeting `failed_parses`) so records created offline can be referenced and synced idempotently without server ID round-trips.
- **Keep `transaction_source_sms` in Supabase vs. local-only MMKV**: Excluded raw SMS audit bodies from Supabase to prevent leaking customer/owner private SMS text and balances over cloud sync and exports.

## Consequences

- `public.transactions` stores writable `year`, `month`, `day`, `week` (backfilled via `fill_transaction_calendar_buckets()` only when omitted), `flow_type` for the Kireda double-counting guard, and `source_subscription_id` for dual-SIM tracking.
- Index and unique constraint names follow Totals' `idx_<table>_<columns>` convention (e.g. `idx_transactions_business_reference`, `idx_categories_name_flow`, `idx_categories_builtInKey`) rather than `uq_*` prefixes.
- `public.accounts` enforces at most one `is_default = true` row per `(business_id, branch_id, bank_id)` using `NULLS NOT DISTINCT`.
- `public.banks` and `public.sms_patterns` live in Supabase as read-only catalog tables while bundled JSON assets remain the offline-first seed fallback.
- `public.businesses` adds `code` + generated `normalized_code` for Milestone 5 cashier authentication (`Business code + Username + Password`), while `businesses` + `branches` replace Totals' `profiles`.
