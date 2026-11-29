# Totals Flutter to Authentic Translation Blueprint

**Date:** 2026-11-22  
**Target Repository:** Authentic (React Native, Expo SDK 57, TypeScript, Legend-State v2, MMKV v4, Supabase)  
**Primary Source:** Totals Flutter Playstore Version (`totals-playstore-version-latest/app/lib/`)  
**Specification:** `IMPLEMENTATION_PLAN.md`

---

## 1. Executive Summary & Translation Philosophy

### The Flaw of Line-by-Line Translation

The existing TypeScript attempt in `src/services/sms_service.ts` (2,330 lines) and `src/services/account_reparse_service.ts` (277 lines) failed because it attempted a literal line-by-line syntax translation from Dart to TypeScript:

- **Shallow Indirection:** Replicated Flutter's multi-layered repository classes (`TransactionRepository`, `AccountRepository`) as commented-out stubs or thin passthroughs.
- **Leaky Telephony Internals:** Leaked Android SQL `ContentResolver` projection columns (`_id`, `sub_id`, `date`) and custom `SmsFilter` builders across four different caller modules.
- **Untyped Mutation Assembly Lines:** Made `extractTransactionDetails` return `Promise<any>`, forcing both live ingestion and historical reparse to execute duplicated 8-step procedural mutation pipelines.
- **Fragmented Invariants:** Deduplication was split across four files with conflicting semantics (live sync used FNV-1a hashes and Dashen balance rules, while reparse used an ad-hoc 2-minute time window).

### The Deep-Module Architectural Target

To achieve production stability and testability, Authentic must translate Totals' battle-tested financial logic into **deep modules** placed at clean seams:

1. **Pure In-Process Kernel:** Regex extraction, number sanitization, account identity canonicalization, and deduplication are 100% pure TypeScript functions with zero I/O and zero async mocks.
2. **Encapsulated Telephony Seam:** Native Android `ContentResolver` queries are hidden behind time-bounded range methods (`readRecent`, `readRange`) returning normalized domain objects.
3. **Reactive Local Ledger:** State is managed via **Legend-State v2** fine-grained observables persisted synchronously to **MMKV v4** via Nitro modules.
4. **Resilient Cloud Persistence:** Supabase PostgreSQL sync operates asynchronously in the background via offline-first dirty tracking, keeping local mutations completely decoupled from network latency.

---

## 2. Subsystem 1: SMS Ingestion & Telephony

### Primary Source Mechanisms in Totals

_Source: `reference-totals/services/sms_service.dart:160–286`_

Totals handles three distinct SMS ingestion paths:

1. **Foreground Real-time Broadcast:** Handled by `_telephony.listenIncomingSms(...)` (`sms_service.dart:160–200`). When the app is in memory, incoming SMS triggers `handleForegroundMessage`.
2. **Doze-Mode Catch-Up:** Android power management suspends background listeners. On app resume, Totals calls `syncMissedBankSmsSinceLastCatchup()` (`sms_service.dart:224–255`), which reads a persistent millisecond cursor `_lastSmsCatchupPrefKey` from `SharedPreferences` and queries messages between `lastCatchupAt` and `DateTime.now()`.
3. **Historical Range Ingestion:** Uses `_syncBankSmsRange` (`sms_service.dart:257–286`) with SQL boundaries:
   ```dart
   SmsFilter.where(SmsColumn.DATE).greaterThanOrEqualTo(lowerBound)
       .and(SmsColumn.DATE).lessThanOrEqualTo(upperBound)
   ```

### Authentic Translation: Deep `SmsReader` Seam

Instead of forcing TypeScript callers to assemble SQL `SmsFilter` objects and manage raw ContentResolver strings, decouple the telephony boundary behind a deep `SmsReader` module:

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

#### Key Implementation Invariants

- **Column Encapsulation:** Native projection (`_id`, `address`, `body`, `date`, `sub_id`) is hardcoded inside the Android module implementation (`SmsReaderModule.kt`).
- **Timestamp Normalization:** Converts Android epoch milliseconds to JavaScript `Date` instances at the boundary.
- **Two Adapters for the Seam:**
  1. `AndroidSmsReaderAdapter`: Calls native Expo module via `requireNativeModule('SmsReader')`.
  2. `InMemorySmsReaderAdapter`: In-memory array fake used for instant, deterministic end-to-end testing without native builds.

