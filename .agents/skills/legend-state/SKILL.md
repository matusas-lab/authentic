---
name: legend-state
description: "Use when working with Legend-State v2 (@legendapp/state v2.x) state management, observables, fine-grained reactivity, persistence (AsyncStorage, MMKV), reactive React Native components (observer, Memo, Show, useSelector), batching, or syncing in this project."
---

# Legend-State v2 Skill & Rules Guide

This skill provides rules, patterns, and reference documentation for **Legend-State v2** (`@legendapp/state` `^2.1.15`) in React Native and Expo.

---

## 1. Core Principles & Golden Rules

1. **Do not use v1 or v3 APIs**:
   - This project uses `@legendapp/state` **v2.x**.
   - Use `observable()`, `computed()`, `observer()`, `persistObservable()`, and `configureObservablePersistence()`.
   - Do NOT use experimental/deprecated signals from v1 or upcoming v3 syntax.

2. **Fine-Grained Reactivity**:
   - Wrap components reading observables in `observer()`:

     ```tsx
     import { observer } from "@legendapp/state/react";

     export const MyComponent = observer(() => {
       const text = state$.settings.name.get();
       return <Text>{text}</Text>;
     });
     ```

   - Use `.get()` to subscribe inside reactive render contexts (`observer`, `useSelector`, `<Memo>`).
   - Use `.peek()` inside event handlers, callbacks, or functions where you only need the current value **without** creating a subscription/triggering re-renders:
     ```tsx
     const handlePress = () => {
       const current = state$.counter.peek();
       state$.counter.set(current + 1);
     };
     ```

3. **Modifying Observables**:
   - `.set(val)`: Overwrites the target observable value.
   - `.assign(partial)`: Merges partial properties into an object observable (shallow merge).
   - `.delete()`: Removes a property from an object or element from an array.
   - Batch multiple updates with `batch(() => { ... })` to prevent intermediate renders.

4. **Persistence Rules (AsyncStorage & MMKV)**:
   - Configure global persistence once before defining persisted observables:

     ```tsx
     import { configureObservablePersistence } from "@legendapp/state/persist";
     import { ObservablePersistAsyncStorage } from "@legendapp/state/persist-plugins/async-storage";
     import AsyncStorage from "@react-native-async-storage/async-storage";

     configureObservablePersistence({
       pluginLocal: ObservablePersistAsyncStorage,
       localOptions: {
         asyncStorage: { AsyncStorage },
       },
     });
     ```

   - For ultra-high performance on native, MMKV (`ObservablePersistMMKV` from `@legendapp/state/persist-plugins/mmkv`) provides synchronous zero-latency reads.
   - Persist state using `persistObservable(myObservable$, { local: 'unique_storage_key' })`.

5. **Rendering Primitives & Lists**:
   - Use `<Memo>` for rendering isolated child values without re-rendering parent components:
     ```tsx
     import { Memo } from "@legendapp/state/react";
     <Memo>{() => state$.heavyNestedValue.get()}</Memo>;
     ```
   - Use `<Show>` for conditional rendering based on observables:
     ```tsx
     import { Show } from "@legendapp/state/react";
     <Show if={state$.isLoggedIn} else={() => <LoginScreen />}>
       {() => <Dashboard />}
     </Show>;
     ```
6. **5. Rendering & TypeScript Typing Patterns**:
   - Use `typeof observable$` to infer observable prop types instead of manually declaring Legend-State observable types:

     ```tsx
     import { todos$ as _todos$ } from "./utils/SupaLegend";

     const Todos = observer(({ todos$ }: { todos$: typeof _todos$ }) => {
       const todos = todos$.get();
       // ...
     });
     ```

   - Use Supabase-generated `Tables<'table_name'>` types to type individual database records instead of manually duplicating database interfaces:

     ```tsx
     import { Tables } from "./utils/database.types";

     const Todo = ({ item }: { item: Tables<"todos"> }) => {
       // ...
     };
     ```

   - Apply these patterns to `observer` components, observable props, list items, and `renderItem` functions where appropriate:

     ```tsx
     type TodosProps = {
       todos$: typeof _todos$;
     };

     const Todos = observer(({ todos$ }: TodosProps) => {
       const todos = todos$.get();

       const renderItem = ({ item }: { item: Tables<"todos"> }) => (
         <Todo item={item} />
       );

       return (
         <FlatList data={Object.values(todos ?? {})} renderItem={renderItem} />
       );
     });
     ```

   - Keep observable types and database row types distinct:
     - `typeof _todos$` represents the actual observable type.
     - `Tables<'todos'>` represents a generated Supabase database row type.
   - Use the corresponding generated table types for transactions, businesses, branches, and other database records.
   - Prefer TypeScript inference and generated types over redundant generics, manually duplicated interfaces, `any`, and unnecessary type assertions.
   - Maintain strict TypeScript compatibility, including `exactOptionalPropertyTypes`.
   - Do not force these patterns when they do not match the actual data structure.

---

