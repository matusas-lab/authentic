# 04: Counterparty Auto-Categorization & Pre-computed Calendar Buckets

**What to build:**
Automated supplier/buyer categorization and low-latency calendar indexing to power instantaneous sales summaries on budget Android devices.

**Blocked by:** 03: Account Identity Resolution, Dual-SIM Support & Default Fallback (`isDefault`)

**Status:** ready-for-agent

- [ ] Port Totals' `auto_category_rules` logic (`normalized_counterparty`, `flow`, `category_id`, `is_primary`) to classify recurring supplier disbursements and customer deposits automatically.
- [ ] Decompose gross transaction values into `net_amount`, `vat` (15%), and `service_charge` fields.
- [ ] Compute and persist integer calendar buckets on each transaction: `year`, `month`, `day`, `week` (1–5).
- [ ] Provide compound indexing and aggregation helpers in `transaction_provider.ts` for instant daily, weekly, and monthly sales calculations without runtime ISO date parsing.
- [ ] Automated tests verify counterparty rule matching, tax decomposition, and calendar bucket assignment.
