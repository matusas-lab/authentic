# Technical Design Spec: Production Account Reparse & Realtime Ingestion Pipeline

- **Project:** Authentic (Expo SDK 57, React Native, TypeScript)
- **Domain:** Offline-first financial management & payment verification for Ethiopian merchants (CBE, Telebirr, Awash, Dashen, etc.)
- **Reference Implementation:** Totals Flutter Application (`totals-playstore-version-latest`)
- **State & Local Persistence:** Legend-State v2 + Nitro MMKV v4
- **Cloud Persistence & Realtime Relay:** Supabase PostgreSQL + Supabase Realtime Channels (Instant Cashier Broadcast)

---

## 1. Executive Summary & Core Objective

The **Production Account Reparse & Realtime Ingestion Pipeline** is the financial backbone of Authentic. It reconciles high-volume, unstructured Ethiopian bank SMS messages into a structured, double-entry financial ledger that functions offline while simultaneously broadcasting verified payments in real time to cashier devices in retail stores.

### The Golden Invariants

1. **The Financial Gating Invariant:** Financial metrics (Net Balance, Cashflow, Runway, Today/Week In/Out) **must not calculate or render** until at least one bank/wallet account is registered. Unanchored raw SMS alerts must never generate phantom balances or corrupt user net worth.
2. **Local-First Reactive Ledger:** SMS ingestion, parsing, duplicate pruning, and ledger state updates run 100% in-process on the merchant device. UI updates are zero-latency via Legend-State v2 and MMKV v4.
3. **First-Class Supabase Cloud Sync & Realtime Cashier Broadcast:** Transactions parsed on the merchant device are immediately committed locally and dispatched to Supabase PostgreSQL. A database trigger and Supabase Realtime Channel instantly broadcast sanitized payment confirmations to active cashier devices without exposing sensitive business totals.
4. **Behavioral Totals Parity:** Data models, deduplication semantics (2-minute anchored window), identity matching rules, and UI navigation strictly match Totals' field-tested production patterns while maintaining native TypeScript and Expo Router standards.

---

## 2. End-to-End UI/UX Flow Architecture

The user journey transitions seamlessly from cold launch / empty state discovery into a multi-layer financial ledger:

```
[Cold Launch / 0 Accounts]
       │
       ▼
[DetectedBanksWidget] ────(User taps bank / "+ Add")────► [AddAccountModal]
                                                               │
                                                               ▼
                                                  [Historical SMS Reparse]
                                                               │
       ┌───────────────────────────────────────────────────────┘
       ▼
[Home Screen Flips to TOTAL BALANCE]
       │
       ├─► [Tab 0: Overview] ───► TotalBalanceCard + BanksSummaryList
       │
       ├─► [Tab -1: Today] ─────► TodayTransactionsList + Sync Today's SMS
       │
       └─► [Tab <bankId>: BankDetail]
                 │
                 ├─► Bank TotalBalanceCard (branded gradient)
                 ├─► If Cash Wallet (bankId == 100):
                 │     └─► [Expense] [Income] [Clear Wallet] [Set Amount]
                 │
                 └─► AccountsSummaryList (cards per account)
                           │
                           ├─► Accordion: Transactions Count, Credits, Debits, Net
                           ├─► [Remove Account] ──► Delete Confirmation Modal
                           │
                           └─► [View Transaction History]
                                     │
                                     ▼
                           [AccountDetailPage]
                                     │
                                     ├─► Filter Tabs: [All | Credits | Debits]
                                     ├─► Search by <counterparty_name> or <reference>
                                     ├─► Date Range Picker (Default: Last 30 Days)
                                     ├─► Category Filter Pills (Income & Expense sheets)
                                     ├─► Selection Mode: Bulk Select, Invert, Delete
                                     ├─► Reparse Action: AccountTransactionReparseService
                                     │
                                     └─► Grouped Daily Feed (TransactionDayHeader)
                                               │
                                               ▼ (Tap row)
                                     [CategorizeTransactionSheet]
                                               │
                                               ▼ (If reimbursement category)
                                     [ReimbursementLinkSheet]
```

### Layer Breakdown

#### Layer 0: Empty Getting Started Gate (`src/app/index.tsx`)

- **State Condition:** `hasAddedBankAccounts === false`.
- **View:** Displays `GET STARTED` hero header (_"No bank accounts added yet"_) and mounts `<DetectedBanksWidget />`.
- **Suppression:** Net Worth card, Financial Health metrics, Bank Balances, and Recent Transactions are completely unmounted to prevent calculation of empty or misleading figures.

#### Layer 1: Bank Auto-Discovery (`DetectedBanksWidget.tsx` & `BankDetectionStartupService`)

