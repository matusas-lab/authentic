# Specification: Milestone 2 — Local Totals UI (`Home`, `Money`, `Business Settings`)

## Problem Statement

Ethiopian Business Owners who have already ingested historical and live Bank SMS messages on their device currently lack a complete, responsive, offline-first user interface to view balances, register Accounts, inspect Transactions, categorize expenses, and diagnose Failed Parses. Without a Totals-parity local UI:

1. **Zero Visibility Into Parsed Ledger**: Transactions, Cash Wallet entries, and Failed Parses sit in local MMKV v4 storage with no dashboard, search, or filtering interface.
2. **Manual Onboarding Friction**: Owners cannot discover unconfigured Banks from their SMS inbox, register a Bank Account, or trigger an initial SMS history sync from the app.
3. **No Dispute or Reparse Workflow**: When a customer disputes a payment or a Bank SMS fails to parse, the Owner has no way to inspect the raw local source SMS, reparse historical messages for an Account, or audit imported vs. deduplicated Transactions.
4. **Calendar & Cash Wallet Gaps**: Ethiopian businesses operate with both Gregorian Calendar (GC) and Ethiopian Calendar (EC) workflows and rely heavily on petty cash; without `kenat`-backed EC/GC date switching and dedicated Cash Wallet quick actions, daily reconciliation remains fragmented.

## Solution

Deliver Milestone 2 — the complete offline-first Local Totals UI (`Home`, `Money`, and `Business Settings`) built with Tamagui dark-theme primitives, Legend-State v2 `observer()` components, React Hook Form + Zod validation, and `kenat` for GC/EC Ethiopian Calendar conversion, backed exclusively by local MMKV v4 observables:

1. **Three-Tab Navigation Shell (`Home`, `Money`, `Business Settings`)**:
   - Streamlines Totals' shell for Authentic's business domain, excluding Totals' *Budget* and *Shared* tabs while preserving the dark-theme visual hierarchy and interactive bottom sheets.
2. **Home Dashboard & Onboarding Gate**:
   - Displays an onboarding `GET STARTED` gate when zero Accounts are registered (suppressing financial totals until at least one Account exists).
   - Once configured, renders the `TOTAL BALANCE` card (with privacy eye toggle and Today / This Week breakdown), Cash Wallet (`bank_id = 100`) quick actions (`Expense` / `Income`), `Today` Transactions with manual catch-up refresh, and an `Income vs Expense` (`7D` / `30D`) trend chart.
3. **Money (`Accounts` & `Activity`)**:
   - **Accounts**: 2-column grid of configured Bank cards and auto-discovered unconfigured Bank cards (`+ Tap to add`), `AddAccountSheet` (with bank selector, account number, holder name, and `Sync SMS History`), `BankDetailView` (including Cash Wallet actions `Expense`, `Income`, `Clear Wallet`, `Set Amount`, live reparse progress, and `Other transactions`), `AccountDetailPage` (search, `All | Credits | Debits`, date/category filters, multi-select delete, categorization, and account actions), and `AccountReparseSheet` / `AccountReparseResultPage`.
   - **Activity**: Searchable, paginated Transaction ledger with summary metrics bar, `FilterTransactionsSheet` (type, Bank, Account, category, amount range, date range), and `TransactionDetailsSheet` (including `View Original SMS` from local-only `transaction_source_sms`, categorization, and deletion).
4. **Business Settings (`You`)**:
   - Preferences for Theme, Calendar (`GC` / `EC` powered by `kenat`), Categories, Notifications, and Tools (`Failed Parsings` inspector with retry/reparse and clear actions).

## User Stories