---

## 3. Subsystem 2: Pattern Matching & Financial Extraction

### Primary Source Mechanisms in Totals

_Source: `reference-totals/utils/pattern_parser.dart:6–294` and `reference-totals/models/sms_pattern.dart:1–88`_

1. **Named Regex Groups:** Totals patterns use Python/Dart regex capture groups:
   - `amount`: Transaction value (`pattern_parser.dart:40–49`).
   - `balance`: Current balance (`pattern_parser.dart:51–57`).
   - `account`: Account number or mask (`pattern_parser.dart:59–106`).
   - `reference`: Bank confirmation code (`pattern_parser.dart:108–116`).
   - `creditor` / `receiver`: Counterparty names (`pattern_parser.dart:125–133`).
   - `serviceCharge` / `vat`: Transaction fees (`pattern_parser.dart:135–144`).
   - `time`: Bank timestamp string (`pattern_parser.dart:146–155`).
2. **Account Masking Rules:**
   - Uniform Masking (`bank.uniformMasking == true`): If `raw.length >= bank.maskPattern`, Totals extracts the last `maskPattern` digits (`pattern_parser.dart:73–94`). For example, Dashen uses 3-digit masks; Awash uses 4-digit masks.
3. **ATM Cash Withdrawal Heuristics:**
   _Source: `reference-totals/services/sms_service.dart:748–782`_
   - Detects ATM debits by checking if pattern description or message body contains `"atm"` and `"withdraw"`.
   - Automatically generates a synthetic counterpart `CREDIT` transaction for the user's cash account with reference `CashConstants.buildAtmReference(ref)` (`CASH_ATM_<REF>`), preserving double-entry ledger balance.
4. **Receipt Link Resolution:**
   _Source: `reference-totals/utils/transaction_link_utils.dart:1–153`_
   - Normalizes embedded HTTP/HTTPS URLs matching `https?://[^\s<>"]+`.
   - Prioritizes URLs containing the transaction reference code; falls back to bank-specific URL templates (e.g., Telebirr web receipt URL).

### Authentic Translation: Pure `TransactionParser` Module

```typescript
export interface ParsedTransactionCandidate {
  readonly bankId: number;
  readonly type: "CREDIT" | "DEBIT";
  readonly amount: number;
  readonly reference: string;
  readonly currentBalance: number | null;
  readonly accountNumber: string | null;
  readonly creditor: string | null;
  readonly receiver: string | null;
  readonly serviceCharge: number | null;
  readonly vat: number | null;
  readonly transactionLink: string | null;
  readonly time: Date;
  readonly isAtmWithdrawal: boolean;
  readonly sourceFingerprint: string;
}

export interface TransactionParser {
  parse(
    sms: NormalizedSms,
    context: {
      readonly banks: readonly Bank[];
      readonly patterns: readonly SmsPattern[];
    },
  ): ParsedTransactionCandidate | null;
}
```

#### Rules to Enforce

- **Zero I/O:** The parser takes banks and patterns as read-only arguments. It never performs async database queries or network calls.
- **Python-to-JS Regex Compatibility:** Converts `(?P<name>...)` syntax to standard ES2018 named capture groups `(?<name>...)`.
- **Numeric Sanitization:** Removes commas, currency tokens (`ETB`, `Birr`), and trailing dots before parsing (`_cleanNumber` at `pattern_parser.dart:277–285`).

---

## 4. Subsystem 3: Ethiopian Account Identity & SIM Resolution

### Primary Source Mechanisms in Totals

_Source: `reference-totals/utils/account_identity.dart:1–465`_

In Ethiopian mobile banking, telephone numbers and bank accounts present unique identity challenges:

1. **SIM Number Canonicalization:**
   _Source: `account_identity.dart:10–31`_
   SIM-based wallets (Telebirr, CBE Birr, M-Pesa) deliver numbers in multiple formats: `0911223344`, `911223344`, `251911223344`, or `00251911223344`. All must canonicalize to `0` + 9 digits:
   ```dart
   if (digits.startsWith('00251') && digits.length == 14) digits = digits.substring(2);
   if (digits.startsWith('251') && digits.length == 12) return '0${digits.substring(3)}';
   if (digits.length == 9 && (digits.startsWith('9') || digits.startsWith('7'))) return '0$digits';
   ```
