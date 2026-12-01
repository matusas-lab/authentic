# Totals Single-Transaction Execution Trace & Authentic Architecture Mapping

Trace of one concrete CBE credit SMS (`sender: "CBE"`, `ETB 2,500.00` into `1***4623`, balance `2,695.27`, ref `v2-hfHCxzIrFFkAajkLwkVD`, matching `src/data/sample-sms.ts:13-16` and `assets/sms_patterns.json:47-62`) through Totals (`D:\_Web_Dev\side-projects\rn-demo\totals-playstore-version-latest\app\lib\`), mapped 1:1 to Authentic (`d:\_Web_Dev\side-projects\authentic\`).

---

## 1. Entry Points & Call Chain (Screen → Provider → Service → Repository → DatabaseHelper)

1. **App & Provider Bootstrap**
   - `main.dart:93-151` (`main()`, `MyApp.build`): registers `ChangeNotifierProvider(create: (_) => TransactionProvider())` (`main.dart:138`) and mounts `RedesignShell` (`main.dart:227`).
   - `bootstrap/app_bootstrap.dart:260-281` (`AppBootstrapper.initialize`): opens SQLite via `DatabaseHelper.instance.database` (`L273`) and seeds default profile via `ProfileRepository().initializeDefaultProfile()` (`L280`).
2. **Screen Wiring & Trigger**
   - **Live SMS (Foreground)**: `RedesignShellState._initSmsPermissions()` (`redesign_shell.dart:276-286`) → `SmsService.init()` (`sms_service.dart:160-176`) → `_registerIncomingSmsListener()` (`L153-158`) → `_handleForegroundMessage(SmsMessage)` (`L178-200`) → `SmsService.processMessage(...)` (`L1032-1105`). On save, invokes `onTransactionSaved!(tx)` (`L193-195`), wired in `redesign_shell.dart:179-207` to `transactionProvider.loadData()` + `SnackBar`.
   - **Live SMS (Background isolate)**: `onBackgroundMessage(SmsMessage)` (`sms_service.dart:85-128`) → `SmsService.processMessage(...)` (`L110-116`) → `BackgroundRefreshSignalService.notifyDataChanged()` (`L118`; `background_refresh_signal_service.dart:37-40`). `RedesignShellState.initState()` listens on `BackgroundRefreshSignalService.instance.stream` (`redesign_shell.dart:162-171`) and calls `transactionProvider.loadData()`.
   - **Home Load / Refresh**: `_RedesignHomePageState.initState()` (`home_page.dart:243-258`) calls `provider.ensureDataLoaded()` (`L253`). Tapping Today refresh calls `_refreshTodaySms(provider)` (`home_page.dart:110-171`) → `_smsService.syncTodayBankSms()` (`L130`, `sms_service.dart:202-222`) → `_syncBankSmsRange()` (`L257-286`, `Telephony.instance.getInboxSms`) → `_processInboxMessages()` (`L288-356`) → `_processMessageInternal(..., notifyUser: false, recordFailure: false)` (`L318-326`), then `if (result.added > 0) await provider.loadData()` (`home_page.dart:144-146`).
3. **Service → Repository → DatabaseHelper**
   - `SmsService._processMessageInternal()` (`sms_service.dart:1129-1506`) orchestrates bank lookup, parsing, ownership, dedup, balance update, persistence, and side effects:
     - `AccountRepository().getAccounts()` (`L1173`, `account_repository.dart:58-86`)
     - `SmsConfigService().getPatterns()` (`L1187`, `sms_config_service.dart:55-116`)
     - `PatternParser.extractTransactionDetails()` (`L1196-1202`, `pattern_parser.dart:9-217`)
     - `resolveSmsOwnership()` (`L1315-1321`, `account_identity.dart:226-302`)
     - `SmsTransactionSource.fromParts()` (`L1339-1346`, `sms_transaction_source.dart:33-51`)
     - `TransactionRepository().getTransactions()` (`L1355`, `transaction_repository.dart:44-58`)
     - `AccountRepository().saveAccount()` (`L1449-1453`, `account_repository.dart:88-164`)
     - `TransactionRepository().saveTransaction()` (`L1460-1463`, `transaction_repository.dart:121-221`)
     - `TransactionSourceSmsRepository().upsert()` (`L1466-1472`, `transaction_source_sms_repository.dart:54-83`)
   - All repositories acquire `await DatabaseHelper.instance.database` (`database_helper.dart:39-43`), targeting tables created in `_createDB` (`L96-196`) and `_ensureTransactionSourceSmsSchema` (`L2041-2059`).
4. **Provider → UI Rebuild**
   - `TransactionProvider.loadData()` (`transaction_provider.dart:697-712`) → `_loadDataUntilSettled()` (`L722-727`) → `_loadDataInternal()` (`L729-787`) → `notifyListeners()` (`L731`, `L785`).
   - `RedesignHomePage` `Consumer<TransactionProvider>` (`home_page.dart:286-480`) rebuilds `_TotalBalanceCard`, `_InsightCard`, `Today ($todayCount)`, and `TransactionTile` rows.

---

## 2. Boundary Data Transformations (Concrete CBE Credit SMS)

| Boundary | Symbol & Location | Shape / Transformation |
| --- | --- | --- |
| **1. Raw SMS** | `SmsMessage` (`another_telephony`) → `_processMessageInternal` (`sms_service.dart:1129-1141`) | `address: "CBE"`, `body: "Dear Matusala... received ETB 2,500.00... balance is ETB2,695.27... https://mbreciept.cbe.com.et/v2-hfHCxzIrFFkAajkLwkVD"`, `date`, `id`, `subscriptionId`. `SmsConfigService.cleanSmsText` (`sms_config_service.dart:41-53`) trims text. |
| **2. Parsed Map** | `PatternParser.extractTransactionDetails` (`pattern_parser.dart:9-217`) | Returns `Map<String, dynamic>`: `{type: "CREDIT", bankId: 1, amount: 2500.0, currentBalance: "2695.27", accountNumber: "4623" (masked via `bank.maskPattern`), creditor: "Abubeker Demissise Shewanega", reference: "v2-hfHCxzIrFFkAajkLwkVD", transactionLink, time}` (`L30-163`). |
| **3. Enriched Map** | `sms_service.dart:1290-1351` | Overwrites `details['time'] = messageDate.toIso8601String()` (`L1290-1295`); sets `ownerAccountNumber` & `ownerAssignmentSource: "automatic"` (`L1323-1324`); merges `SmsTransactionSource.toJson()` (`sourceType: "sms"`, `sourceMessageId`, FNV-1a `sourceFingerprint`, `L1339-1346`); calls `scopeReference` (unchanged for bank `1`, `L1347-1351`). |
| **4. Domain Model** | `Transaction.fromJson(details)` (`models/transaction.dart:156-195`, `sms_service.dart:1459`) | Immutable `Transaction` instance (`amount`, `reference`, `creditor`, `currentBalance`, `bankId: 1`, `type: "CREDIT"`, `ownerAccountNumber`, `ownerAssignmentSource`, `sourceType`, `sourceMessageId`, `sourceFingerprint`, `categoryId`, `categoryIds`). |
| **5. SQLite Row** | `TransactionRepository.saveTransaction` (`transaction_repository.dart:133-209`) | Applies auto-categorization (`L134-148`), derives `year`, `month`, `day`, `week` (`L155-166`), encodes `categoryIds` JSON, sets `profileId` (`L129`, `L203`), executes `db.insert('transactions', dataToSave, conflictAlgorithm: ConflictAlgorithm.replace)` (`L205-209`). |
| **6. Provider State** | `TransactionProvider._loadDataInternal` (`transaction_provider.dart:729-787`) | Loads `_accounts`, `_categories`, `_allTransactions` → `_rebuildSelfTransferLabels` (`L775`), `_calculateSummaries` (`L777`, `L890-1193` → `AccountSummary`, `BankSummary`, `AllSummary`), `_filterTransactions` (`L778`), `_recomputeRedesignHomeMetrics` (`L779`, `L1339-1528` → `todayTransactions`, `todayCashFlowTotals`, `weekTrendSeries`), `_dataVersion += 1`, `notifyListeners()` (`L780`, `L785`). |
| **7. UI Render** | `RedesignHomePage.build` (`home_page.dart:286-480`) | `Consumer<TransactionProvider>` binds `summary?.totalBalance`, `todayTransactions.take(3)` → `TransactionTile` (`+ ETB 2,500.00` in `AppColors.incomeSuccess`, counterparty, timestamp). |

---

## 3. Side Effects & Failure / Deduplication Paths

- **Duplicate Detection (3 stages before insert, `sms_service.dart:1357-1445`)**:
  1. `_findSmsSourceDuplicate` (`L908-944`, `L1357-1380`): matches `sourceFingerprint` (FNV-1a 64-bit over `sms|v2|<bankId>|<sender>|<normalizedBody>`, `sms_transaction_source.dart:138-163`) or `sourceMessageId`. Updates ownership via `txRepo.updateTransactionOwnership` and captures `transaction_source_sms`, returns `ParseStatus.duplicate`.
  2. Exact `reference` match (`L1383-1426`): updates ownership (`L1389-1395`), captures `transaction_source_sms` (`L1397-1403`), reconciles ATM cash leg if applicable (`L1404-1412`), and if `recordFailure == true`, writes `"Duplicate transaction $newRef"` to `failed_parses` (`L1413-1421`).
  3. Dashen exact amount+balance duplicate (`_isDashenExactDuplicate`, `L887-906`, `L1428-1445`).
- **`account.balance` Update**: If `resolvedOwner != null && details['currentBalance'] != null`, `sanitizeAmount` (`L389-415`) parses `"2695.27"` → `2695.27` and `_saveUpdatedAccountBalance` (`L693-710`, `L1447-1454`) calls `AccountRepository.saveAccount` (`account_repository.dart:88-164`), updating `accounts.balance` while preserving existing `includeInTotals`, `isDormant`, `isDefault`, and `smsSubscriptionId` (`L124-138`), then enqueues `SyncEnqueuer` (`L151-163`).
- **Audit Capture (`transaction_source_sms`)**: `_captureTransactionSourceSms` (`L946-970`, `L1466-1472`) calls `TransactionSourceSmsRepository().upsert(...)` (`transaction_source_sms_repository.dart:54-83`) with `ConflictAlgorithm.replace` (`L79`). Deletion cascades via SQLite trigger `trg_transaction_source_sms_tx_delete` (`database_helper.dart:2051-2058`).
- **`failed_parses` Fallback**: When `details == null` (`sms_service.dart:1214-1285`), foreground/notify flow first retries canonical inbox lookup (`_retryCanonicalInboxCopy`, `L630-684`, `L1216-1240`); if still unresolved and `_looksLikeTransactionMessage` (`L436-489`, `L1241`), either triggers `FailedParseReviewService` + `NotificationService.showFailedParseReviewNotification` (`L1242-1270`) or inserts via `FailedParseRepository().add(...)` (`L417-434`, `L1272-1278`; `failed_parse_repository.dart:21-32`).
- **Notifications, ATM Cash, Budget & Widget**:
  - ATM DEBIT creates linked Cash `CREDIT` tx (`_createCashTransactionForAtmWithdrawal`, `L745-782`, `L1476-1482`).
  - If `notifyUser == true`, `_showTransactionNotificationUnlessSelfTransfer` (`L972-1029`, `L1484-1486`) suppresses self-transfers via `SelfTransferNotificationResolver` or dispatches `NotificationService.instance.showTransactionNotification` (`L1025-1028`).
  - `DEBIT` triggers `BudgetAlertService().checkAndNotifyBudgetAlerts()` (`L1488-1494`); all saves call `WidgetService.refreshWidget()` (`L1496-1500`).

---

## 4. Totals → Authentic 1:1 Architecture Mapping

*Stack in `package.json`: `expo ~57.0.31`, `@legendapp/state ^2.1.15` (v2), `react-native-mmkv ^4.3.2` (v4), `@supabase/supabase-js ^2.118.0`, `tamagui ^3.3.3`, `expo-sms-listener ^1.0.10`, plus `modules/sms-reader`.*

| Layer | Totals (Dart) | Authentic Current (`src/`) | Authentic Target (`AGENTS.md` + `database.types.ts`) |
| --- | --- | --- | --- |
| **SMS Listener & Inbox** | `another_telephony` (`Telephony.instance`) in `sms_service.dart:131,154,273` | `useSmsListener` (`expo-sms-listener`) + `getInboxSms` (`modules/sms-reader`) in `src/app/index.tsx:37-61` & `src/services/sms_service.ts:36-43` | Same: `expo-sms-listener` (`docs/expo-sms-listener.md`) + `getInboxSms` (`modules/sms-reader/src/SmsReader.types.ts:34-120`) |
| **Parsing & Dedup Service** | `SmsService` (`sms_service.dart`), `PatternParser` (`pattern_parser.dart`), `SmsTransactionSource` (`sms_transaction_source.dart`) | `src/services/sms_service.ts` (`processMessage`, `processMessageInternal`, L1779-2344), `src/utils/pattern_parser.ts`, `src/utils/sms_transaction_source.ts`, `src/utils/transaction_duplicate_detector.ts` | Wire `processMessageInternal` commented repo hooks (`sms_service.ts:2162-2338`) to `src/providers/*` & Supabase sync |
| **Domain Models** | `models/transaction.dart`, `models/account.dart`, `models/transaction_source_sms.dart` | `src/models/transaction.ts`, `src/models/transaction_source_sms.ts`, `src/models/sms_pattern.ts` (currently camelCase) | `snake_case` Row types derived from `src/lib/supabase/database.types.ts` (`transactions` L926-1100, `accounts` L17-104, `businesses` L363-410) + local `TransactionSourceSms` (`AGENTS.md`) |
| **State Providers** | `TransactionProvider` (`ChangeNotifier`, `transaction_provider.dart:171`) | Prototype stores: `src/providers/smsStore.ts` (`smsStore$`), `src/providers/store.ts` (`transactions$`, `ObservablePersistAsyncStorage`) | `src/providers/transaction_provider.ts` (`transactionProvider$`), `account_provider.ts` (`accountProvider$`), `business_provider.ts` (`businessProvider$`), `failed_parse_provider.ts` (`failedParseProvider$`) using `@legendapp/state` v2 (`observable`, `.get()`, `.peek()`, `batch`) |
| **Local Persistence** | `DatabaseHelper` (`sqflite` v33, `database_helper.dart`) + `repositories/*.dart` | `AsyncStorage` placeholder in `src/providers/store.ts:15-22` | `MMKV` v4 (`react-native-mmkv`) via `configureObservablePersistence` + `persistObservable` (replacing `ObservablePersistAsyncStorage`, `store.ts:8,12`); local-only `transaction_source_sms` & `failed_parses` |
| **Remote Sync** | `SyncEnqueuer` → `sync_outbox` (`transaction_repository.dart:214-220`) | `src/lib/supabase/client.ts` + `src/lib/supabase/database.types.ts` | Supabase Postgres sync (`transactions`, `accounts`, `businesses`, `categories`, `auto_category_rules`, `sms_patterns`) scoped by `business_id` |
| **UI Screens** | `_redesign/screens/home_page.dart` (`Consumer<TransactionProvider>`), `redesign_shell.dart` | `src/app/index.tsx` (`observer(...)` + `<Memo>` + Tamagui `Card`/`XStack`/`Button`) | `src/app/` Expo Router screens styled with Tamagui dark tokens (`#111315` bg, `#191C20` card, `#1B1E22` sheet, `#2A2E35` border, `#22C55E` credit, `#EF4444` debit; `docs/design-reference/README.md:9-21`) wrapped in `observer()` |
