# Primary Resources: Auto-Categorization (Totals & Authentic)

## Totals (Flutter / SQLite — Primary Reference)
- `D:\_Web_Dev\side-projects\rn-demo\totals-playstore-version-latest\app\lib\services\auto_categorization_service.dart` — Core matching, normalization, `replaceRules`, `getCategorySelectionForTransaction`, prompt dismissals, and loan/debt exclusions.
- `D:\_Web_Dev\side-projects\rn-demo\totals-playstore-version-latest\app\lib\models\auto_categorization.dart` — `AutoCategorizationRule`, `AutoCategorizationSelection`, `AutoCategoryPromptDismissal`.
- `D:\_Web_Dev\side-projects\rn-demo\totals-playstore-version-latest\app\lib\database\database_helper.dart` — SQLite `auto_category_rules` (`UNIQUE(normalizedCounterparty, flow, categoryId)`) and `auto_category_prompt_dismissals`.
- `D:\_Web_Dev\side-projects\rn-demo\totals-playstore-version-latest\app\lib\screens\auto_categorization_rules_scan_page.dart` — QR-code scanner (`MobileScanner`) for importing shared rule payloads.
- `D:\_Web_Dev\side-projects\rn-demo\totals-playstore-version-latest\app\lib\services\notification_service.dart` — Category labels and up to 3 quick-categorize notification actions.

## Authentic (Expo / TypeScript / Legend-State v2)
- `src/models/auto_category_rule.ts` — Zod schema, `normalizeCounterparty`, `normalizeAutoCategoryFlow`, `flowForTransactionType`.
- `src/providers/auto_category_rule_provider.ts` — Legend-State v2 observable wired to `ObservablePersistMMKVv4` + `createSupabaseRemotePlugin`.
- `src/repositories/auto_category_rule_repository.ts` — `findMatchingAutoCategoryRules`, `findMatchingAutoCategoryRule`, `upsertAutoCategoryRule`, `deleteAutoCategoryRule`.
- `src/services/sms_service.ts` — `resolveAutoCategorySelection` gated by `autoCategoryRuleProvider$.enabled`.
- `src/services/notification_service.ts` — Role-gated category labels & quick-categorize background actions.
- `src/components/accounts/categorize-transaction-sheet.tsx` — `"Auto-categorize future transactions"` card.