- **Background Scan:** On startup, scans Android SMS inbox for recognized sender shortcodes (`CBE`, `Telebirr`, `Awash`, `Dashen`, etc.).
- **Smart Heuristics:** Extracts candidate `<account_holder_name>` from opening SMS salutations (e.g. `Dear <Name>`).
- **Caching:** Results are persisted in MMKV for 24 hours (`CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000`) to eliminate redundant startup disk I/O.
- **Onboarding Action:** Tapping a detected bank tile opens `AddAccountModal` with `<bank_id>` and `<account_holder_name>` prefilled.

#### Layer 2: Home Overview Screen (`TotalBalanceCard` & `BanksSummaryList`)

- **Flip Trigger:** As soon as $\ge 1$ account is registered, `hasAddedBankAccounts` evaluates to `true`.
- **Components:**
  - `TotalBalanceCard`: Aggregates `<current_balance>`, `<total_credit>`, and `<total_debit>` across all registered accounts. Supports privacy eye toggle (`****** ETB`).
  - `BanksSummaryList`: Renders gradient cards for each institution displaying `<bank_name>`, registered `<account_count>`, and aggregate balance. Tapping switches the active tab to that bank's detail view.

#### Layer 3: Bank Detail View (`BankDetailView.tsx` / `bank_detail.dart`)

- **Bank Header Card:** Branded with the bank's color gradient (CBE Purple, Telebirr Cyan, Awash Orange, Cash Green).
- **Cash Wallet Quick Actions (`bankId === 100`):**
  - `Expense` (Red): Opens manual transaction sheet prefilled with `type: 'DEBIT'`.
  - `Income` (Green): Opens manual transaction sheet prefilled with `type: 'CREDIT'`.
  - `Clear Wallet` (Outline Red): Prompts confirmation to set cash balance to `0.00 ETB`.
  - `Set Amount` (Outline Blue): Opens `_SetCashWalletAmountSheet` to directly calibrate on-hand cash.
- **`AccountsSummaryList`:** Lists all accounts registered under this bank.
  - Displays `<account_number>` (or `"On-hand cash"`), `<account_holder_name>`, and balance eye toggle.
  - Live `AccountSyncStatusService` spinner when historical sync or reparse is active.
  - Expandable accordion showing breakdown: Total Transactions, Total Credit, Total Debit, and Balance.
  - Actions: `[View Transaction History]` and `[Remove Account]`.

#### Layer 4: Account Detail Screen (`src/app/account/[accountNumber].tsx` / `account_detail.dart`)

- **Top Navigation Bar:**
  - Title: `"Transaction History"` (or `"<count> selected"` in multi-select mode).
  - Reparse Action Icon: Triggers `AccountTransactionReparseService.reparseAccountTransactions()`.
  - Selection Actions: Clear, Select All, Invert Selection, Delete Selected.
- **Account Header Banner:** Expandable card showing account identity and running totals.
- **Filtering & Search Controls:**
  - Tabs: `All Transactions` | `Credits` | `Debits`.
  - Search: Real-time substring query matching `<counterparty_name>` (`creditor`) or `<transaction_reference>`.
  - Date Filter: Default range set to **Last 30 Days** (`[now - 30d, now]`), opens native calendar range picker.
  - Category Pills: Independent modal sheets for Income Categories and Expense Categories.
- **Chronological Transaction Feed:** Grouped with sticky daily headers (`TransactionDayHeader`).
- **Interaction:**
  - Short Tap: Opens `CategorizeTransactionSheet`.
  - Long Press: Activates Selection Mode for bulk auditing and deletion.

#### Layer 5: Categorization & Reimbursement Linking

- **`CategorizeTransactionSheet`:**
  - Flow filter: Automatically presents only Income categories for `CREDIT` transactions and Expense categories for `DEBIT` transactions.
  - Includes `[Clear Category]` option.
- **`ReimbursementLinkSheet`:**
  - If the user selects a category flagged with `isReimbursement: true`, this secondary sheet immediately appears.
  - Links the reimbursement transaction to an offsetting parent transaction. If dismissed/cancelled, rolls back the category assignment to prevent orphan ledger states.

#### Layer 6: Today's Transactions Tab (`today_transactions_list.dart`)

- **Purpose:** Focused operational view of all transactions received since midnight.
- **Catch-Up Sync:** `_refreshTodaySms()` reads incoming messages from midnight to present without re-running full historical parsing.
- **Feedback:** Floating SnackBar displaying: _"Added <count> new transactions"_ or _"No missed transactions"_.

#### Layer 7: Reparse Audit outcome Screen (`src/app/account-reparse-outcome.tsx`)

