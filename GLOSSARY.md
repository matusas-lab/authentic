# Authentic Domain Model

Authentic is an offline-first bank SMS financial monitoring application for Ethiopian businesses, translating raw bank and wallet SMS messages into verified business transactions.

## Financial & Parsing Language

**Transaction**:
A normalized financial record representing money movement (credit or debit) into or out of a registered business account.
_Avoid_: Purchase, transfer, entry, record

**Bank SMS**:
A text message delivered by a supported Ethiopian bank or mobile money provider (e.g. CBE, Awash, Dashen, Telebirr) confirming account activity.
_Avoid_: Alert, notification, text

**Bank**:
A financial institution or licensed mobile money issuer recognized by the application with configured SMS patterns and sender IDs.
_Avoid_: Provider, vendor, institution

**SMS Pattern**:
A versioned matching rule and field-extraction definition that parses raw Bank SMS messages for a specific Bank into structured Transaction data.
_Avoid_: Regex template, parser rule, config entry

**Account**:
A business bank account or mobile wallet registered to monitor transactions.
_Avoid_: User account, wallet, profile

**Source Fingerprint**:
A deterministic 64-bit FNV-1a hash identifying the exact bank SMS source payload, ensuring idempotent ingestion across broadcast and inbox scans.
_Avoid_: Checksum, hash, message ID

**Financial Flow Type**:
The business classification of money movement (`DIRECT_SALE`, `DEBT_SETTLEMENT`, `INTERNAL_TRANSFER`, `OWNER_EQUITY`, `SUPPLIER_EXPENSE`, `OPERATING_EXPENSE`) used to calculate true revenue and prevent double-counting when deferred credit sales are settled.
_Avoid_: Transaction type, category flow

**Credit Sale ("Kireda")**:
A sale where goods or services are delivered on credit, creating an open receivable entry (`loan_debt_entries`) that is later decremented by matching incoming bank deposit transactions (`loan_debt_repayments`).
_Avoid_: Loan, credit, debt, udhaar

**Auto-Categorization Rule**:
A deterministic rule mapping a normalized counterparty name and cashflow direction (`income` or `expense`) to a business category (inheriting COGS and tax-deductibility attributes from that category), automating classification of future incoming transactions.
_Avoid_: Category mapping, auto-tag

**Default Account**:
A primary **Account** marker for display or pre-selection when an **Owner** confirms an **Unassigned Transaction**; never silently attributed to incoming **Bank SMS** without an explicit account match or **Owner** confirmation.
_Avoid_: Primary account, default wallet

**Unassigned Transaction**:
A parsed **Bank SMS** that omitted an account number and is held locally pending **Owner** confirmation to assign it to a registered **Account**; excluded from financial totals and remote sync until confirmed.
_Avoid_: Orphan transaction, unlinked entry

**Failed Parse**:
A received bank SMS whose sender or structure is recognized as financial but fails regex parsing or field extraction, preserved in `failed_parses` for diagnostic inspection and reparsing.
_Avoid_: Error log, unparsed SMS

**Verification Notification**:
A high-priority lock-screen and heads-up system notification with haptic vibration displaying essential transaction verification fields (sender, amount, bank, reference, time) allowing rapid cashier checkout verification; in Owner mode, it may also display the matched category or quick-categorize actions for uncategorized transactions.
_Avoid_: Push alert, transaction notification

## Business & Organizational Language

**Business**:
The primary commercial organization owning financial accounts, branches, and ledger data (replacing Totals' Profile entity).
_Avoid_: Company, organization, merchant, profile

**Branch**:
An operational division or physical location under a Business with dedicated cashier terminals and daily sales aggregation.
_Avoid_: Store, shop, venue

**Active Business Context**:
The currently selected Business and Branch governing local transaction isolation, active account filtering, and data sync.
_Avoid_: Active profile, session workspace

**Owner**:
The business administrator authenticated via Google who registers the SMS-receiving device and views lifetime financial summaries.
_Avoid_: Admin, superuser, manager

**Cashier**:
A staff member operating a branch device who receives real-time transaction broadcasts and views daily sales summaries only.
_Avoid_: Employee, clerk, user

