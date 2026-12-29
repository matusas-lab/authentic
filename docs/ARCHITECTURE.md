# Authentic Architecture Map

Compact navigation index so agents can locate files without recursive directory scans.

## Canonical Reference & Planning Docs

- **Totals Dart source:** `D:\_Web_Dev\side-projects\rn-demo\totals-playstore-version-latest\app\lib\`
- **Domain glossary:** [GLOSSARY.md](file:///d:/_Web_Dev/side-projects/authentic/GLOSSARY.md)
- **Implementation roadmap:** [IMPLEMENTATION_PLAN.md](file:///d:/_Web_Dev/side-projects/authentic/IMPLEMENTATION_PLAN.md)
- **Coding standards:** [CODING_STANDARDS.md](file:///d:/_Web_Dev/side-projects/authentic/CODING_STANDARDS.md)
- **Execution slice trace:** [docs/research/totals-transaction-slice-execution-path.md](file:///d:/_Web_Dev/side-projects/authentic/docs/research/totals-transaction-slice-execution-path.md)
- **Specs:** [docs/specs/milestone-1-bank-sms-financial-engine.md](file:///d:/_Web_Dev/side-projects/authentic/docs/specs/milestone-1-bank-sms-financial-engine.md), [docs/specs/production-account-reparse-pipeline.md](file:///d:/_Web_Dev/side-projects/authentic/docs/specs/production-account-reparse-pipeline.md)

## ADR Index (`docs/adr/`)

| ADR | Summary |
| --- | --- |
| [0001](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0001-totals-parity-and-providers-convention.md) | 1:1 Totals `src/` directory parity and `src/providers/` Legend-State convention |
| [0002](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0002-supabase-schema-and-totals-exclusions.md) | Supabase schema parity, writable calendar buckets, local-only `transaction_source_sms`, excluded Totals tables |
| [0003](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0003-legend-state-v2-mmkv4-sync-and-bootstrap.md) | Legend-State v2 `pluginRemote`, `ObservablePersistMMKVv4`, pure `src/models/`, `app_bootstrap.ts` |
| [0004](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0004-canonical-sms-seam-and-totals-aligned-ingestion.md) | Canonical `SmsMessage` aligned to `expo-sms-listener`, `CursorWindow <= 200`, Totals-named `sms_service.ts` adapters |
| [0005](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0005-business-finance-enhancements-from-totals-and-competitive-analysis.md) | Business-finance domain enhancements (`flow_type`, cashier masking, *Kireda*, failed parses); partial supersession note |
| [0006](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0006-client-readonly-catalog-sync-and-pattern-updates.md) | Client read-only catalog sync (`banks`, `sms_patterns`) and pattern updates |
| [0007](file:///d:/_Web_Dev/side-projects/authentic/docs/adr/0007-account-scoped-sms-ingestion-and-business-isolation.md) | Account-scoped SMS ingestion, Owner confirmation for Unassigned Transactions, and multi-business MMKV isolation |

## Repository Layout

| Path | Purpose |
| --- | --- |
| [index.ts](file:///d:/_Web_Dev/side-projects/authentic/index.ts) | Expo Router entry + `AppRegistry.registerHeadlessTask("ExpoSmsListenerBackground", ...)` |
| [modules/sms-reader/](file:///d:/_Web_Dev/side-projects/authentic/modules/sms-reader/index.ts) | Custom Expo Android module (`getInboxSms`, `SmsFilter`, `OrderBy`, `SmsReaderModule.kt`) |
| `src/app/` | Expo Router screens and layouts (`_layout.tsx`, `index.tsx`) |
| `src/models/` | Pure `snake_case` schema-derived types, Totals constants, default factories, domain helpers |
| `src/repositories/` | `ObservablePersistMMKVv4`, `createSupabaseRemotePlugin`, Totals repository queries/writes |
| `src/providers/` | Legend-State v2 observables (`*Provider$`), `persistObservable`, `computed()` snapshots |
| `src/services/` | `sms_service.ts`, `bank_config_service.ts`, `sms_config_services.ts`, reparsing |
| `src/utils/` | `pattern_parser.ts`, `transaction_duplicate_detector.ts`, `bank_sender_matcher.ts`, `sms_transaction_source.ts`, `transaction_link_utils.ts`, `sms_message_classifier.ts` |
| `src/bootstrap/` | `app_bootstrap.ts` (`bootstrapApp`, critical/non-fatal init, shared headless storage init) |
| `src/lib/supabase/` | `client.ts` and generated `database.types.ts` |
| `assets/` | `banks.json`, `sms_patterns.json`, icons |
| `scripts/` | Deterministic checks (`check-guards.mjs`) |

## Android Device Verification & Logs

Since Jest does not execute Android Kotlin/HeadlessJS native code (`SmsReaderModule.kt`, `ExpoSmsListenerBackground`), verify native changes on a dev build or emulator and capture logs to a file for inspection:

```bash
# Stream & tee Android SMS listener / SmsReader / JS headless logs
adb logcat -c && adb logcat -v time ReactNativeJS:V ExpoSmsListener:V SmsReader:V *:S | tee .scratch/android-sms.log
```

To compile the native Android project and `modules/sms-reader` Kotlin code cleanly after changing `SmsReaderModule.kt`:

```bash
npx expo prebuild --platform android && (cd android && ./gradlew :expo-modules-core:classes :sms-reader:compileDebugKotlin)
```

## Catalog Sync & Business Hydration Invariants

- **SMS patterns & banks (`catalog_sync_service.ts` / `sms_config_services.ts`):** `bootstrapApp()` runs `syncCatalogs()` on cold launch, `startRemoteSyncListener` (`syncCatalogsOnStart: false` in `_layout.tsx`) syncs on foreground resume / reconnect, and `reparseFailedParses()` syncs before reparsing. Use `BUNDLED_PATTERN_OVERRIDES` only when a bundled `assets/sms_patterns.json` pattern must patch an existing MMKV cache before `syncCatalogs()` runs.
- **Account hydration before SMS catch-up (`business_context_bridge.ts`):** `restoreActiveBusinessContext()` sets `activeBusinessId` before `hydrateBusinessAccounts()` resolves; mount-time SMS catch-up must gate on hydrated business accounts (`businessAccountList$`) so it never clears `smsRecoverySince` while accounts are empty.
