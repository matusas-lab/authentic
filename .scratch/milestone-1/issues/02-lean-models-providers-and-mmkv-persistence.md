# 02: Lean Models, Totals Providers & MMKV v4 Local Persistence (`src/providers/`)

**What to build:**
The core reactive state and synchronous disk persistence infrastructure, replacing legacy stores with Totals-matching providers in `src/providers/`, adopting uniform `snake_case` fields matching `database.types.ts`, and eliminating data-conversion boilerplate.

**Blocked by:** 01: Totals SMS Collection & Ingestion Engine (`sms-reader` & `sms_service.ts`)

**Status:** ready-for-agent

- [ ] Restructure `src/models/` to be lean and derived from `src/lib/supabase/database.types.ts`:
  - `src/models/transaction.ts`: Re-exports database `Row` as client domain type `Transaction` (using `snake_case`), adds domain validation helpers (`isCredit()`, `isDebit()`).
  - `src/models/account.ts`: Re-exports `Row` as `Account` with balance resolution helpers.
  - `src/models/sms_pattern.ts`: Holds local JSON regex pattern types (`assets/sms_patterns.json`).
  - `src/models/transaction_source_sms.ts`: Defines local audit table interface.
- [ ] Create `src/providers/transaction_provider.ts` exporting reactive observable `transactionProvider$` with actions (`addTransaction`, `batchAddTransactions`, `loadTransactions`, `setSearchKey`, `setSelectedDate`).
- [ ] Create `src/providers/account_provider.ts` (`accountProvider$`), `src/providers/business_provider.ts` (`businessProvider$`), and `src/providers/failed_parse_provider.ts` (`failedParseProvider$`).
- [ ] Implement custom synchronous MMKV v4 persistence adapter (`ObservablePersistMMKVv4`) using Nitro Modules `createMMKV({ id: ... })`.
- [ ] Wire `sms_service.ts` output callbacks directly into `transactionProvider$` and `accountProvider$`.
- [ ] Completely delete legacy `src/store/` (`store.ts`, `smsStore.ts`).
- [ ] Automated tests verify observable reactivity and synchronous disk commit without memory leaks.