- **Tabbed Inspector:** Displays exact breakdown of a reparse operation:
  - Tab 1: **Imported Transactions** (newly discovered transactions added to ledger).
  - Tab 2: **Removed Duplicates** (redundant transactions pruned by the deduplication window).
- **Metadata Cards:** Displays `<scanned_messages>`, `<updated_transactions>`, `<added_receipt_links>`, and balance variance.

---

## 3. Core Technical Engine & Services

```
┌────────────────────────────────────────────────────────┐
│               Android SMS ContentResolver              │
└──────────────────────────┬─────────────────────────────┘
                           │
                           ▼
┌────────────────────────────────────────────────────────┐
│            SmsReader Seam (readRecent / readRange)     │
└──────────────────────────┬─────────────────────────────┘
                           │
                           ▼
┌────────────────────────────────────────────────────────┐
│         Pure Regex Extraction (TransactionParser)      │
│     - Named capture groups: amount, balance, etc.      │
│     - Uniform masking & account resolution             │
│     - ATM debit heuristic -> CASH_ATM_<REF> counterpart│
└──────────────────────────┬─────────────────────────────┘
                           │
                           ▼
┌────────────────────────────────────────────────────────┐
│    2-Minute Anchored Deduplication Engine              │
│    |t1.time - t2.time| <= 120,000ms                    │
└──────────────────────────┬─────────────────────────────┘
                           │
                           ▼
┌────────────────────────────────────────────────────────┐
│     Legend-State v2 Reactive In-Process Ledger         │
│     - batch(() => { transactionStore$, accountStore$ })│
└─────────────┬────────────────────────────┬─────────────┘
              │                            │
     (Sync, 0ms latency)          (Async Background Queue)
              ▼                            ▼
┌───────────────────────────┐ ┌──────────────────────────┐
│          MMKV v4          │ │   Supabase Cloud Sync    │
│  Offline-first local state│ │ - UNIQUE(fingerprint)    │
└───────────────────────────┘ └────────────┬─────────────┘
                                           │
                                  (Realtime Broadcast)
                                           ▼
                              ┌──────────────────────────┐
                              │  Active Cashier Devices  │
                              │  Instant verification    │
                              └──────────────────────────┘
```

### 1. Telephony Extraction Seam (`SmsReader`)

Encapsulates Android `ContentResolver` queries behind strict TypeScript interfaces:

```typescript
export interface NormalizedSms {
  readonly id: string;
  readonly address: string;
  readonly body: string;
  readonly date: Date;
  readonly subscriptionId: number | null;
}

export interface SmsReader {
  readRecent(options?: {
    since?: Date;
    limit?: number;
  }): Promise<NormalizedSms[]>;
  readRange(options: {
    start: Date;
    end: Date;
    limit?: number;
  }): Promise<NormalizedSms[]>;
}
```

### 2. Pure Pattern Parser (`TransactionParser`)

Extracts financial domain primitives using named regex groups matching Totals patterns:

- `<amount>`: Financial value.
- `<balance>`: Current running account balance after transaction.
- `<account_number>`: Target account number or terminal digits (e.g. 3-digit mask for Dashen, 4-digit mask for Awash).
- `<transaction_reference>`: Bank verification code (e.g. `FT...`, `MP...`).
- `<counterparty_name>`: Payer or receiver entity name.
- `<timestamp>`: Bank-provided transaction date/time.

#### ATM Synthetic Counterpart Rule

When an SMS alert describes an ATM withdrawal (`atm` + `withdraw`), the engine generates two balanced transactions:

1. Bank `DEBIT` on the originating bank account with reference `<transaction_reference>`.
2. Synthetic Cash `CREDIT` on the local cash wallet with reference `CASH_ATM_<transaction_reference>`, preserving net business liquidity.

### 3. Deduplication Engine (`TransactionDeduplicator`)

- **Window Duration:** 2 minutes (`120_000 ms`).
- **Criteria for Duplicate:**
  - Matching `<bank_id>`.
  - Matching `<account_number>`.
  - Matching `type` (`CREDIT` vs `DEBIT`).
  - Matching `<amount>`.
  - Time delta: `Math.abs(candidate.time - existing.time) <= 120_000 ms`.
- **Conflict Resolution:** If a duplicate is detected, the version containing an official `<transaction_reference>` and `<balance>` is retained; unconfirmed alerts are pruned.

### 4. Durable Account Ownership Matching (`AccountIdentity`)

Determines whether an SMS alert belongs to a registered account:

```typescript
export function transactionBelongsToAccount(params: {
  transaction: Transaction;
  account: Account;
  bank: Bank;
  accounts: readonly Account[];
}): boolean {
  if (params.account.bank !== params.bank.id) return false;

  if (params.bank.uniformMasking) {
    const maskLen = params.bank.maskPattern ?? 4;
    const accountSuffix = params.account.accountNumber.slice(-maskLen);
    const txSuffix = params.transaction.accountNumber?.slice(-maskLen);
    return accountSuffix === txSuffix;
  }

  return params.account.accountNumber === params.transaction.accountNumber;
}
```

