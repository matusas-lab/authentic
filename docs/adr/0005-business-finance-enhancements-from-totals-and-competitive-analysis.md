# 0005: Business Finance Enhancements from Totals and Competitive Analysis

> [!NOTE]
> **Historical Record / Partial Supersession:** Originally recorded alongside `0002` and renumbered to `0005` for unique ADR indexing. The domain enhancements below remain active, while the earlier camelCase field names (`normalizedCounterparty`, `currentBalance`, `isDefault`, etc.) and Milestone 1/2 placement of Cashier masking, Cashier verification notifications, and Kireda UI have been superseded by [CODING_STANDARDS.md](file:///d:/_Web_Dev/side-projects/authentic/CODING_STANDARDS.md), [GLOSSARY.md](file:///d:/_Web_Dev/side-projects/authentic/GLOSSARY.md), [ADR 0002](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0002-supabase-schema-and-totals-exclusions.md), [ADR 0003](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0003-legend-state-v2-mmkv4-sync-and-bootstrap.md), and [IMPLEMENTATION_PLAN.md](file:///d:/_Web_Dev/side-projects/authentic/IMPLEMENTATION_PLAN.md) (`snake_case` DB models; Cashier concealment/broadcast in Milestones 5–6; Kireda UI in Milestone 7b / post-MVP).

## Context
Following an in-depth audit of Totals' `database_helper.dart` (tracing SQLite migrations v1 through v33) and a competitive review of emerging-market MSME fintechs (Hisab Expert, OkCredit, Paytm Business Khata), we evaluated which database entities and personal finance assumptions from Totals required adjustment for an Ethiopian commercial business context.

Totals was engineered as a personal finance tracker. While its parsing, deduplication, and SIM-detection logic are robust, personal finance lacks core business primitives such as customer credit ledgers (*Kireda*), counterparty-based tax/supplier classification, role-based visibility, and cashier checkout verification workflows.

## Decisions

### 1. Schema Enhancements Adopted from Totals
We promote the following tables and columns from Totals into Authentic's local MMKV and Supabase schemas:
- **`auto_category_rules`**: Automatic counterparty categorization (`normalizedCounterparty`, `flow`, `categoryId`, `isPrimary`) to classify recurring supplier disbursements and customer deposits.
- **`loan_debt_entries` & `loan_debt_repayments`**: Customer credit (*Kireda*) and repayment ledger linking partial bank transfer repayments to outstanding credit entries.
- **`vat` & `service_charge`**: Explicit decomposition of gross transaction amounts for formal tax (ERCA/MOR) reporting and net revenue calculation.
- **Calendar Buckets (`year`, `month`, `day`, `week`)**: Pre-computed integer date columns with composite indices to deliver instantaneous daily/monthly dashboard aggregation on low-end 1GB/2GB RAM Android devices without runtime ISO date parsing.
- **`transaction_source_sms`**: Verbatim raw SMS retention in local device storage (MMKV/SQLite) for unassailable customer dispute resolution, excluded from cloud sync to save bandwidth.
- **Account Defaulting (`isDefault`, `ownerAssignmentSource`)**: Deterministic account attribution for bank SMS messages that omit the account number.

### 2. Business Finance Adjustments & Double-Counting Guard
- **Revenue Double-Counting Guard (`flow_type`)**:
  Transactions include `flow_type` (`'DIRECT_SALE'`, `'DEBT_SETTLEMENT'`, `'INTERNAL_TRANSFER'`, `'OWNER_EQUITY'`, `'SUPPLIER_EXPENSE'`, `'OPERATING_EXPENSE'`). When an incoming bank transfer represents a settlement of an earlier credit sale, it is tagged `'DEBT_SETTLEMENT'`, decrementing accounts receivable while strictly excluding it from the daily/monthly sales volume calculation.
- **Strict Role-Based Account Balance Concealment**:
  `currentBalance` (extracted from bank SMS) is strictly restricted to verified Business Owners. Cashier and staff device payloads and UI cards mask or omit bank balances entirely, displaying only transaction verification details.
- **Verification Notification with Haptic Feedback**:
  Real-time incoming payment detection triggers an immediate heads-up lock-screen system notification accompanied by haptic vibration and sound. The notification explicitly exposes `sender`, `amount`, `currency`, `bank`, `reference`, and `time`, allowing cashiers in physical retail queues to verify payment without unlocking the phone or opening the application.
- **Failed Parse Diagnostics and Reparsing**:
  `failed_parses` is retained alongside `account_transaction_reparse_service.ts`, enabling business owners to inspect unrecognized bank alerts and re-parse historical batches upon pattern updates.
- **Phased Implementation**:
  Milestone 1 (MVP) implements the complete underlying schema foundation, settlement tags, and transaction-card verification. Milestone 2 delivers the dedicated customer credit ledger book, customer balance statements, and collection reminder notifications.

## Consequences
- Authentic avoids the fatal double-counting bug common in naive SME ledger apps when credit sales are settled via bank transfer.
- Cashier terminals operate with optimal speed and security, free from sensitive owner balance leaks.
- All subsequent milestone implementations inherit a hardened, audit-ready data model.
