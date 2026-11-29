# 06: Totals Parity Tamagui Home Screen (`src/app/index.tsx`) & Getting Started Flow

**What to build:**
A production-grade, reactive home screen replacing the test placeholder in [src/app/index.tsx](file:///D:/_Web_Dev/side-projects/authentic/src/app/index.tsx), built with Tamagui observer components and replicating Totals' [home_page.dart](file:///D:/_Web_Dev/side-projects/rn-demo/totals-playstore-version-latest/app/lib/screens/home_page.dart) layout and onboarding flow.

**Blocked by:** 05: Failed Parse Diagnostics & Reparsing Service (`account_transaction_reparse_service`)

**Status:** ready-for-agent

- [ ] Replicate Totals' `home_page.dart` layout using Tamagui observer components:
  1. Active Business & Branch context header.
  2. Total Balance / Lifetime Sales overview card with privacy eye toggle (`showTotalBalance`).
  3. Detected Banks & Account summary list (mirroring `banks_summary_list.dart`).
  4. Today's Transactions list (mirroring `today_transactions_list.dart`) updating reactively from `transactionProvider$` with zero pull-to-refresh lag.
  5. Search bar by reference number, sender name, and amount.
  6. "View Original SMS" modal displaying verbatim bank text for dispute resolution.
- [ ] Implement SMS Permission and Detection onboarding dialog (mirroring Totals `sms_permission_privacy_dialog.dart` and `bank_detection_startup_service.dart`).
- [ ] Add historical inbox sync trigger consuming the full `getInboxSms` filtering capabilities (date range, limit, progress bar).
- [ ] Completely remove toy simulator code and `AsyncStorage` from `src/app/index.tsx`.
- [ ] Both `npx expo lint` and `npx tsc --noEmit` pass with 0 errors.
