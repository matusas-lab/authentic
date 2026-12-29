# 0007: Account-Scoped SMS Ingestion, Owner Confirmation for Unassigned SMS, and Multi-Business Device Isolation

Authentic diverges from Totals' single-phone `is_default` fallback and shared local store so that multi-business / multi-branch devices never mix financial data across Businesses or silently attribute unmatched Bank SMS to the wrong Account.

## Considered Options

- **Unmatched Bank SMS handling (`resolvedOwner == null`)**:
  - *Totals behavior*: Save every parsed SMS for a registered Bank, falling back to `is_default` when an SMS omits the account number and saving `account_id: null` when vetoed.
  - *Strict drop vs. two-way split*: Drop all unmatched SMS vs. dropping explicit account-number mismatches while holding no-account-number SMS locally for Owner confirmation.
- **Multi-business local MMKV isolation**:
  - *Retain all Businesses in MMKV* vs. *Wipe business-scoped MMKV data on sign-out + defensive `activeBusinessId` / `activeBranchId` filtering*.
- **Branch scoping on Owner SMS-receiving devices**:
  - Match against all active Accounts of the Business (attributing `Account.branch_id`) vs. matching only `activeBranchId`.

## Decision

1. **Two-way split for unmatched Bank SMS (no silent `is_default` fallback):**
   - If a Bank SMS carries an explicit account number that does **not** match any registered **Account** of the active **Business**, drop/ignore it (do not save locally or upload to Supabase).
   - If a Bank SMS omits an account number, do **not** silently fall back to `is_default`. Hold it locally as an **Unassigned Transaction** (`account_id: null`, excluded from financial totals and blocked from `pluginRemote` upload) until the **Owner** confirms which registered **Account** of that **Bank** it belongs to (`owner_assignment_source = 'manual'`). If the Owner dismisses it as non-business, retain its `source_fingerprint` in local `transaction_source_sms` (marked dismissed) so inbox catchup never re-prompts for it.
2. **Match across all active Business Accounts on SMS ingestion:**
   - `sms_service` resolves ownership against all registered **Accounts** in the active **Business** and attributes `transaction.branch_id` from `matchedAccount.branch_id ?? activeBranchId`.
   - UI selectors (`transactionList$`, `accountProvider$`) defensively filter by `activeBusinessId` and `activeBranchId`.
3. **Hydrate Accounts from Supabase only for verified Business sessions before SMS ingestion:**
   - Only after confirming an authenticated user and an active onboarded **Business** (`isLoggedIn && !needsOnboarding && isRealAuthenticatedBusinessId(activeBusinessId)`), await refreshing the Business's registered `accounts` from Supabase before `startSmsIngestion` / `syncTodayBankSms` runs (falling back to MMKV only when offline). Unauthenticated or non-onboarded launches never fetch `accounts` and keep `pluginRemote` paused.
4. **Fail-closed Headless JS (`onBackgroundMessage`) & full sign-out MMKV wipe:**
   - `onBackgroundMessage` (`index.ts`) must abort/skip if `!isRealAuthenticatedBusinessId(businessProvider$.activeBusinessId.peek())` rather than calling `initializeDefaultBusinessContext()`.
   - `clearBusinessContextOnSignOut` clears `accounts`, `transactions`, `categories`, `auto_category_rules`, `failed_parses`, and local-only `transaction_source_sms` so a newly signed-in Business on the same device never inherits or collides with a previous Business's local data.

## Consequences

- Prevents financial report discrepancies caused by silent `is_default` attribution or personal-account SMS leaking into a Business's Supabase `transactions` table.
- Prevents cross-business data leakage and `set_business_mismatch` sync failures when multiple Businesses or Owners share one physical device.
- Requires updating `sms_service.ts` (including fail-closed `onBackgroundMessage` and dismissed-SMS fingerprint retention), `account_identity.ts`, `supabase_remote_plugin.ts` (blocking `account_id == null` remote sync), `business_repository.ts` / `business_context_bridge.ts` (sign-out cleanup and ordered `accounts` hydration), `transaction_provider.ts` (`transactionList$` and `todayTransactions$` filtered by `tx.business_id === activeBusinessId`, `activeBranchId == null || tx.branch_id === activeBranchId || tx.branch_id == null`, and `tx.account_id != null`, plus a separate `unassignedTransactions$` selector for `tx.account_id == null` items), and an Owner confirmation UI for Unassigned Transactions.
