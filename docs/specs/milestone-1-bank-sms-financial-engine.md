# Specification: Milestone 1 — Bank SMS Financial Engine with Local MMKV Persistence & Cashier Verification

## Problem Statement

Ethiopian retail merchants, shop owners, and restaurant operators face severe friction managing customer digital bank transfers (Commercial Bank of Ethiopia / CBE Birr, Telebirr, Awash Bank, Dashen Bank, Bank of Abyssinia):

1. **The Owner's Phone Bottleneck**: The bank account receiving customer payments is registered to the business owner's personal SIM card. Cashiers at the store counter must constantly call or text the owner during busy checkout lines to ask, *"Did the 450 Birr Telebirr arrive?"*, causing line congestion and customer frustration.
2. **Checkout Verification Delays**: In noisy, crowded shops, cashiers lack an immediate, glanceable way to confirm payments. Unlocking a phone and scanning small SMS text wastes valuable transaction time.
3. **Revenue Double-Counting on Credit Sales (*Kireda*)**: In Ethiopian commerce, goods are frequently sold on store credit and paid days later via bank transfer. Existing personal finance trackers record the later bank transfer as a new sale, falsely inflating sales volume and confusing business tax records.
4. **Hardware Constraints of Cashier Devices**: Shop cashier terminals are typically budget Android smartphones (Tecno, Infinix, Itel with 1GB–2GB RAM). Traditional database queries, unindexed date filtering, and heavy UI rendering cause frequent app freezes and dropped background SMS events.
5. **Privacy and Liquidity Leaks**: When cashiers or store staff use shared store phones, displaying total bank balances (`currentBalance`) exposes the owner's company liquidity and profit margins to employees.
6. **Parsing Failures and Missing Account Numbers**: Bank SMS formats frequently omit explicit account numbers or use proprietary formatting variations. In personal finance apps, these transactions either fail silently or fail to associate with the correct branch account.

## Solution

Authentic delivers an offline-first, high-performance financial transaction engine tailored for Ethiopian business workflows:

1. **Unified High-Throughput Ingestion Engine**:
   - Ingests historical SMS messages via memory-safe Kotlin cursor windowing.
   - Listens to real-time incoming bank SMS via a native Android background `BroadcastReceiver` and headless JS task that processes transactions even when the application is backgrounded or killed.
   - Canonicalizes Ethiopian bank SMS across CBE, Telebirr, Awash, Dashen, and Bank of Abyssinia using deterministic regex patterns.
2. **Pure Totals Parity & Legend-State v2 Architecture**:
   - Replaces ad-hoc stores with clean 1:1 Totals providers (`src/providers/` for transactions, accounts, business context, and failed parses) powered internally by Legend-State v2 fine-grained observables.
   - Persists all financial transactions, accounts, and audit records synchronously to local disk via **MMKV v4** using a dedicated Nitro Modules adapter (`ObservablePersistMMKVv4`).
3. **Business Financial Integrity & Double-Counting Guard**:
   - Categorizes transactions using `flow_type` (`DIRECT_SALE`, `DEBT_SETTLEMENT`, `INTERNAL_TRANSFER`, `OWNER_EQUITY`, `SUPPLIER_EXPENSE`, `OPERATING_EXPENSE`).
   - Automatically links credit repayments to the underlying customer debt entry, decrementing receivables without inflating sales totals.
   - Decomposes gross transaction values into net amounts, `vat`, and `service_charge`.
4. **Glanceable Cashier Verification**:
   - Dispatches a high-priority system lock-screen notification with distinctive haptic vibration and sound upon transaction arrival, displaying `{ sender, amount, currency, bank, reference, time }`. Cashiers verify payment at a glance without unlocking the device.
   - Strictly conceals `currentBalance` in cashier and staff view projections.
5. **Account Management & Reparsing Pipeline**:
   - Attributes bank messages to the correct branch account, with deterministic fallback to `isDefault` accounts when bank SMS messages omit account numbers.
   - Retains unparseable financial messages in `failed_parses` and provides an automated reparsing service to re-process historical records when regexes or bank accounts are updated.
   - Preserves verbatim raw SMS text in `transaction_source_sms` locally for instant payment dispute resolution.
6. **Reactive Tamagui UI**:
   - Implements a fast, reactive cashier and owner dashboard in `src/app/index.tsx` using Tamagui observer components with zero unnecessary re-renders.