2. **Account Ownership Precedence (Strict Priority):**
   _Source: `account_identity.dart:214–300`_
   When an SMS arrives, assigning ownership to a registered account follows this deterministic precedence:
   1. **Explicit Greeting Match (`Dear <Name>`):** If the SMS opens with `Dear Aster ... to Kebede`, Aster is the owner. Body mentions of Kebede are counterparty, not owner.
   2. **Contextual Account Anchor:** Checks for phrases like `"your account 1234"` (`account_identity.dart:304–317`). An unmatched explicit anchor acts as a **veto** preventing wrong assignments.
   3. **Delivering SIM Card (`sourceSubscriptionId`):** Matches the hardware SIM slot ID stored in `account.smsSubscriptionId`.
   4. **Parsed Account Number Match:** Last digits match `account.accountNumber` taking bank masking into account.
   5. **Single Default Bank Account:** If ambiguous and bank has exactly one account with `isDefault == true`, assigns to default account.

### Authentic Translation: `AccountIdentityResolver` Module

```typescript
export interface AccountIdentityResolver {
  canonicalizeNumber(bank: Bank, raw?: string | null): string | null;
  resolveOwner(params: {
    bank: Bank;
    accounts: readonly Account[];
    messageBody: string;
    parsedAccountNumber?: string | null;
    sourceSubscriptionId?: number | null;
  }): Account | null;
}
```

---

## 5. Subsystem 4: Multi-Tier Deduplication Engine

### Primary Source Mechanisms in Totals

_Source: `reference-totals/utils/sms_transaction_source.dart:138–163` and `reference-totals/utils/transaction_duplicate_detector.dart:1–531`_

Totals implements four layers of deduplication to prevent phantom rows across broadcast re-delivery, historical re-scans, and Doze recovery:

| Tier       | Mechanism                         | Totals Reference                              | Rule Details                                                                                                                                            |
| :--------- | :-------------------------------- | :-------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Tier 1** | Scoped Reference Identity         | `sms_transaction_source.dart:88–113`          | Exact match on bank transaction reference. Telebirr debit/credit legs receive stable suffixes (`__totals_tb_leg_credit`).                               |
| **Tier 2** | FNV-1a 64-bit SMS Fingerprint     | `sms_transaction_source.dart:138–163`         | 64-bit hash of `sms\|v2\|$bankId\|$sender\|$normalizedBody`. Ignores timestamp differences between broadcast and inbox.                                 |
| **Tier 3** | Dashen Balance & Amount Heuristic | `transaction_duplicate_detector.dart:23–53`   | Dashen debits often omit unique references. Flags duplicate if `same amount + same currentBalance + same account suffix within 10 hours`.               |
| **Tier 4** | Temporal Cluster Window           | `account_transaction_reparse_service.dart:34` | During historical reparse, unreferenced broadcast messages within 2 minutes (`_sourceAnchoredDuplicateWindow`) with same amount and bank are collapsed. |

### Duplicate Merging & Keeper Selection

_Source: `transaction_duplicate_detector.dart:362–445`_
When merging duplicates, Totals selects the "keeper" with the highest information score (`_detailScore`):

- Favors manual owner assignments (`+10000 points`).
- Favors rows with populated receiver, creditor, VAT, service charge, and receipt links.
- Merges selected category IDs and notes so user edits are never lost.

### Authentic Translation: Pure `TransactionDeduplicator` Module

```typescript
export interface DuplicateCheckResult {
  readonly isDuplicate: boolean;
  readonly reason: string | null;
  readonly duplicateOf?: Transaction;
  readonly mergedCandidate?: Transaction;
}

export interface TransactionDeduplicator {
  checkDuplicate(
    candidate: ParsedTransactionCandidate,
    existing: readonly Transaction[],
    options?: { windowMs?: number },
  ): DuplicateCheckResult;
}
```

---

## 6. Subsystem 5: Offline-First Storage & Cloud Synchronization

### Flutter Architecture vs Authentic Architecture

