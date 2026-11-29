# 0003: Legend-State v2 Generic Remote Persistence, MMKV v4 Adapter, Model Constants, and RN Bootstrap

Authentic translates Totals' offline-first financial engine into React Native / Expo using Legend-State v2, MMKV v4, and Supabase without adopting Legend-State v3 (`syncedSupabase`) or Totals' multi-isolate SQLite + `SyncEnqueuer` webhook outbox.

## Considered Options

- **Legend-State v2 `ObservablePersistMMKV` vs. custom `ObservablePersistMMKVv4`**: `@legendapp/state@2.1.15`'s built-in `ObservablePersistMMKV` calls `new MMKV()` and `.delete()`, which is incompatible with `react-native-mmkv@4.x` (`createMMKV()` and `.remove()`). We use a custom `ObservablePersistMMKVv4` local plugin.
- **Legend-State v2 Generic Remote Persistence (`pluginRemote: { get, set }`) vs. Totals `SyncEnqueuer` or v3 `syncedSupabase`**: Excluded Totals' `SyncEnqueuer` (its user-configured external webhook outbox) and rejected upgrading to Legend-State v3; `persistObservable` with `pluginRemote` and `offlineBehavior: 'retry'` provides native offline queueing and Supabase upsert/fetch.
- **Pause `pluginRemote` until Auth vs. run unpaused against dev `business_id`**: We keep `pluginRemote` active without an auth pause so the end-to-end Totals transaction workflow can be verified against Supabase's `dev_*_all` policies before Milestone 4 auth/RLS hardening.
- **Flutter multi-isolate signal bridge vs. shared RN synchronous storage bootstrap**: React Native runs a single foreground JS runtime (`src/app/_layout.tsx`) and Android Headless JS (`index.ts` `ExpoSmsListenerBackground`) backed by synchronous MMKV v4, eliminating Totals' multi-isolate `BackgroundRefreshSignalService`.

## Consequences

- `src/bootstrap/app_bootstrap.ts` is a functional TypeScript port of `app_bootstrap.dart` (`BootstrapPhase`, `BootstrapFailure`, `bootstrapApp({ onPhaseChanged })`, `runCritical`, `runNonFatal`), called by `src/app/_layout.tsx` to gate splash hiding and render a Tamagui `BootstrapFailure` recovery UI on critical failure, with its storage initialization step reused by `index.ts` headless SMS execution.
- `src/repositories/` isolates `ObservablePersistMMKVv4`, `createSupabaseRemotePlugin`, and Totals repository persistence/query logic (`transaction_repository.ts`), keeping `src/models/` strictly pure (`Tables<T>`, Totals constants/defaults, and pure domain helpers) and `src/providers/` focused on Legend-State v2 observables and `computed()` aggregations.
- Each `src/models/<table>.ts` derives its `snake_case` row/insert/update types from `src/lib/supabase/database.types.ts` and colocates `as const` constant maps, union types, and `create<Entity>()` default factories retaining Totals' exact constant keys (e.g., `manualOwnerAssignment`, `automaticOwnerAssignment`, `defaultOwnerAssignment`, `conflictingOwnerAssignment`) where they do not conflict with `GLOSSARY.md` or JS/TS keywords.
- `transaction_source_sms` remains strictly local-only in MMKV v4 with no `pluginRemote`.