1. As an Owner with no registered Accounts, I want to see a `GET STARTED` onboarding card on the `Home` screen, so that I am guided to add my first Bank Account before viewing financial totals.
2. As an Owner with no registered Accounts, I want financial totals suppressed until at least one Account exists, so that I am not confused by empty or zeroed-out business metrics.
3. As an Owner, I want to see a `TOTAL BALANCE` card on `Home` with Today and This Week credit/debit summaries, so that I can assess my business cash position at a glance.
4. As an Owner, I want a privacy eye toggle on the `TOTAL BALANCE` and `Money > Accounts` summary cards, so that I can mask sensitive balances when someone is standing near my phone.
5. As an Owner, I want `Expense` and `Income` quick action buttons on `Home` that record directly against the Cash Wallet (`bank_id = 100`), so that I can log physical cash movements in seconds.
6. As an Owner, I want to see `Today`'s Transactions on `Home` and tap a refresh button to trigger SMS catch-up, so that newly arrived Bank SMS messages appear immediately.
7. As an Owner, I want an `Income vs Expense` chart on `Home` with a `7D` / `30D` toggle, so that I can compare recent inflows and outflows visually.
8. As an Owner, I want to navigate between `Home`, `Money`, and `Business Settings` (`You`) via the bottom tab bar, so that all core local workflows are one tap away.
9. As an Owner, I want to switch between `Activity` and `Accounts` sub-tabs inside `Money`, so that I can manage Bank Accounts and browse the Transaction ledger in one place.
10. As an Owner, I want `Money > Accounts` to display a 2-column grid of configured Bank cards with Account counts and masked/visible balances, so that I can inspect each Bank's total balance quickly.
11. As an Owner, I want `Money > Accounts` to display auto-detected unconfigured Banks from my SMS inbox with a detected message count and `+ Tap to add` button, so that I can onboard new Banks effortlessly.
12. As an Owner, I want tapping `+ Tap to add` or `Add Account` to open an `AddAccountSheet` prefilled with the selected Bank, so that I only need to enter or confirm my Account number and holder name.
13. As an Owner, I want `AddAccountSheet` to validate my inputs with clear inline error messages and disable submission until valid, so that I cannot create malformed Accounts.
14. As an Owner, I want to toggle `Sync SMS History` when adding an Account, so that historical Bank SMS messages attribute accurately (`is_default` and dual-SIM slot UI deferred post-MVP).
15. As an Owner, I want to tap a configured Bank card to open `BankDetailView` with a horizontal Bank switcher strip, so that I can jump between Banks without navigating back.
16. As an Owner, I want `BankDetailView` for Cash Wallet (`bank_id = 100`) to provide `Expense`, `Income`, `Clear Wallet`, and `Set Amount` actions, so that I can reconcile physical cash drawer balances.
17. As an Owner, I want `BankDetailView` to list each Account under the selected Bank with its `Default` badge, Transaction count, credit/debit metrics, and live reparse progress bar, so that I can monitor Account health.
18. As an Owner, I want `BankDetailView` to surface `Other transactions` for unassigned Bank SMS messages alongside a `Reparse accounts` action, so that no orphaned money movement goes unnoticed.
19. As an Owner, I want an `AccountActionsSheet` on each Account card with options to view Transactions, reparse Transactions, exclude from total balance, mark dormant, set as Default Account, or remove the Account, so that I can manage Account lifecycle cleanly.
20. As an Owner, I want to open `AccountDetailPage` for a specific Account to search by counterparty or reference, filter by `All | Credits | Debits`, filter by date range and category, and multi-select delete Transactions, so that I can audit any Account in detail.
21. As an Owner, I want to categorize a Transaction from `AccountDetailPage` or `Money > Activity` via a `CategorizeTransactionSheet`, so that my expenses and income are organized by business category.
22. As an Owner, I want to open `AccountReparseSheet` to select one or more Accounts (including `Other transactions`), choose reparse actions (`Refresh existing transactions`, `Import missed transactions`, `Apply auto-categorization`, `Repair legacy transaction directions`), and pick a start date, so that I control how historical SMS messages are reprocessed.
23. As an Owner, I want to see `AccountReparseResultPage` after reparsing finishes, showing `Imported` Transactions (with reference and SMS source) and `Removed duplicates`, so that I have a transparent audit trail.
24. As an Owner, I want `Money > Activity` to display a summary metrics bar and a searchable, paginated Transaction ledger grouped by date, so that scrolling through thousands of Transactions remains fast on budget Android devices.
25. As an Owner, I want a `FilterTransactionsSheet` in `Money > Activity` with `TYPE`, `BANK`, `ACCOUNT`, `CATEGORY` chip groups, `AMOUNT RANGE`, and `DATE RANGE` inputs, so that I can narrow down specific Transactions quickly.
26. As an Owner, I want tapping any Transaction to open `TransactionDetailsSheet` showing amount, counterparty, reference, Bank, Account, timestamp, balance after, categories, reason, and delete action, so that I can inspect or edit any Transaction.
27. As an Owner, I want to tap `View Original SMS` inside `TransactionDetailsSheet` to read the verbatim raw Bank SMS stored locally in `transaction_source_sms`, so that I can resolve customer payment disputes on the spot.
28. As an Owner, I want a `Business Settings` (`You`) tab displaying the Active Business Context and grouped preference cards (`Theme`, `Calendar`, `Categories`, `Notifications`, `Tools`), so that I can configure local app behavior.
29. As an Owner, I want a Calendar picker sheet in `Business Settings` allowing me to switch between `Gregorian Calendar (GC)` and `Ethiopian Calendar (EC)` using `kenat`, so that dates across the app display in my preferred calendar system.
30. As an Owner, I want to open `Failed Parsings` from `Business Settings` (`Tools`) to inspect unparsed Bank SMS messages with diagnostic reasons, retry reparsing them, or clear resolved items, so that no financial message is silently lost.

