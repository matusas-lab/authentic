# 03: Account Identity Resolution, Dual-SIM Support & Default Fallback (`isDefault`)

**What to build:**
Canonical Ethiopian phone and bank account matching with dual-SIM attribution and deterministic default fallback when bank SMS messages omit account numbers.

**Blocked by:** 02: Lean Models, Totals Providers & MMKV v4 Local Persistence (`src/providers/`)

**Status:** ready-for-agent

- [ ] Port Totals' `account_identity.dart` to `src/utils/account_identity.ts`:
  - Canonicalize Ethiopian phone/wallet numbers (`09xxxxxxxx`, `+2519xxxxxxxx`, `2519xxxxxxxx` → single normalized identity).
  - Match masked bank accounts (e.g. CBE `1****4623`, Dashen `5916****011`).
- [ ] Resolve SIM subscription ID on dual-SIM devices, correctly associating messages on SIM 1 vs SIM 2 with their configured bank accounts.
- [ ] When a bank SMS omits the account number, attribute the transaction deterministically to the active branch's default account for that bank (`isDefault: 1`).
- [ ] Set provenance tracking on each transaction: `owner_assignment_source: 'account_number_match'` vs `'default_fallback'`.
- [ ] Update account balance and running ledger in `accountProvider$`.
- [ ] Automated tests verify account assignment and fallback logic across multiple accounts at the same bank.