## 1b. Authentic Project Patterns: Remote Sync (`pluginRemote`) & Testing

1. **Use `persistSyncedObservable` for Supabase-synced providers** (`src/repositories/supabase_remote_plugin.ts`):
   - Wire synced `{ byId: Record<string, Row> }` providers via `persistSyncedObservable(obs$, { local, table, onConflict })` so `ObservablePersistMMKVv4`, `offlineBehavior: 'retry'`, `allowSetIfError: true`, and the `WeakMap` binding for `retryPendingRemoteSync(obs$)` stay in one place.
   - Keep `transaction_source_sms` strictly local-only (`persistObservable` with no `pluginRemote`).
   - Register newly synced providers in `flushDefaultSyncedProviders()` (`src/services/remote_sync_service.ts`) in foreign-key order (e.g., `accounts` and `categories` before `transactions`).

2. **`@legendapp/state@2.1.15` Remote Persistence Gotchas**:
   - **Never let `pluginRemote.get()` reject**: `observablePersistRemoteFunctionsAdapter` does not catch errors from `get()`. Always catch offline/Supabase errors, set `params.state.error.set(err)`, and return `undefined` so local MMKV data is preserved and `syncState.isLoaded` resolves.
   - **`sync()` runs only once per lifecycle**: Legend-State v2 has no built-in reconnect/foreground listener. In-session retries use `retryPendingRemoteSync(obs$)` (called from `src/services/remote_sync_service.ts` on `expo-network` reconnect, `AppState` `"active"`, and `ExpoSmsListenerBackground` in `index.ts`).
   - **Do not retry via `obs.byId[id].set({ ...current })`**: Legend-State diffs objects and skips `onChange` when field values are identical.
   - **Pending-delete guard in `get()`**: Skip remote rows whose `pending["byId/<id>"]` entry has `v === undefined`, and preserve local rows with pending edits under `byId/<id>`.
   - **Startup replay & `getPendingChanges()`**: `persistObservable` startup replay clears `pending` in MMKV metadata (`<tableName>__m`), not in `syncState.getPendingChanges()`. Assert `<tableName>__m` `pending` in restart tests, and clear `getPendingChanges()` in `beforeEach` when reusing module-level observables.
   - **EAS release builds**: `EXPO_PUBLIC_SUPABASE_*` variables are inlined at build time. Adding them in Expo Dashboard requires a fresh `eas build` before they take effect in a release APK.

3. **Jest Isolation Ordering (`jest.isolateModulesAsync`)**:
   - Always load `src/repositories/mmkv_persistence.ts`, call `mapPersistences.delete(ObservablePersistMMKVv4)`, and call `configureMmkvFactory(() => sharedBacking)` **before** requiring `supabase_remote_plugin.ts` or any provider (they import `business_provider.ts`, which binds MMKV at module import time).
   - Use `// eslint-disable-next-line @typescript-eslint/no-require-imports` for isolated `require()` calls in CommonJS Jest (dynamic `await import()` fails without `--experimental-vm-modules`).

---

## 2. Topic References in this Skill

For in-depth official documentation, refer to the files in [`./references/`](./references/):

- **Guides & Performance:**
  - [`guides__performance.md`](./references/guides__performance.md) — Optimization strategies, preventing render cascades
  - [`guides__persistence.md`](./references/guides__persistence.md) — Storage configuration, transforms, IndexedDB/MMKV/AsyncStorage
  - [`guides__patterns.md`](./references/guides__patterns.md) — State architecture patterns

- **React Integration:**
  - [`react__react-introduction.md`](./references/react__react-introduction.md) — React hooks & components overview
  - [`react__react-api.md`](./references/react__react-api.md) — `observer`, `use$`, `useSelector`, `useObservable`
  - [`react__fine-grained-reactivity.md`](./references/react__fine-grained-reactivity.md) — Micro-updates, `<Memo>`, `<Show>`, `<Computed>`
  - [`react__helpers-and-hooks.md`](./references/react__helpers-and-hooks.md) — Utility hooks
  - [`react__tracing.md`](./references/react__tracing.md) — Debugging re-renders with `useTraceListeners` & `useTraceUpdates`

- **Observables & Core Usage:**
  - [`intro__getting-started.md`](./references/intro__getting-started.md) — Core concepts walkthrough
  - [`usage__observable.md`](./references/usage__observable.md) — Observable methods (`get`, `set`, `assign`, `delete`)
  - [`usage__reactivity.md`](./references/usage__reactivity.md) — Tracking, `observe()`, `when()`
  - [`usage__helper-functions.md`](./references/usage__helper-functions.md) — `batch`, `computed`, `isObservable`
  - [`usage__configuring.md`](./references/usage__configuring.md) — Global settings & plugins

- **Migration & Architecture:**
  - [`other__migrating.md`](./references/other__migrating.md) — V1 to V2 migration nuances
  - [`intro__fast.md`](./references/intro__fast.md) & [`intro__why.md`](./references/intro__why.md) — Architecture internals & benchmarks