## Implementation Decisions

- **Navigation Architecture**: Use Expo Router with a 3-tab shell (`Home`, `Money`, `Business Settings`) and stack/modal routes for `BankDetailView`, `AccountDetailPage`, `AccountReparseResultPage`, `Categories`, `Notifications` preferences, and `Failed Parsings`. Explicitly exclude Totals' *Budget* and *Shared* tabs.
- **UI & Design System**: Build all screens and bottom sheets using Tamagui primitives (`YStack`, `XStack`, `Card`, `Sheet`, `Button`, `Input`, `Switch`, `Checkbox`, `Separator`, `RadioGroup`) and the Totals dark-theme color tokens and layout patterns documented in the design reference.
- **Reactive State Binding**: Wrap all screen and card components reading Legend-State v2 observables (`transactionProvider$`, `accountProvider$`, `businessProvider$`, `failedParseProvider$`, `autoCategoryRuleProvider$`) in `observer()`, using `.get()` in render bodies and `.peek()` in callbacks/handlers. Derive dashboard totals, `7D`/`30D` trend series, and filtered/paginated views via Legend-State `computed()` or pure selector functions.
- **Forms & Validation**: Use React Hook Form with `@hookform/resolvers` (`zodResolver`) and `Controller` for all non-trivial forms (`AddAccountSheet`, Cash Wallet `Expense`/`Income`/`Set Amount` forms, `FilterTransactionsSheet`, `CategorizeTransactionSheet`, and `AccountReparseSheet`). Define Zod schemas separately from UI components and infer form types via `z.infer`. Keep all persistence/service calls in repository and service functions, never inside UI components.
- **Ethiopian Calendar Conversion (`kenat`)**: Install and use the `kenat` TypeScript package for Gregorian Calendar (`GC`) to Ethiopian Calendar (`EC`) conversion and formatting (matching Totals' Flutter `abushakir` / EC behavior), controlled by a persisted local Calendar preference in `businessProvider$` / MMKV v4.
- **Cash Wallet (`bank_id = 100`)**: Support manual `Expense`, `Income`, `Clear Wallet`, and `Set Amount` flows against the Cash Wallet Account, persisting Transactions directly through the local repository/provider pipeline with `sync_status` and calendar buckets (`year`, `month`, `day`, `week`).
- **Local-Only Privacy Boundary**: `View Original SMS` reads exclusively from the local-only `transaction_source_sms` repository in MMKV v4 and never leaves the device.

## Testing Decisions

- **Primary Seam (Screen & Sheet Integration)**: Render Expo Router screen components and Tamagui bottom sheets using `@testing-library/react-native` wrapped in `TamaguiProvider`, wired to the real Legend-State v2 providers (`transactionProvider$`, `accountProvider$`, `businessProvider$`, `failedParseProvider$`) and repositories backed by the in-memory MMKV v4 Jest mock. Stub only outer native/system boundaries (router navigation, `modules/sms-reader` inbox port, and `expo-notifications`).
- **Secondary Seam (Computed Selectors, `kenat` Formatting & Zod Schemas)**: Test derived `computed()` snapshots (balance totals, privacy masking, `7D`/`30D` series, search/filter predicates), `kenat` GC-to-EC date formatting, and shared Zod form schemas directly as pure unit/parity tests.
- **What Makes a Good Test**: Assert only on rendered user-visible behavior, state transitions in providers/MMKV, and form validation errors; never mock internal hooks or private helpers.
- **Prior Art**: Follow the existing Jest + in-memory MMKV v4 + injected-port pattern established in the repository, service, and bootstrap test suites.

## Out of Scope

- Totals' *Budget* and *Shared* tabs.
- `AddAccountSheet` `is_default` & dual-SIM slot selection UI controls (deferred post-MVP; `is_default` remains supported via `AccountActionsSheet`).
- `Money > Activity` `Financial Health` score card / `FinancialHealthSnapshot` (deferred post-MVP).
- Supabase remote synchronization (`pluginRemote`) and cloud catalog refresh (Milestone 3).
- Owner Google OAuth login, Business onboarding, and multi-tenant RLS (Milestone 4).
- Staff creation, Cashier login, and role-based `current_balance` concealment (Milestone 5).
- Supabase Realtime Broadcast and Cashier verification notifications across devices (Milestone 6).
- Periodic reporting `.xlsx` Excel export (Milestone 7) and Credit Sales (*Kireda*) ledger UI (Milestone 7b).

## Further Notes

- All domain terms in UI copy, identifiers, and tests must adhere to the Authentic Domain Model (`Business`, `Branch`, `Account`, `Bank`, `Transaction`, `Failed Parse`, `Default Account`).
- All Milestone 2 functionality must operate 100% offline against MMKV v4 persistence.
