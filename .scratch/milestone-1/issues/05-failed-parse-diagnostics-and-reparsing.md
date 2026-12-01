# 05: Failed Parse Diagnostics & Reparsing Service (`account_transaction_reparse_service`)

**What to build:**
A diagnostic safety net that preserves unrecognized financial text messages and provides an automated batch reparsing engine to re-evaluate transactions when patterns or accounts are updated.

**Blocked by:** 04: Counterparty Auto-Categorization & Pre-computed Calendar Buckets

**Status:** ready-for-agent

- [ ] When a message from a recognized financial sender fails regex extraction, persist it to `failedParseProvider$` with error reason, sender address, verbatim body, and timestamp.
- [ ] Port Totals' `account_transaction_reparse_service.dart` to `src/services/account_transaction_reparse_service.ts`.
- [ ] Implement `reparseFailedTransactions()`: re-evaluates all records in `failed_parses` against latest regex patterns. Successfully parsed messages move to `transactionProvider$`, update `accountProvider$`, and are removed from `failed_parses`.
- [ ] Implement `reparseTransactionsForAccount()`: re-evaluates previously unmatched transactions when a business registers a new bank account.
- [ ] Automated tests demonstrate full cycle: failed message stored → pattern updated → reparse executed → transaction recovered.
