# Research: Why Transactions for Unregistered / Unmatched Accounts Are Still Uploaded to Supabase

## Summary

The SMS ingestion and remote sync pipeline gates transactions at the **bank** level (`bank_id`) and **business** level (`business_id`), **not** at the **registered account number** level (`account_id`). As a result:

1. In [sms_service.ts](file:///d:/_Web_Dev/side-projects/authentic/src/services/sms_service.ts#L1088-L1094), as long as the active business has **at least one** registered account for that `bank_id`, an incoming SMS whose account number does not match any registered account is **still parsed and saved** to `transactionProvider$.byId` with `account_id: null` (or attributed to the bank's single `is_default` account).
2. In [supabase_remote_plugin.ts](file:///d:/_Web_Dev/side-projects/authentic/src/repositories/supabase_remote_plugin.ts#L599-L654), `set()` and `reconcileMissing()` upload **every** `transactions` row matching `business_id === activeBusinessId` without checking `account_id != null` or verifying `account_id` against `accounts`.
3. In Postgres ([20261102000000_milestone_0_foundation.sql](file:///d:/_Web_Dev/side-projects/authentic/src/lib/supabase/migrations/20261102000000_milestone_0_foundation.sql#L219-L263) and [20261224000000_m4_1_strict_multi_tenant_rls.sql](file:///d:/_Web_Dev/side-projects/authentic/src/lib/supabase/migrations/20261224000000_m4_1_strict_multi_tenant_rls.sql#L389-L410)), `transactions.account_id` is nullable and RLS only enforces `business_id` / `branch_id` membership.

---

## 1. SMS Ingestion & Account Ownership (`src/services/sms_service.ts`, `src/utils/account_identity.ts`)

- **Bank-level gate only:** `hasRegisteredAccountForBank(bankId, registeredAccounts)` (`src/services/sms_service.ts:1088-1094`) only checks `accounts.some((account) => account.bank_id === bankId)`. `processMessageInternal` (`src/services/sms_service.ts:1875-1891`) only returns `ParseStatus.unregisteredBank` when the business has zero accounts for `bank.id`.
- **When the SMS account number matches a registered account:** `resolveSmsOwnershipWithSource` (`src/utils/account_identity.ts:395-479`, called at `src/services/sms_service.ts:1969-1998`) resolves `resolvedOwner` (`Account`) and sets `account_id: resolvedOwner.id`, `owner_account_number: resolvedOwner.account_number_masked`, and `owner_assignment_source: "automatic"` (`src/services/sms_service.ts:2188-2222`).
- **When the SMS account number does NOT match any registered account:**
  - If there is no contextual `"your account ..."` anchor veto and no non-generic greeting mismatch, `resolveSmsOwnershipWithSource` falls back to the bank's single `is_default` account (`src/utils/account_identity.ts:466-474`, `assignmentSource: "default"`).
  - If vetoed (e.g., contextual anchor points to a different account) or no single `is_default` account exists, `resolvedOwner` is `null` (`src/services/sms_service.ts:1998`).
  - `processMessageInternal` **does not reject or skip** `resolvedOwner == null`: it still builds `newTx` with `account_id: null`, `owner_account_number: null`, `owner_assignment_source: null`, and raw `account_number: details.accountNumber ?? null` (`src/services/sms_service.ts:2188-2222`), and saves it via `upsertTransaction(newTx)` (`src/services/sms_service.ts:2235-2237`).

---

## 2. Repository & Provider Scoping (`account_repository.ts`, `transaction_repository.ts`, `transaction_provider.ts`)

- [account_repository.ts](file:///d:/_Web_Dev/side-projects/authentic/src/repositories/account_repository.ts#L27-L67): `resolveContext` and `belongsToContext` scope `getAccounts` / `getAccountsForBank` by `business_id` and `branch_id`.
- [transaction_repository.ts](file:///d:/_Web_Dev/side-projects/authentic/src/repositories/transaction_repository.ts#L10-L60): `getAllTransactions`, `getTransactionByReference`, `findBySourceFingerprint`, and `findBySourceMessageId` filter by `businessId` when provided, while `upsertTransaction` writes directly to `transactionProvider$.byId[tx.id]` without checking `account_id`.
- [transaction_provider.ts](file:///d:/_Web_Dev/side-projects/authentic/src/providers/transaction_provider.ts#L11-L29): `transactionProvider$` syncs to `table: "transactions"` with `onConflict: "business_id,source_fingerprint"` and `secondaryConflictKeys: ["business_id,reference"]`. Note that `transactionList$` (`lines 25-29`) does not filter by `activeBusinessId` or `account_id`.

---

## 3. Remote Upload (`src/repositories/supabase_remote_plugin.ts`)

- In `set()` (`src/repositories/supabase_remote_plugin.ts:552-673`), `pluginRemote` verifies `isRealAuthenticatedBusinessId(businessId)` (`lines 584-590`), then collects **every** changed row where `record.business_id === businessId` (`lines 599-614`) and upserts it to Supabase (`lines 632-654`).
- In `reconcileMissing()` (`lines 759-820`), all local rows with `row.business_id === businessId` missing remotely are also upserted.
- Neither path checks `row.account_id != null` or verifies that `row.account_id` belongs to a registered account of the signed-in business.
- In `get()` (`lines 483-549`), rows fetched for `businessId` are merged into `current?.byId ?? {}` (`lines 536-541`), so switching businesses on the same device without clearing `byId` leaves the previous business's rows in memory/MMKV.

---

## 4. Supabase Schema & RLS

- [20261102000000_milestone_0_foundation.sql](file:///d:/_Web_Dev/side-projects/authentic/src/lib/supabase/migrations/20261102000000_milestone_0_foundation.sql#L219-L263): `transactions.account_id` is `UUID REFERENCES public.accounts(id) ON DELETE SET NULL` (nullable).
- [20261224000000_m4_1_strict_multi_tenant_rls.sql](file:///d:/_Web_Dev/side-projects/authentic/src/lib/supabase/migrations/20261224000000_m4_1_strict_multi_tenant_rls.sql#L389-L410) and [20261226000000_m4_1b_branch_isolation_rls.sql](file:///d:/_Web_Dev/side-projects/authentic/src/lib/supabase/migrations/20261226000000_m4_1b_branch_isolation_rls.sql#L101-L122): RLS enforces `business_id` and `branch_id` access, not `account_id IS NOT NULL` or `account_id` existence in `accounts`.

---

## 5. Why This Happens (Totals Parity vs. Multi-Business Sync)

Per [totals-flutter-to-authentic-translation.md](file:///d:/_Web_Dev/side-projects/authentic/docs/research/totals-flutter-to-authentic-translation.md#L152-L170), Totals was a single-phone app where the contextual account anchor veto prevented assigning an SMS to the *wrong* account (`account_id: null`), while still saving the transaction locally because the bank was registered.

In Authentic's multi-business Supabase sync, if you want **only** transactions belonging to a registered account of the signed-in business (`account_id != null` / matched account) to be saved or uploaded:
1. Either gate in `sms_service.ts` (`processMessageInternal`) when `resolvedOwner == null` (skip saving/uploading unmatched-account SMS instead of saving `account_id: null`), **and/or**
2. Gate in `transaction_provider.ts` / `supabase_remote_plugin.ts` (and optionally RLS) so `account_id: null` transactions are not uploaded to Supabase `transactions`, **and** clear/isolate business-scoped MMKV data on sign-out/business switch.
