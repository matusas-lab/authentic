# 0006: Client-Read-Only Catalog Sync (`banks` and `sms_patterns`) and Safe Pattern Updates

`public.banks` and `public.sms_patterns` are **client-read-only** catalogs (`SELECT`-only RLS for mobile clients, no `pluginRemote.set`), not immutable tables: developers update them in Supabase whenever new bank support or SMS patterns are added, so phones receive updates over the air without an app store release.

## Considered Options

- **Totals' static Vercel JSON (`sms-parsing-visualizer.vercel.app`) vs. Supabase catalog tables**: Rejected fetching from external Vercel JSON endpoints because Authentic's `public.accounts` and `public.transactions` enforce Postgres foreign keys to `public.banks(id)` and `public.sms_patterns` already lives in Supabase with `is_active`, `updated_at`, and `version`.
- **Direct Supabase dashboard edits vs. git-validated upserts**: Rejected direct production SQL/dashboard edits as the primary workflow because a nighttime typo (invalid regex or bad `bank_id`) ships immediately to phones. Instead, git assets (`assets/sms_patterns.json` and bank seed data) remain the canonical source of truth, validated locally (Zod + `new RegExp` compilation) before an idempotent upsert pushes changes to Supabase.
- **Full-table replace + hard deletes vs. incremental `updated_at` + `is_active` soft-disable**: Adopted incremental `updated_at > last_synced_at` fetches on bootstrap/foreground (with Totals-style in-flight deduplication) and `is_active = false` soft-deactivation so clients never miss removals and never lose valid cached patterns on offline/empty responses.

## Consequences

- Mobile clients validate every incoming `banks` and `sms_patterns` row per-row (Zod + `new RegExp`) before merging into MMKV v4; malformed rows are skipped and logged without crashing or wiping the last-known-good cache.
- Catalog rows are never hard-deleted in production—broken or retired patterns are deactivated with `is_active = false` (bumping `updated_at`).
- Cash Wallet (`bank_id = 100`) must remain seeded in `public.banks` and preserved across all client-side catalog refreshes to satisfy `accounts.bank_id` and `transactions.bank_id` foreign keys.
- In Milestone 3, newly synced patterns apply to incoming SMS and manual reparses (automatic background reparse of `failed_parses` on catalog update is deferred).