### 5. Running Balance Reconciliation

During historical reparse:

1. Sorts all confirmed transactions chronologically (`time ASC`).
2. Identifies transactions containing explicit bank `<balance>` snapshots.
3. Computes delta intervals and reconciles missing balances backwards from the latest verified balance anchor.

---

## 4. Supabase Cloud Sync & Realtime Cashier Broadcast

Syncing with Supabase is **not an optional feature**; it is the core multi-device architectural bridge connecting the business owner to frontline cashiers.

```
[Owner Phone: Ingests SMS]
          │
          ▼
[Local MMKV Ledger Updated (0ms)]
          │
          ▼
[Pushed to Supabase `transactions` table]
          │
          ▼
[Postgres RLS + Database Trigger]
          │
          ├─► Persists row with UNIQUE(business_id, source_fingerprint)
          │
          └─► Strips sensitive fields (account number, total balance, owner notes)
                    │
                    ▼
          [Supabase Realtime Channel: `branch_<id>_cashiers`]
                    │
                    ▼
          [Cashier Device Counter Tablet]
          - Instant green alert: "ETB 450.00 received from <counterparty_name>"
          - Zero access to owner net worth, bank balances, or profit metrics
```

### Key Security & Multi-Role Invariants

1. **Idempotent Ingestion:** The `transactions` table enforces a database-level `UNIQUE (business_id, source_fingerprint)` constraint. Network retries or multi-pass reparse runs will never create duplicate entries in the cloud.
2. **Sanitized Cashier Payloads:** Cashier devices subscribe to private realtime channels. Payloads are stripped of `<current_balance>`, bank account numbers, and cumulative metrics. Cashiers only receive the verified payment event (`amount`, `flow`, `counterparty_name`, `timestamp`, `reference`).

---

## 5. Scope & Delivery Roadmap

### In Scope for Current Release

- Android `SmsReader` native seam + in-memory test fake.
- `BankDetectionStartupService` with 24h MMKV cache.
- `AddAccountModal` with prefilled account holder suggestions.
- Conditional Home Screen gating (`hasAddedBankAccounts`).
- `AccountTransactionReparseService` with 2-minute anchored duplicate window.
- Full Totals inner-page navigation hierarchy (`BankDetailView`, `AccountsSummaryList`, `AccountDetailPage`, `CategorizeTransactionSheet`, `AddCashTransactionSheet`).
- `AccountReparseResultPage` (`/account-reparse-outcome`) with tabbed audit inspector.
- Cash wallet adjustment actions (Expense, Income, Clear, Set Amount).
- Offline-first local state backed by Legend-State v2 and Nitro MMKV v4.
- Supabase persistence pipeline with Realtime Cashier Broadcast.

### Out of Scope (Deferred to Next Milestone)

- Multi-page decorative onboarding walkthrough carousels (onboarding remains focused on the Home screen's `DetectedBanksWidget`).
- Advanced algorithmic cashflow forecasting and automated AI budget runway predictions.
- In-app bank transfer generation / USSD automation.

---

## 6. Frontier Questions for the Grilling Session (`/grill-me`)

The following edge cases must be evaluated during the architectural stress-testing session:

1. **Dual-SIM Routing Collisions:** If an Ethiopian merchant uses a dual-SIM phone (SIM 1: Personal Telebirr, SIM 2: Shop Telebirr), how does the pipeline route incoming payments that lack an account number in the SMS text if the Android OS masks the `subscriptionId`?
2. **ATM Counterpart Duplication during Reparse:** If an account is reparsed after months of usage, does the synthetic `CASH_ATM_<REF>` transaction generation check for pre-existing cash adjustments to avoid inflating cash wallet balances?
3. **High-Frequency Merchant Deduplication:** In high-volume shops where multiple customers pay identical amounts (e.g. ETB 100.00 for lunch) within 120 seconds, does the 2-minute anchored deduplication window mistakenly drop legitimate transactions that have distinct or missing references?
4. **Reimbursement Cascade Invalidation:** If a user deletes or recategorizes a parent transaction in `AccountDetailPage`, how does the system notify or unbind the associated reimbursement allocations linked in `ReimbursementLinkSheet`?
5. **Realtime Broadcast Latency vs. Reparse Overwrite:** If a cashier receives a payment event via Realtime Broadcast while the owner is actively running a historical reparse of the same account, how does Legend-State resolve the concurrent write to avoid state jitter?