```
Flutter (Totals):
[SMS] ➔ [sms_service.dart] ➔ [sqflite DB] + [SharedPreferences] ➔ [Provider] ➔ [Widgets]

Authentic Target:
[SMS] ➔ [SmsIngestionPipeline] ➔ [Legend-State v2 Observable]
                                      │
              ┌───────────────────────┴───────────────────────┐
              ▼ (Sync, Synchronous)                          ▼ (Async, Background)
        [MMKV v4]                                       [Supabase Sync Engine]
   (Offline-First Local DB)                      (PostgreSQL + RLS + Option B Sync)
              │                                               │
        [React Native UI]                             [Realtime Broadcast]
   (Fine-Grained Micro-Updates)                     (Live Feed to Cashier Devices)
```

### 1. Legend-State v2 Observable Ledger

_Reference: `.agents/skills/legend-state/SKILL.md`_

- Observable state stores: `transactionStore$`, `accountStore$`, `categoryStore$`.
- State mutation using `.set()` and `.assign()`; UI reads with `observer()` and fine-grained `.get()`.
- Batch all state mutations using `batch(() => { ... })` so adding transactions and updating account balances trigger a single atomic render pass.

### 2. MMKV v4 Local Persistence

_Reference: `IMPLEMENTATION_PLAN.md:51–79`_

- Uses `react-native-nitro-modules` and `createMMKV({ id: 'authentic_ledger' })`.
- Synchronous reads on app boot (`0ms` splash wait).
- Persisted state key: `transactions_v1`, `accounts_v1`.

### 3. Supabase Cloud Sync (Option B Offline Synchronization)

_Reference: `IMPLEMENTATION_PLAN.md:148–200`_

- Local mutations assign dirty metadata: `sync_status: 'PENDING'`, `updated_at: timestamp`.
- Sync worker flushes pending items when network connectivity is verified via `expo-network`.
- **Database Schema Constraints:** `UNIQUE (business_id, source_fingerprint)` on `transactions` table guarantees database-level idempotency against network retries.

### 4. Multi-Role Business Distribution Model

_Reference: `IMPLEMENTATION_PLAN.md:343–350`_

- **Owner Device:** Registers SMS phone, parses transactions, displays lifetime totals and profit summaries.
- **Cashier Devices:** Authenticate via username/password; subscribe to private branch channel via Supabase Realtime Broadcast.
- **Sanitized Realtime Broadcast:** Database trigger strips `current_balance`, account numbers, and owner private data before broadcasting the payload to cashier devices. Cashiers see only daily sales summaries.

---

## 7. Milestone-by-Milestone Implementation Blueprint

```mermaid
flowchart LR
    M1["<b>Milestone 1</b><br/>Pure Domain Kernel<br/>(Parser, Identity, Dedup)"] --> M2["<b>Milestone 2</b><br/>SmsReader Seam<br/>(Native Android Bridge)"]
    M2 --> M3["<b>Milestone 3</b><br/>Reactive Ledger<br/>(Legend-State + MMKV)"]
    M3 --> M4["<b>Milestone 4</b><br/>Cloud Sync & Broadcast<br/>(Supabase Option B)"]
```

### Milestone 1: Pure Domain Kernel (Zero I/O)

_Goal: Port all financial algorithms, regex extraction, identity canonicalization, and deduplication into pure TypeScript modules._

- **Deliverables:**
  - `src/domain/parser/transaction_parser.ts`
  - `src/domain/identity/account_identity.ts`
  - `src/domain/deduplication/transaction_deduplicator.ts`
- **Testing Surface (`/tdd`):**
  - Unit tests running against sample Ethiopian bank SMS fixtures (`sample-sms.ts`, CBE, Awash, Dashen, BOA, Telebirr).
  - 100% in-process test pass without React Native or Android environment.

### Milestone 2: Native Android SMS Reader Seam

_Goal: Replace raw ContentResolver builders with a clean, decoupled `SmsReader` port._

- **Deliverables:**
  - `modules/sms-reader/src/SmsReader.ts` (Interface & types)
  - `modules/sms-reader/android/.../SmsReaderModule.kt` (Android ContentResolver adapter)
  - `src/adapters/in_memory_sms_reader.ts` (Test fake)
- **Testing Surface (`/tdd`):**
  - Verify query range filtering and ContentResolver projection mapping.