---

## User Stories

### Historical Import & Onboarding
1. As a business owner, I want to scan my phone's historical inbox SMS during onboarding, so that my past bank transactions are instantly converted into business records.
2. As a business owner on a budget 1GB Android phone, I want historical SMS scanning to run in chunked batches of 50, so that the phone never runs out of memory or crashes.
3. As a business owner, I want the historical scanner to skip non-financial text messages (promotions, personal chats), so that only bank transfers are parsed.
4. As a business owner, I want historical import to be idempotent, so that running the import multiple times never creates duplicate transactions.
5. As a business owner, I want to see a clear progress indicator during historical SMS import, so that I know how many messages have been processed.

### Real-Time Ingestion & Background Lifecycle
6. As a cashier, I want incoming customer bank transfer SMS messages to be captured immediately while the app is in the background, so that I never have to keep the screen on all day.
7. As a cashier, I want incoming bank SMS messages to be captured when the device is locked or the app is killed, so that transactions are never dropped during network or battery drops.
8. As a cashier, I want incoming SMS messages to be parsed and committed directly to local MMKV storage in a headless background task, so that persistence does not depend on an active UI component.
9. As a cashier opening the app after Android Doze mode, I want the app to automatically catch up on missed bank SMS messages, so that no transactions are missed.

### Cashier Checkout Verification
10. As a cashier serving a line, I want an instant heads-up system notification with haptic vibration when a customer payment arrives, so that I know payment succeeded without looking at the screen.
11. As a cashier, I want the incoming payment notification to display the payer name, amount, bank, reference number, and timestamp, so that I can verify payment directly from the lock screen.
12. As a cashier, I want a distinctive sound alert to play when a payment arrives, so that I can hear confirmation even while bagging items.
13. As a cashier, I want the transaction list to update reactively without pulling to refresh, so that I can see the new payment card immediately.
14. As a cashier, I want to search transactions by reference number, so that I can quickly verify a customer's payment screenshot if a dispute arises.
15. As a cashier, I want to search transactions by payer name or amount, so that I can quickly locate a specific transfer.
16. As a cashier, I want to tap "View Original SMS" on a transaction card, so that I can show the raw bank text to a skeptical customer to resolve a dispute.
17. As a cashier, I want to see today's shift total of direct sales, so that I can reconcile my shift cash drawer and bank transfers at the end of the day.

### Privacy & Role Security
18. As a business owner, I want my bank account total balance (`currentBalance`) to be concealed on cashier devices, so that employees cannot see my company's liquidity or profits.
19. As a business owner, I want to see my actual bank balances and lifetime revenue on my owner dashboard, so that I have full visibility into my business finances.

### Business Financial Accounting & Double-Counting Prevention
20. As a business owner, I want an incoming bank transfer that settles a credit sale (*Kireda*) to be classified as a `'DEBT_SETTLEMENT'`, so that it does not double-count in my daily sales revenue.
21. As a business owner, I want an incoming customer payment for goods sold today to be classified as a `'DIRECT_SALE'`, so that it immediately increases my daily sales total.
22. As a business owner, I want internal transfers between my own accounts to be classified as `'INTERNAL_TRANSFER'`, so that moving money between CBE and Telebirr does not register as new revenue.
23. As a business owner, I want owner cash injections to be classified as `'OWNER_EQUITY'`, so that personal funds added to the business account are not treated as taxable sales.
24. As a business owner, I want outgoing payments to suppliers to be classified as `'SUPPLIER_EXPENSE'` or `'COGS'`, so that my operational costs are accurately tracked.
25. As a business owner, I want bank service charges and VAT to be separated into dedicated fields on each transaction, so that my tax filings and net margin calculations are exact.

### Auto-Categorization & Account Assignment
26. As a business owner, I want incoming and outgoing transfers to/from recurring counterparties to automatically assign to the correct category via `auto_category_rules`, so that I don't have to manually tag hundreds of transactions.
27. As a business owner with multiple bank accounts at the same bank, I want bank SMS messages that omit the account number to assign automatically to my designated default account (`isDefault: 1`), so that transactions are never orphaned.
28. As a business owner, I want each transaction to record its assignment source (`ownerAssignmentSource: 'account_number_match'` vs `'default_fallback'`), so that I know which transactions used default assignment.
29. As a business owner using a dual-SIM phone, I want SMS messages arriving on SIM 1 vs SIM 2 to map to their respective bank accounts, so that personal and business SIM activity remain separated.

