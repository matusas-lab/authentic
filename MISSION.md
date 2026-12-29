# Learning Mission: Totals → Authentic Auto-Categorization Parity

## Why This Matters
Authentic ports the Totals Flutter financial engine into idiomatic functional TypeScript for Ethiopian businesses. Understanding Totals' end-to-end auto-categorization architecture—from SQLite constraints and counterparty normalization to multi-category `replaceRules`, QR rule sharing (`auto_categorization_rules_scan_page.dart`), and notification quick-categorize—ensures we preserve behavioral parity while adapting cleanly for multi-tenant Supabase sync and Owner/Cashier roles.

## Current Focus
1. Compare Totals' `AutoCategorizationService` (`replaceRules`, `getCategorySelectionForTransaction`, `auto_category_prompt_dismissals`, `auto_categorization_rules_scan_page.dart`) with Authentic's MMKV + Supabase implementation.
2. Identify intentional architectural divergences (cloud sync vs. QR sharing, role-gated notifications) vs. remaining parity gaps (multi-category `replaceRules`, prompt dismissals).