### Milestone 3: Reactive Ingestion Pipeline & Local MMKV Ledger

_Goal: Replace 2,330-line `sms_service.ts` with a deep `SmsIngestionPipeline` backed by Legend-State v2 and MMKV v4._

- **Deliverables:**
  - `src/domain/pipeline/sms_ingestion_pipeline.ts`
  - `src/stores/transaction_store.ts` (Legend-State v2 observable)
  - `src/stores/account_store.ts` (Legend-State v2 observable)
  - `src/persistence/mmkv_storage.ts` (MMKV v4 adapter)
- **Testing Surface (`/tdd`):**
  - Ingest raw SMS batch, verify atomic ledger update, account balance recalculation, and MMKV serialization.

### Milestone 4: Supabase Sync Engine & Cashier Broadcast

_Goal: Connect the local ledger to Supabase with Option B offline sync and Realtime Broadcast._

- **Deliverables:**
  - `src/sync/supabase_sync_engine.ts` (Dirty tracking, outbox queue, backoff retry)
  - `src/sync/cashier_broadcast_service.ts` (Supabase Realtime subscription)
- **Testing Surface (`/tdd`):**
  - Verify offline transaction queuing, idempotency on fingerprint conflict, and payload sanitization for cashiers.

---

## 8. Verification & Review Strategy

Each milestone follows the **engineering skill discipline**:

1. **Scoping:** Run `/grill-with-docs` to lock terms in `GLOSSARY.md` and architecture decisions in `docs/adr/`.
2. **Task Graph:** Run `/to-spec` ➔ `/to-tickets` to split into blocker-first tracer bullets.
3. **Execution:** Build using `/implement` driven test-first by `/tdd` (`Red ➔ Green ➔ Refactor`).
4. **Verification:** Run `/code-review` against the merge-base (`git diff <fixed-commit>...HEAD`) on two independent axes:
   - **Standards Axis:** Enforces deep module interfaces, zero Fowler smells, and Legend-State v2 rules.
   - **Spec Axis:** Validates 100% behavioral equivalence against this blueprint and Totals Flutter reference files.
5. **Session Close:** Run `/retro` to update coding standards and environment tooling before the next milestone.

---

## 9. Visual UI/UX & System Utilities Inventory (From 31 Real-Device Screenshots)

Based on the complete 31-screenshot walk of the Totals production application, the following system capabilities and screen topologies are codified for Authentic:

### 1. The Profiles Domain Discovery

- **Source:** Screenshot `7:34 (Profiles)`
- **Current State:** A shallow list with `+ Create New Profile`, showing `Business` and `Personal` profiles with a toggle tap to activate.
- **Authentic Target:** Replace this profile switcher with the first-class `Business & Branches` domain. A business owner does not "switch profiles" to see their store; their business owns `Branches` (e.g. Bole, Merkato) with dedicated cash drawers and counter cashier terminals.

### 2. Tools & Production Resiliency Utilities

- **Failed Parsings Queue (`Tools > Failed Parsings`):** A dedicated quarantine screen for bank SMS alerts that failed regex pattern matching. Allows manual inspection, pattern learning, and reporting.
- **Remote OTA Pattern Updates (`You > Fetch SMS Patterns`):** Downloads updated bank regex rules from the remote server without requiring a Play Store release when CBE/Telebirr alter their SMS format.
- **Payment Verification Utility (`Tools > Verify Payments`):** Receipt and QR scanning interface, which evolves in Authentic into the real-time cashier payment verification terminal.
- **Android Battery Optimization Bypass (`Notifications > Battery optimization`):** System permission flow prompting the user to whitelist the app from Android battery killing, guaranteeing background SMS reader survival.

### 3. Reporting & Calendar Localization

- **Dual Calendar System (`You > Calendar`):** Native bottom sheet supporting both Gregorian (`GC`) and Ethiopian Calendar (`EC`). Essential for daily store closes and monthly VAT/turnover tax compliance in Ethiopia.
- **Daily Closing Summaries (`Notifications > Spending summaries`):** Configurable daily close alert at `8:00 PM` (or store closing time), which in Authentic serves as the end-of-day register Z-report (Cash Drawer balance, verified digital payments, and credit sales).