### Diagnostics, Reparsing, and Performance
30. As a business owner, I want unparseable or unrecognized financial SMS messages to be saved to `failed_parses` with diagnostic error details, so that no money movement is lost.
31. As a business owner, I want to trigger a reparse of failed transactions when updated bank regex patterns are downloaded, so that previously failed messages become valid transactions.
32. As a cashier on a low-end phone, I want transaction dates to be pre-indexed into `year`, `month`, `day`, and `week` integer columns, so that filtering by day or month occurs instantaneously without app lag.
33. As a business owner, I want all transactions, accounts, and settings to persist synchronously in MMKV v4, so that data is never lost if the phone battery dies or the OS kills the process.
34. As a cashier, I want the application to function 100% offline without internet or Supabase connection, so that daily store sales continue uninterrupted during telecommunications outages.

---

## Implementation Decisions

### 1. Module and Directory Architecture (1:1 Totals Parity)
- All state modules live in `src/providers/` (`transaction_provider.ts`, `account_provider.ts`, `business_provider.ts`, `failed_parse_provider.ts`), exactly mirroring Totals' provider structure. Legacy `src/store/` files (`store.ts`, `smsStore.ts`) are eliminated.
- Business models live in `src/models/` (`transaction.ts`, `account.ts`, `bank.ts`, `sms_pattern.ts`, `transaction_source_sms.ts`, `business.ts`, `branch.ts`).
- Business logic services live in `src/services/` (`sms_service.ts`, `bank_config_service.ts`, `bank_detection_service.ts`, `account_transaction_reparse_service.ts`).
- Utility functions live in `src/utils/` (`pattern_parser.ts`, `account_identity.ts`, `transaction_duplicate_detector.ts`, `sms_transaction_source.ts`, `transaction_link_utils.ts`).
- Constants live in `src/constants/` (`cash_constants.ts`).

### 2. State Management & MMKV v4 Local Persistence
- State management uses **Legend-State v2 observables** hosted in Totals-matching providers (`transactionProvider$`, `accountProvider$`, `failedParseProvider$`, `businessProvider$`).
- Local persistence uses a custom Legend-State local persistence adapter built for **MMKV v4** (`ObservablePersistMMKVv4`), using `createMMKV({ id: ... })` and synchronous key-value writes.
- Observable state mutations are strictly batched via `batch(() => { ... })` during multi-transaction imports to ensure zero rendering overhead.

### 3. Unified Ingestion Pipeline
Both historical imports and real-time background messages flow through a single execution path:
```
Raw SMS Text & Metadata
  → Message Classification (OTP vs Financial vs Balance vs Non-financial)
  → Pattern Regex Extraction (Amount, Reference, Payer, Account, Balance, Fees)
  → Account Identity Resolution & Dual-SIM Normalization
  → Default Account Fallback Attribution (isDefault)
  → Deterministic Fingerprinting (64-bit FNV-1a Hash)
  → Deduplication Guard (Check fingerprint in MMKV index)
  → Flow Type Classification (DIRECT_SALE vs DEBT_SETTLEMENT)
  → Auto-Categorization Rule Matching (normalizedCounterparty)
  → Calendar Bucket Assignment (year, month, day, week)
  → Synchronous MMKV v4 Commit + Legend-State Observable Update
  → High-Priority Lock-Screen Notification with Haptics (Real-time only)
```

### 4. Database Schema Entities (MMKV & Supabase Parity)
- **`transactions`**:
  `id`, `amount`, `reference` (UNIQUE), `creditor`, `receiver`, `note`, `time`, `status`, `currentBalance`, `serviceCharge`, `vat`, `bankId`, `type` (`'CREDIT'`|`'DEBIT'`), `flowType` (`'DIRECT_SALE'`|`'DEBT_SETTLEMENT'`|`'INTERNAL_TRANSFER'`|`'OWNER_EQUITY'`|`'SUPPLIER_EXPENSE'`|`'OPERATING_EXPENSE'`), `accountNumber`, `ownerAccountNumber`, `categoryId`, `categoryIds`, `year`, `month`, `day`, `week`, `profileId` (mapped to `branchId`), `sourceType` (`'sms'`), `sourceMessageId`, `sourceFingerprint` (UNIQUE), `sourceSubscriptionId`, `ownerAssignmentSource`.
