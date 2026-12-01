# 0001: Totals File Structure Parity and Providers Convention

## Context
Authentic is being built by translating proven Ethiopian financial transaction monitoring logic from the Totals Flutter application. A common React Native convention uses directories like `src/stores/`, `src/hooks/`, and `src/lib/`, but doing so creates structural divergence between the Flutter reference codebase and the TypeScript translation.

## Decision
We retain Totals' exact directory structure and file naming conventions under `src/`:
- `src/models/` (`transaction.ts`, `account.ts`, `bank.ts`, `sms_pattern.ts`, `business.ts`, `branch.ts`)
- `src/services/` (`sms_service.ts`, `bank_config_service.ts`, `bank_detection_service.ts`, `account_transaction_reparse_service.ts`)
- `src/utils/` (`pattern_parser.ts`, `account_identity.ts`, `transaction_duplicate_detector.ts`, `sms_transaction_source.ts`, `transaction_link_utils.ts`)
- `src/constants/` (`cash_constants.ts`)
- `src/providers/` (`transaction_provider.ts`, `account_provider.ts`, `business_provider.ts`)

In `src/providers/`, state management is implemented using **Legend-State v2 observables** persisted synchronously to **MMKV v4**, rather than Flutter's `ChangeNotifier` or generic React context providers. Expo Router screens remain in `src/app/`.

## Consequences
- Every TypeScript file directly mirrors its corresponding Dart file in Totals, making side-by-side behavioral verification trivial.
- Future maintainers will know that files in `src/providers/` export reactive Legend-State observables (`transactionProvider$`, `accountProvider$`, `businessProvider$`).