- **`accounts`**:
  `id`, `accountNumber`, `bank`, `balance`, `accountHolderName`, `settledBalance`, `pendingCredit`, `profileId`, `smsSubscriptionId`, `includeInTotals`, `isDormant`, `isDefault` (UNIQUE per bank per branch).
- **`auto_category_rules`**:
  `id`, `counterparty`, `normalizedCounterparty`, `flow` (`'income'`|`'expense'`), `categoryId`, `isPrimary`, `createdAt`.
- **`loan_debt_entries` & `loan_debt_repayments`**:
  Foundational customer credit tracking schema linking transactions to open receivables.
- **`transaction_source_sms`**:
  Local-only table storing verbatim `transactionReference`, `body`, `senderAddress`, `receivedAt`, `messageId` for instant dispute resolution. Excluded from cloud sync.
- **`failed_parses`**:
  `id`, `address`, `body`, `reason`, `timestamp`.

### 5. Cashier Privacy & Verification Heads-Up Notification
- On cashier devices, `currentBalance` is masked/omitted from observable state projections and UI cards.
- Incoming payments dispatch a heads-up lockscreen notification via `expo-notifications` with channel priority `MAX`, sound enabled, and haptic pattern `[0, 250, 250, 250]`, displaying:
  - Title: `[Bank Name] Payment Received`
  - Body: `[Amount] [Currency] from [Sender] (Ref: [Reference])`
  - Subtitle: `[Time]`

### 6. UI Implementation in `src/app/index.tsx`
- Complete rewrite of `src/app/index.tsx` using **Tamagui** reactive components wrapped in `observer()`.
- Renders the reactive transaction feed from `transaction_provider.ts`, with search bar (by reference and sender), date filters, daily shift total badge, and instant payment card updates.

---

## Testing Decisions

### What Makes a Good Test
Tests must assert only **external observable behavior** through the primary ingestion seam, never internal helper methods or intermediate mock states:
- Feed raw SMS strings into `sms_service`.
- Assert resulting state in `transactionProvider$`, `accountProvider$`, `failedParseProvider$`, and notification dispatch payloads.
- Verify synchronous persistence in MMKV storage.

### Modules Tested
1. **Unified Ingestion Pipeline (`sms_service.test.ts`)**:
   - CBE Credit (direct sale) with reference, account number, and balance.
   - Telebirr Payment alert with transaction ID, fee, and payer phone number.
   - Awash Bank debit with service charge and VAT.
   - Dashen Bank transfer with masked account matching.
   - Bank of Abyssinia (BOA) transfer with dual-SIM attribution.
   - Duplicate message handling across historical inbox and real-time broadcast.
   - Missing account fallback to `isDefault` account with `ownerAssignmentSource: 'default_fallback'`.
   - Credit settlement message tagging with `flow_type: 'DEBT_SETTLEMENT'`.
2. **Account Reparsing Pipeline (`account_transaction_reparse_service.test.ts`)**:
   - Reparsing `failed_parses` after adding new pattern definitions.
   - Re-attributing transactions when a new account is registered.
3. **Privacy Projections (`transaction_provider.test.ts`)**:
   - Verifying `currentBalance` is hidden in cashier role context.

### Prior Art & Fixtures
- Test suite utilizes real anonymized Ethiopian bank SMS text fixtures stored in `src/data/sample-sms.ts` and `assets/sms_patterns.json`.

---

## Out of Scope

The following features belong to subsequent milestones and are explicitly excluded from Milestone 1:
- Supabase Generic Remote Persistence & Realtime synchronization (Milestone 3).
- Google OAuth login and multi-branch organizational switching (Milestone 4).
- Staff member creation with username/password auth (Milestone 5).
- Full customer credit ledger (*Kireda*) UI, customer statements, and SMS reminders (Milestone 2).
- Excel/CSV financial report export (Milestone 6).
- Android Notification Interception (`NotificationListenerService`).

---

## Further Notes

- **Native Dependencies**: Relies on `react-native-mmkv` v4 with Nitro Modules, `expo-sms-listener` background receiver, `expo-notifications`, and `modules/sms-reader` Kotlin cursor module. Must be verified in development builds, not Expo Go.
- **Reference Codebase**: All TypeScript services and models directly mirror the Dart logic in `reference-totals/lib/`.
