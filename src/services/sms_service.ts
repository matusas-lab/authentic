/**
 * sms_service.ts
 *
 * Functional TypeScript translation of Totals' `app/lib/services/sms_service.dart`
 * aligned to ADR 0004 (Design 3 + canonical SmsMessage seam + MMKV v4 repositories).
 */

import { batch } from "@legendapp/state";
import {
  addSmsListener,
  checkSmsPermissionAsync,
  requestSmsPermissionAsync,
  type SmsBackgroundTaskData,
  type SmsMessage as ExpoSmsListenerMessage,
} from "expo-sms-listener";
import { AppState, Platform, type AppStateStatus } from "react-native";
import {
  type GetInboxSmsOptions,
  OrderBy,
  SmsColumn,
  SmsFilter,
  type SmsMessage,
  Sort,
  getInboxSms,
  scanInboxSmsInBatches,
} from "../../modules/sms-reader";
import { CASH_CONSTANTS, buildAtmReference } from "../constants/cash_constants";
import { logTransactionProviderDiagnostics } from "../utils/transaction_diagnostics";
import type { Account } from "../models/account";
import { flowForTransactionType } from "../models/auto_category_rule";
import type { Bank } from "../models/bank";
import { type FailedParse, createFailedParse } from "../models/failed_parse";
import type { SmsPattern } from "../models/sms_pattern";
import {
  type Transaction,
  automaticOwnerAssignment,
  copyTransactionWith,
  createTransaction,
  hasManualOwnerAssignment,
  normalizeCategoryIds,
  resolvePrimaryCategoryId,
} from "../models/transaction";
import { createTransactionSourceSmsRecord } from "../models/transaction_source_sms";
import {
  bindSmsSubscription,
  ensureCashAccount,
  getAccounts,
  getAccountsForBank,
  updateAccountBalanceFromSms,
} from "../repositories/account_repository";
import { findMatchingAutoCategoryRules } from "../repositories/auto_category_rule_repository";
import {
  getActiveBranch,
  getActiveBusiness,
  initializeDefaultBusinessContext,
} from "../repositories/business_repository";
import { addFailedParse } from "../repositories/failed_parse_repository";
import { getMmkvStorage } from "../repositories/mmkv_persistence";
import {
  getAllTransactions,
  getTransactionByReference,
  upsertTransaction,
} from "../repositories/transaction_repository";
import { saveTransactionSourceSms } from "../repositories/transaction_source_sms_repository";
import {
  accountHolderNameFromGreeting,
  resolveSmsOwnershipWithSource,
} from "../utils/account_identity";
import {
  findBestBankForSenderAddress,
  normalizeBankSenderToken,
  senderAddressMatchesBank,
} from "../utils/bank_sender_matcher";
import {
  type ParsedTransactionDetails,
  extractTransactionDetails,
} from "../utils/pattern_parser";
import {
  isTelebirrAirtimeReceipt,
  isTelebirrAtmAuthorization,
} from "../utils/sms_message_classifier";
import {
  createSmsTransactionSourceFromParts,
  hasSmsSourceIdentity,
  scopeSmsReference,
} from "../utils/sms_transaction_source";
import { hasExactAmountAndBalanceDuplicate } from "../utils/transaction_duplicate_detector";
import { getBanks } from "./bank_config_service";
import {
  dismissTransactionNotification,
  ensureNotificationServiceInitialized,
  requestPermissionsIfNeeded,
  showTransactionNotification,
} from "./notification_service";
import {
  type CategoryLike,
  transactionsToSuppress,
} from "./self_transfer_notification_resolver";
import { cleanSmsText, debugSms, getPatterns } from "./sms_config_services";

// ============================================================================
// External Ports & Result Contracts (ADR 0004)
// ============================================================================

export interface SmsListenerPort {
  requestPermission?: () => Promise<{ granted: boolean }>;
  checkPermission?: () => Promise<{ granted: boolean }>;
  startService?: () => Promise<void>;
  stopService?: () => Promise<void>;
  addListener?: (
    callback: (message: ExpoSmsListenerMessage) => void,
  ) => { remove: () => void };
}

export interface SmsNotifierPort {
  showTransactionNotification?: (params: {
    transaction: Transaction;
    bank: Bank | null;
  }) => Promise<void> | void;
  dismissTransactionNotification?: (
    transaction: Transaction,
  ) => Promise<void> | void;
  onFailedParse?: (failedParse: FailedParse) => Promise<void> | void;
}

export interface SmsConfigPort {
  getBanks?: (options?: { allowRemoteFetch?: boolean }) => Promise<Bank[]>;
  getPatterns?: (allowRemoteFetch?: boolean) => Promise<SmsPattern[]>;
  cleanSmsText?: (text: string) => string;
  debugSms?: (text: string) => void;
}

export interface SmsIngestionPorts {
  inboxReader?: (options: GetInboxSmsOptions) => Promise<SmsMessage[]>;
  smsListener?: SmsListenerPort;
  notifier?: SmsNotifierPort;
  config?: SmsConfigPort;
  registeredAccounts?: readonly Account[];
  categories?: readonly CategoryLike[];
  platformOS?: string;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

export interface AppStateLike {
  currentState: string;
  addEventListener: (
    type: "change",
    listener: (nextState: AppStateStatus) => void,
  ) => { remove: () => void };
}

export const ParseStatus = {
  success: "success",
  noBank: "noBank",
  noPattern: "noPattern",
  duplicate: "duplicate",
  unregisteredBank: "unregisteredBank",
} as const;

export type ParseStatusType = (typeof ParseStatus)[keyof typeof ParseStatus];

export interface ParseResult {
  readonly status: ParseStatusType;
  readonly transaction?: Transaction | null;
  readonly reason?: string | null;
  readonly isResolved: boolean;
}

export function createParseResult(params: {
  status: ParseStatusType;
  transaction?: Transaction | null;
  reason?: string | null;
}): ParseResult {
  return {
    status: params.status,
    transaction: params.transaction ?? null,
    reason: params.reason ?? null,
    isResolved: params.status === ParseStatus.success,
  };
}

export interface TodaySmsSyncResult {
  readonly processed: number;
  readonly added: number;
  readonly duplicates: number;
  readonly noPattern: number;
  readonly skipped: number;
  readonly errors: number;
  readonly permissionDenied: boolean;
  readonly hasBankMessages: boolean;
}

export function createTodaySmsSyncResult(
  params: Partial<TodaySmsSyncResult> = {},
): TodaySmsSyncResult {
  const processed = params.processed ?? 0;
  return {
    processed,
    added: params.added ?? 0,
    duplicates: params.duplicates ?? 0,
    noPattern: params.noPattern ?? 0,
    skipped: params.skipped ?? 0,
    errors: params.errors ?? 0,
    permissionDenied: params.permissionDenied ?? false,
    hasBankMessages: processed > 0,
  };
}

// ============================================================================
// Service State & Constants
// ============================================================================

let _cachedBanks: Bank[] | null = null;
let _cachedBanksLoadedWithRemoteFetch = false;
let _transactionNotificationTurn: Promise<void> = Promise.resolve();
let _catchupInFlight: Promise<TodaySmsSyncResult> | null = null;

const PREF_STORAGE_ID = "sms-service-preferences";
const _atmCashCutoffPrefPrefix = "atm_cash_transfer_cutoff_iso_profile_";
const _lastSmsCatchupPrefPrefix = "sms_last_catchup_epoch_ms_profile_";
const _dashenBankId = 4;
const _canonicalInboxLookupAttempts = 3;
const _canonicalInboxLookupDelayMs = 750;
const _canonicalInboxLookupWindowMs = 2 * 60 * 1000; // 2 minutes
const _canonicalInboxLookupFutureSlackMs = 15 * 1000; // 15 seconds

let _onTransactionSavedCallback: ((transaction: Transaction) => void) | null =
  null;
let _smsListenerSubscription: { remove: () => void } | null = null;
let _appStateSubscription: { remove: () => void } | null = null;

function getPreferencesStorage() {
  return getMmkvStorage(PREF_STORAGE_ID);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeMessageId(
  id: string | number | null | undefined,
): string | null {
  if (id == null) return null;
  const trimmed = String(id).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseNullableBalance(
  raw: string | number | null | undefined,
): number | null {
  if (raw == null) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const cleaned = raw.replace(/,/g, "").trim();
  if (cleaned.length === 0) return null;
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function ensureBusinessContext() {
  const business = getActiveBusiness();
  const branch = getActiveBranch();
  if (business && branch) {
    return { business, branch };
  }
  return initializeDefaultBusinessContext();
}

export function resetSmsServiceStateForTests(): void {
  _cachedBanks = null;
  _cachedBanksLoadedWithRemoteFetch = false;
  _onTransactionSavedCallback = null;
  _catchupInFlight = null;
  if (_smsListenerSubscription) {
    _smsListenerSubscription.remove();
    _smsListenerSubscription = null;
  }
  if (_appStateSubscription) {
    _appStateSubscription.remove();
    _appStateSubscription = null;
  }
}

// ============================================================================
// Headless Background Entrypoint: onBackgroundMessage
// ============================================================================

/**
 * Headless task entry point for `ExpoSmsListenerBackground`.
 * Reads `SmsBackgroundTaskData` (`originatingAddress`, `body`, `timestamp`) and
 * relies on `getInboxSms` canonical/SIM lookup inside `processMessage`.
 */
export async function onBackgroundMessage(
  message: SmsBackgroundTaskData | SmsMessage,
  ports?: SmsIngestionPorts,
): Promise<Transaction | null> {
  try {
    const address = message.originatingAddress;
    const body = message.body;
    if (!body || !address) {
      return null;
    }

    const relevant = await isRelevantMessage(address, {
      allowRemoteBankFetch: false,
      ...(ports?.config ? { config: ports.config } : {}),
    });
    if (!relevant) {
      return null;
    }

    const receivedAt =
      message.timestamp != null && message.timestamp > 0
        ? new Date(message.timestamp)
        : null;
    const messageId = "id" in message ? normalizeMessageId(message.id) : null;
    const subscriptionId =
      "subscriptionId" in message ? (message.subscriptionId ?? null) : null;

    return await processMessage(body, address, {
      notifyUser: true,
      messageDate: receivedAt,
      sourceMessageId: messageId,
      sourceSubscriptionId: subscriptionId,
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      ...(ports ? { ports } : {}),
    });
  } catch {
    return null;
  }
}

// ============================================================================
// Foreground Listener & Ingestion Lifecycle
// ============================================================================

export function registerIncomingSmsListener(options?: {
  onTransactionSaved?: (transaction: Transaction) => void;
  ports?: SmsIngestionPorts;
}): () => void {
  if (options?.onTransactionSaved) {
    _onTransactionSavedCallback = options.onTransactionSaved;
  }

  if (_smsListenerSubscription) {
    _smsListenerSubscription.remove();
    _smsListenerSubscription = null;
  }

  try {
    const addListenerFn = options?.ports?.smsListener?.addListener ?? addSmsListener;
    _smsListenerSubscription = addListenerFn((msg) => {
      void handleForegroundMessage(msg, options);
    });
  } catch {
    // No native listener available in non-Android / unlinked environments
  }

  return () => {
    if (_smsListenerSubscription) {
      _smsListenerSubscription.remove();
      _smsListenerSubscription = null;
    }
  };
}

export function registerAppStateCatchupListener(options?: {
  onSyncCompleted?: (result: TodaySmsSyncResult) => void;
  ports?: SmsIngestionPorts;
  appState?: AppStateLike;
}): () => void {
  if (_appStateSubscription) {
    _appStateSubscription.remove();
    _appStateSubscription = null;
  }

  const appStateApi = options?.appState ?? AppState;
  let lastState = appStateApi.currentState;

  const runCatchup = () => {
    if (_catchupInFlight) return _catchupInFlight;
    const promise = syncMissedBankSmsSinceLastCatchup(
      options?.ports ? { ports: options.ports } : undefined,
    )
      .then((result) => {
        options?.onSyncCompleted?.(result);
        return result;
      })
      .finally(() => {
        if (_catchupInFlight === promise) {
          _catchupInFlight = null;
        }
      });
    _catchupInFlight = promise;
    return promise;
  };

  _appStateSubscription = appStateApi.addEventListener("change", (nextState) => {
    const wasInactive = lastState !== "active";
    lastState = nextState;
    if (wasInactive && nextState === "active") {
      void runCatchup();
    }
  });

  return () => {
    if (_appStateSubscription) {
      _appStateSubscription.remove();
      _appStateSubscription = null;
    }
  };
}

/**
 * Starts foreground/background SMS ingestion (`expo-sms-listener`) and
 * `AppState` foreground-resume catch-up.
 */
export async function startSmsIngestion(options?: {
  onTransactionSaved?: (transaction: Transaction) => void;
  onCatchupCompleted?: (result: TodaySmsSyncResult) => void;
  requestPermission?: boolean;
  subscribeAppState?: boolean;
  appState?: AppStateLike;
  ports?: SmsIngestionPorts;
}): Promise<{ granted: boolean; stop: () => void }> {
  const ports = options?.ports;
  const checkPerm =
    ports?.smsListener?.checkPermission ?? checkSmsPermissionAsync;
  const requestPerm =
    ports?.smsListener?.requestPermission ?? requestSmsPermissionAsync;
  const startService = ports?.smsListener?.startService;
  const stopService = ports?.smsListener?.stopService;

  let isGranted = false;
  try {
    const current = await checkPerm();
    isGranted = Boolean(current?.granted);
    if (!isGranted && options?.requestPermission !== false) {
      const requested = await requestPerm();
      isGranted = Boolean(requested?.granted);
    }
  } catch {
    isGranted = false;
  }

  if (!isGranted) {
    return {
      granted: false,
      stop: () => {},
    };
  }

  try {
    await ensureNotificationServiceInitialized();
    if (options?.requestPermission !== false) {
      await requestPermissionsIfNeeded();
    }
  } catch {
    // Non-fatal if notification initialization/permission fails in headless/test context
  }

  // Intentionally do not start expo-sms-listener's SmsListenerForegroundService by default:
  // on Android 15+ (targetSdk 36) its dataSync + START_STICKY service hits ForegroundServiceDidNotStopInTimeException
  // and keeps/restarts a background ReactContext that crashes expo-dev-launcher on launch.
  // Foreground addSmsListener + ExpoSmsListenerBackground (HeadlessJS) + app-state catch-up cover all states.
  if (startService) {
    try {
      await startService();
    } catch {
      // Non-fatal in headless/test contexts where foreground service is absent
    }
  }

  const stopListener = registerIncomingSmsListener({
    ...(options?.onTransactionSaved
      ? { onTransactionSaved: options.onTransactionSaved }
      : {}),
    ...(ports ? { ports } : {}),
  });

  const stopAppState =
    options?.subscribeAppState === false
      ? () => {}
      : registerAppStateCatchupListener({
          ...(options?.onCatchupCompleted
            ? { onSyncCompleted: options.onCatchupCompleted }
            : {}),
          ...(ports ? { ports } : {}),
          ...(options?.appState ? { appState: options.appState } : {}),
        });

  return {
    granted: true,
    stop: () => {
      stopListener();
      stopAppState();
      if (stopService) {
        void stopService().catch(() => {});
      }
    },
  };
}

export async function handleForegroundMessage(
  message: ExpoSmsListenerMessage | SmsMessage,
  options?: {
    onTransactionSaved?: (transaction: Transaction) => void;
    ports?: SmsIngestionPorts;
  },
): Promise<Transaction | null> {
  if (!message.body || !message.originatingAddress) return null;

  try {
    const relevant = await isRelevantMessage(message.originatingAddress, {
      allowRemoteBankFetch: false,
      ...(options?.ports?.config ? { config: options.ports.config } : {}),
    });
    if (!relevant) return null;

    const receivedAt =
      message.timestamp != null && message.timestamp > 0
        ? new Date(message.timestamp)
        : null;
    const sourceMessageId =
      "id" in message ? normalizeMessageId(message.id) : null;
    const sourceSubscriptionId =
      "subscriptionId" in message ? (message.subscriptionId ?? null) : null;

    const tx = await processMessage(message.body, message.originatingAddress, {
      notifyUser: true,
      messageDate: receivedAt,
      sourceMessageId,
      sourceSubscriptionId,
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      ...(options?.ports ? { ports: options.ports } : {}),
    });

    if (tx != null) {
      const callback =
        options?.onTransactionSaved ?? _onTransactionSavedCallback;
      callback?.(tx);
      logTransactionProviderDiagnostics();
    }
    return tx;
  } catch {
    return null;
  }
}

// ============================================================================
// Historical & Catch-Up Inbox Sync
// ============================================================================

async function resolveSmsPermission(
  options?: {
    ports?: SmsIngestionPorts;
    checkSmsPermission?: () => Promise<boolean>;
  },
): Promise<boolean> {
  if (options?.checkSmsPermission) {
    return options.checkSmsPermission();
  }
  if (options?.ports?.smsListener?.checkPermission) {
    const res = await options.ports.smsListener.checkPermission();
    return Boolean(res?.granted);
  }
  return true;
}

export async function syncTodayBankSms(options?: {
  ports?: SmsIngestionPorts;
  checkSmsPermission?: () => Promise<boolean>;
}): Promise<TodaySmsSyncResult> {
  const isGranted = await resolveSmsPermission(options);
  if (!isGranted) {
    return createTodaySmsSyncResult({ permissionDenied: true });
  }

  registerIncomingSmsListener(
    options?.ports ? { ports: options.ports } : undefined,
  );
  const nowFn = options?.ports?.now ?? (() => new Date());
  await getAtmCashTransferCutoff(nowFn);

  const scanEndedAt = nowFn();
  const result = await syncBankSmsRange({
    start: startOfDay(scanEndedAt),
    includeStart: true,
    end: scanEndedAt,
    includeEnd: true,
    ...(options?.ports ? { ports: options.ports } : {}),
  });

  if (!result.permissionDenied && result.errors === 0) {
    await setLastSmsCatchupAt(scanEndedAt);
  }

  return result;
}

export async function syncMissedBankSmsSinceLastCatchup(options?: {
  ports?: SmsIngestionPorts;
  checkSmsPermission?: () => Promise<boolean>;
}): Promise<TodaySmsSyncResult> {
  const platformOS = options?.ports?.platformOS ?? Platform.OS;
  if (platformOS !== "android") {
    return createTodaySmsSyncResult();
  }

  const isGranted = await resolveSmsPermission(options);
  if (!isGranted) {
    return createTodaySmsSyncResult({ permissionDenied: true });
  }

  const nowFn = options?.ports?.now ?? (() => new Date());
  await getAtmCashTransferCutoff(nowFn);

  const scanEndedAt = nowFn();
  const todayStart = startOfDay(scanEndedAt);
  const lastCatchupAt = await getLastSmsCatchupAt();

  const hasCursor =
    lastCatchupAt != null &&
    lastCatchupAt.getTime() > todayStart.getTime() &&
    lastCatchupAt.getTime() <= scanEndedAt.getTime();

  const result = await syncBankSmsRange({
    start: hasCursor ? lastCatchupAt : todayStart,
    includeStart: !hasCursor,
    end: scanEndedAt,
    includeEnd: true,
    ...(options?.ports ? { ports: options.ports } : {}),
  });

  if (!result.permissionDenied && result.errors === 0) {
    await setLastSmsCatchupAt(scanEndedAt);
  }

  return result;
}

export async function syncBankSmsRange({
  start,
  includeStart,
  end,
  includeEnd,
  ports,
}: {
  start: Date;
  includeStart: boolean;
  end: Date;
  includeEnd: boolean;
  ports?: SmsIngestionPorts;
}): Promise<TodaySmsSyncResult> {
  const lowerBound = start.getTime().toString();
  const upperBound = end.getTime().toString();

  const startFilter = includeStart
    ? SmsFilter.where(SmsColumn.DATE).greaterThanOrEqualTo(lowerBound)
    : SmsFilter.where(SmsColumn.DATE).greaterThan(lowerBound);
  const filter = includeEnd
    ? startFilter.and(SmsColumn.DATE).lessThanOrEqualTo(upperBound)
    : startFilter.and(SmsColumn.DATE).lessThan(upperBound);

  try {
    const messages = await scanInboxSmsInBatches({
      columns: [
        SmsColumn.ID,
        SmsColumn.ADDRESS,
        SmsColumn.BODY,
        SmsColumn.DATE,
        SmsColumn.SUBSCRIPTION_ID,
      ],
      filter,
      sortOrder: [new OrderBy(SmsColumn.DATE, Sort.DESC)],
      batchSize: 50,
      ...(ports?.inboxReader ? { reader: ports.inboxReader } : {}),
    });

    const syncResult = await processInboxMessages(
      messages,
      ports ? { ports } : undefined,
    );
    logTransactionProviderDiagnostics();
    return syncResult;
  } catch {
    return createTodaySmsSyncResult({ errors: 1 });
  }
}

export async function processInboxMessages(
  messages: readonly SmsMessage[],
  options?: {
    ports?: SmsIngestionPorts;
  },
): Promise<TodaySmsSyncResult> {
  let processed = 0;
  let added = 0;
  let duplicates = 0;
  let noPattern = 0;
  let skipped = 0;
  let errors = 0;

  for (const message of messages) {
    const body = message.body;
    const address = message.originatingAddress;
    if (!body || !address) {
      skipped++;
      continue;
    }

    const bank = await getRelevantBank(address, {
      allowRemoteFetch: false,
      ...(options?.ports?.config ? { config: options.ports.config } : {}),
    });
    if (bank == null) {
      skipped++;
      continue;
    }

    processed++;
    const messageDate =
      message.timestamp != null && message.timestamp > 0
        ? new Date(message.timestamp)
        : null;
    const sourceMessageId = normalizeMessageId(message.id);

    try {
      const result = await processMessageInternal(body, address, {
        messageDate,
        sourceMessageId,
        sourceSubscriptionId: message.subscriptionId ?? null,
        notifyUser: false,
        recordFailure: false,
        allowRemoteBankFetch: false,
        allowRemotePatternFetch: false,
        ...(options?.ports ? { ports: options.ports } : {}),
      });

      switch (result.status) {
        case ParseStatus.success:
          added++;
          break;
        case ParseStatus.duplicate:
          duplicates++;
          break;
        case ParseStatus.noPattern:
          noPattern++;
          break;
        case ParseStatus.noBank:
        case ParseStatus.unregisteredBank:
          skipped++;
          break;
      }
    } catch {
      errors++;
    }
  }

  return createTodaySmsSyncResult({
    processed,
    added,
    duplicates,
    noPattern,
    skipped,
    errors,
  });
}

// ============================================================================
// Bank Relevance & Parsing Helpers
// ============================================================================

async function resolveBanks(options?: {
  allowRemoteFetch?: boolean;
  config?: SmsConfigPort;
}): Promise<Bank[]> {
  const allowRemoteFetch = options?.allowRemoteFetch ?? true;
  if (options?.config?.getBanks) {
    return options.config.getBanks({ allowRemoteFetch });
  }
  if (
    _cachedBanks == null ||
    (allowRemoteFetch && !_cachedBanksLoadedWithRemoteFetch)
  ) {
    _cachedBanks = await getBanks({ allowRemoteFetch });
    _cachedBanksLoadedWithRemoteFetch = allowRemoteFetch;
  }
  return _cachedBanks ?? [];
}

export async function isRelevantMessage(
  address: string | null | undefined,
  options?: {
    allowRemoteBankFetch?: boolean;
    config?: SmsConfigPort;
  },
): Promise<boolean> {
  if (address == null) return false;
  const bank = await getRelevantBank(address, {
    allowRemoteFetch: options?.allowRemoteBankFetch ?? true,
    ...(options?.config ? { config: options.config } : {}),
  });
  return bank != null;
}

export async function getRelevantBank(
  address: string | null | undefined,
  options?: {
    allowRemoteFetch?: boolean;
    config?: SmsConfigPort;
  },
): Promise<Bank | null> {
  if (address == null) return null;
  const banks = await resolveBanks(options);
  return findBestBankForSenderAddress(address, banks);
}

export function sanitizeAmount(raw: string | null | undefined): number {
  if (raw == null) return 0.0;

  let cleaned = raw.trim().replace(/[^0-9.]/g, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot !== -1) {
    cleaned =
      cleaned.substring(0, firstDot + 1) +
      cleaned.substring(firstDot + 1).replace(/\./g, "");
  }

  if (cleaned.endsWith(".")) {
    cleaned = `${cleaned}0`;
  }

  if (cleaned.length === 0) return 0.0;

  const parsed = parseFloat(cleaned);
  return Number.isNaN(parsed) ? 0.0 : parsed;
}

export async function recordFailedParse({
  address,
  body,
  reason,
  timestamp,
  bankId,
  ports,
}: {
  address: string;
  body: string;
  reason: string;
  timestamp?: Date | null;
  bankId?: number | null;
  ports?: SmsIngestionPorts;
}): Promise<void> {
  if (
    bankId != null &&
    !(await hasRegisteredAccountForBank(bankId, ports?.registeredAccounts))
  ) {
    return;
  }

  const { business } = ensureBusinessContext();
  const failedRecord = createFailedParse({
    business_id: business.id,
    sender: address,
    body,
    reason,
    received_at: (timestamp ?? new Date()).toISOString(),
  });

  const storedRecord = addFailedParse(failedRecord);
  if (__DEV__) {
    console.log(
      `debug: FailedParse sender=${address} bankId=${bankId ?? "unknown"} reason=${JSON.stringify(reason)} received_at=${storedRecord.received_at} body=${JSON.stringify(body)}`,
    );
  }
  await ports?.notifier?.onFailedParse?.(storedRecord);
}

export function looksLikeTransactionMessage(messageBody: string): boolean {
  const normalized = messageBody.toLowerCase().replace(/\s+/g, " ").trim();
  if (normalized.length === 0) return false;

  const transactionKeywords = [
    "debited",
    "credited",
    "deposit",
    "withdraw",
    "withdrawal",
    "transfer",
    "transferred",
    "payment",
    "paid",
    "purchase",
    "received",
    "sent",
    "spent",
    "cash out",
    "cashout",
    "atm",
    "trx",
    "txn",
    "transaction",
  ] as const;

  const supportingKeywords = [
    "balance",
    "amount",
    "amt",
    "available balance",
    "ref",
    "reference",
    "account",
    "ac",
    "a/c",
    "card",
    "merchant",
    "pos",
    "wallet",
    "etb",
    "birr",
    "br",
  ] as const;

  const hasTransactionKeyword = containsAny(normalized, transactionKeywords);
  const hasSupportingKeyword = containsAny(normalized, supportingKeywords);
  const hasMonetaryAmount =
    /(?:etb|birr|br)\s*\d|\d[\d,]*(?:\.\d{1,2})?\s*(?:etb|birr|br)/i.test(
      messageBody,
    );

  return hasTransactionKeyword && (hasSupportingKeyword || hasMonetaryAmount);
}

export async function hasRegisteredAccountForBank(
  bankId: number,
  registeredAccounts?: readonly Account[],
): Promise<boolean> {
  const accounts = registeredAccounts ?? getAccounts();
  return accounts.some((account) => account.bank_id === bankId);
}

export function containsAny(text: string, values: readonly string[]): boolean {
  for (const value of values) {
    if (text.includes(value)) return true;
  }
  return false;
}

export function normalizeSmsComparisonText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function smsComparisonTokens(value: string): Set<string> {
  const tokens = normalizeSmsComparisonText(value)
    .split(/\s+/)
    .filter((token) => token.length >= 2);
  return new Set(tokens);
}

export function bodiesLookRelated(
  originalBody: string,
  inboxBody: string,
  options?: { allowIdentical?: boolean },
): boolean {
  const original = normalizeSmsComparisonText(originalBody);
  const inbox = normalizeSmsComparisonText(inboxBody);
  if (original.length === 0 || inbox.length === 0) return false;
  if (original === inbox) {
    return options?.allowIdentical
      ? true
      : originalBody.trim() !== inboxBody.trim();
  }
  if (inbox.includes(original) || original.includes(inbox)) return true;

  const originalTokens = smsComparisonTokens(originalBody);
  const inboxTokens = smsComparisonTokens(inboxBody);
  if (originalTokens.size === 0 || inboxTokens.size === 0) return false;

  let overlap = 0;
  for (const token of originalTokens) {
    if (inboxTokens.has(token)) overlap++;
  }

  const smallerSetSize =
    originalTokens.size < inboxTokens.size
      ? originalTokens.size
      : inboxTokens.size;

  return overlap / smallerSetSize >= 0.7;
}

export function canonicalInboxCandidateScore({
  message,
  originalSenderAddress,
  originalBody,
  anchor,
  bank,
  banks,
  allowIdentical = false,
}: {
  message: SmsMessage;
  originalSenderAddress: string;
  originalBody: string;
  anchor: Date;
  bank: Bank;
  banks: readonly Bank[];
  allowIdentical?: boolean;
}): number {
  const body = message.body;
  const address = message.originatingAddress;
  if (!body || !address) return -1;
  if (!bodiesLookRelated(originalBody, body, { allowIdentical })) return -1;

  const normalizedOriginalSender = normalizeBankSenderToken(
    originalSenderAddress,
  );
  const normalizedCandidateSender = normalizeBankSenderToken(address);
  const sameSender = normalizedCandidateSender === normalizedOriginalSender;
  const sameBank =
    sameSender || senderAddressMatchesBank(bank, address, { allBanks: banks });

  if (!sameBank) return -1;

  const messageTime =
    message.timestamp > 0 ? new Date(message.timestamp) : anchor;
  const distanceMs = Math.abs(messageTime.getTime() - anchor.getTime());
  if (distanceMs > _canonicalInboxLookupWindowMs) return -1;

  let score = 0;
  if (sameSender) score += 40;
  if (looksLikeTransactionMessage(body)) score += 20;
  if (body.length > originalBody.length) score += 10;
  score += 20 - Math.round((distanceMs / _canonicalInboxLookupWindowMs) * 20);

  return score;
}

export async function findCanonicalInboxCopy({
  originalBody,
  senderAddress,
  messageDate,
  bank,
  banks,
  allowIdentical = false,
  ports,
}: {
  originalBody: string;
  senderAddress: string;
  messageDate: Date | null;
  bank: Bank;
  banks: readonly Bank[];
  allowIdentical?: boolean;
  ports?: SmsIngestionPorts;
}): Promise<SmsMessage | null> {
  const nowMs = (ports?.now ?? (() => new Date()))().getTime();
  const anchor = messageDate ?? new Date(nowMs);
  const lowerBound = (anchor.getTime() - _canonicalInboxLookupWindowMs).toString();
  const upperBound = (nowMs + _canonicalInboxLookupFutureSlackMs).toString();

  const filter = SmsFilter.where(SmsColumn.DATE)
    .greaterThanOrEqualTo(lowerBound)
    .and(SmsColumn.DATE)
    .lessThanOrEqualTo(upperBound);

  const queryFn = ports?.inboxReader ?? getInboxSms;
  const messages = await queryFn({
    columns: [
      SmsColumn.ID,
      SmsColumn.ADDRESS,
      SmsColumn.BODY,
      SmsColumn.DATE,
      SmsColumn.SUBSCRIPTION_ID,
    ],
    filter,
    sortOrder: [new OrderBy(SmsColumn.DATE, Sort.DESC)],
    limit: 50,
  });

  let best: SmsMessage | null = null;
  let bestScore = -1;

  for (const message of messages) {
    const score = canonicalInboxCandidateScore({
      message,
      originalSenderAddress: senderAddress,
      originalBody,
      anchor,
      bank,
      banks,
      allowIdentical,
    });
    if (score > bestScore) {
      best = message;
      bestScore = score;
    }
  }

  return best;
}

export async function retryCanonicalInboxCopy({
  originalBody,
  senderAddress,
  messageDate,
  bank,
  skipDashenExpenseDuplicates,
  skipAutoCategorization,
  allowRemoteBankFetch,
  allowRemotePatternFetch,
  ports,
}: {
  originalBody: string;
  senderAddress: string;
  messageDate: Date | null;
  bank: Bank;
  skipDashenExpenseDuplicates: boolean;
  skipAutoCategorization: boolean;
  allowRemoteBankFetch: boolean;
  allowRemotePatternFetch: boolean;
  ports?: SmsIngestionPorts;
}): Promise<ParseResult | null> {
  const banks = await resolveBanks({
    allowRemoteFetch: allowRemoteBankFetch,
    ...(ports?.config ? { config: ports.config } : {}),
  });
  const sleepFn = ports?.sleep ?? defaultSleep;

  for (let attempt = 0; attempt < _canonicalInboxLookupAttempts; attempt++) {
    await sleepFn(_canonicalInboxLookupDelayMs);

    const inboxMessage = await findCanonicalInboxCopy({
      originalBody,
      senderAddress,
      messageDate,
      bank,
      banks,
      ...(ports ? { ports } : {}),
    });

    if (!inboxMessage?.body || !inboxMessage?.originatingAddress) {
      continue;
    }

    const inboxDate =
      inboxMessage.timestamp > 0
        ? new Date(inboxMessage.timestamp)
        : messageDate;

    const result = await processMessageInternal(
      inboxMessage.body,
      inboxMessage.originatingAddress,
      {
        messageDate: inboxDate,
        sourceMessageId: normalizeMessageId(inboxMessage.id),
        sourceSubscriptionId: inboxMessage.subscriptionId ?? null,
        notifyUser: false,
        skipDashenExpenseDuplicates,
        skipAutoCategorization,
        allowRemoteBankFetch,
        allowRemotePatternFetch,
        recordFailure: false,
        ...(ports ? { ports } : {}),
      },
    );

    if (
      result.status === ParseStatus.success ||
      result.status === ParseStatus.duplicate
    ) {
      return result;
    }
  }

  return null;
}

export function bankById(
  banks: readonly Bank[],
  bankId: number,
): Bank | null {
  for (const bank of banks) {
    if (bank.id === bankId) return bank;
  }
  return null;
}

export function isAtmWithdrawal(
  details: Pick<ParsedTransactionDetails, "type" | "patternDescription">,
  messageBody: string,
): boolean {
  const type = String(details.type ?? "").toUpperCase();
  if (type !== "DEBIT") return false;

  const description = details.patternDescription?.toLowerCase() ?? null;
  if (description != null && description.includes("atm")) {
    return true;
  }

  const normalizedBody = messageBody.toLowerCase();
  return normalizedBody.includes("atm") && normalizedBody.includes("withdraw");
}

export async function createCashTransactionForAtmWithdrawal(
  withdrawal: Transaction,
  existingTransactions: readonly Transaction[],
  ports?: SmsIngestionPorts,
): Promise<Transaction | null> {
  const bankId = withdrawal.bank_id;
  if (bankId == null || bankId === CASH_CONSTANTS.BANK_ID) return null;

  if (await isWithdrawalBeforeCashCutoff(withdrawal, ports?.now)) {
    return null;
  }

  const cashReference = buildAtmReference(withdrawal.reference ?? "");
  if (!cashReference) return null;
  if (
    existingTransactions.some((t) => t.reference === cashReference) ||
    getTransactionByReference(cashReference, withdrawal.business_id) != null
  ) {
    return null;
  }

  const cashAccount = ensureCashAccount({
    businessId: withdrawal.business_id,
    branchId: withdrawal.branch_id,
  });
  const currentCashBalance = currentCashWalletBalance(existingTransactions, {
    businessId: withdrawal.business_id,
    branchId: withdrawal.branch_id,
  });
  const nowIso = (ports?.now ?? (() => new Date()))().toISOString();

  const cashTransaction = createTransaction({
    business_id: withdrawal.business_id,
    branch_id: withdrawal.branch_id,
    account_id: cashAccount.id,
    bank_id: CASH_CONSTANTS.BANK_ID,
    amount: withdrawal.amount,
    currency_code: withdrawal.currency_code,
    reference: cashReference,
    creditor: "ATM withdrawal",
    type: "CREDIT",
    status: "CLEARED",
    flow_type: "INTERNAL_TRANSFER",
    current_balance: Number(
      (currentCashBalance + withdrawal.amount).toFixed(2),
    ),
    transaction_link: withdrawal.reference,
    account_number: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
    owner_account_number: CASH_CONSTANTS.DEFAULT_ACCOUNT_NUMBER,
    source_type: withdrawal.source_type,
    source_fingerprint: `cash_atm_${withdrawal.source_fingerprint}`,
    captured_at: nowIso,
    sms_received_at: withdrawal.sms_received_at,
    transaction_at: withdrawal.transaction_at,
  });

  upsertTransaction(cashTransaction);
  return cashTransaction;
}

export function currentCashWalletBalance(
  existingTransactions: readonly Transaction[],
  options?: { businessId?: string; branchId?: string | null },
): number {
  const accountBase = getAccountsForBank(CASH_CONSTANTS.BANK_ID, {
    ...options,
    ensureCash: false,
  }).reduce((sum, account) => sum + account.balance, 0.0);

  const txDelta = existingTransactions
    .filter((t) => t.bank_id === CASH_CONSTANTS.BANK_ID)
    .reduce((sum, transaction) => {
      if (transaction.type === "DEBIT") return sum - transaction.amount;
      if (transaction.type === "CREDIT") return sum + transaction.amount;
      return sum;
    }, 0.0);

  return accountBase + txDelta;
}

export async function isWithdrawalBeforeCashCutoff(
  withdrawal: Transaction,
  now?: () => Date,
): Promise<boolean> {
  const effectiveIso = withdrawal.transaction_at ?? withdrawal.sms_received_at;
  if (!effectiveIso) return false;
  const withdrawalTime = new Date(effectiveIso);
  if (Number.isNaN(withdrawalTime.getTime())) return false;

  const cutoff = await getAtmCashTransferCutoff(now);
  return withdrawalTime.getTime() < cutoff.getTime();
}

export async function getAtmCashTransferCutoff(
  now?: () => Date,
): Promise<Date> {
  const activeId = getActiveBusiness()?.id ?? "default";
  const key = `${_atmCashCutoffPrefPrefix}${activeId}`;
  const existingIso = getPreferencesStorage().getString(key);

  if (existingIso) {
    const parsed = new Date(existingIso);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  const cutoff = (now ?? (() => new Date()))();
  getPreferencesStorage().set(key, cutoff.toISOString());
  return cutoff;
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export async function lastSmsCatchupPrefKey(): Promise<string> {
  const activeId = getActiveBusiness()?.id ?? "default";
  return `${_lastSmsCatchupPrefPrefix}${activeId}`;
}

export async function getLastSmsCatchupAt(): Promise<Date | null> {
  const key = await lastSmsCatchupPrefKey();
  const raw = getPreferencesStorage().getString(key);
  if (!raw) return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return new Date(parsed);
}

export async function setLastSmsCatchupAt(time: Date): Promise<void> {
  const key = await lastSmsCatchupPrefKey();
  getPreferencesStorage().set(key, String(time.getTime()));
}

export function isDashenExactDuplicate(
  details: ParsedTransactionDetails,
  existingTransactions: readonly Transaction[],
): boolean {
  if (details.bankId !== _dashenBankId || typeof details.amount !== "number") {
    return false;
  }

  return hasExactAmountAndBalanceDuplicate({
    bankId: details.bankId,
    type: details.type,
    amount: details.amount,
    currentBalance: details.currentBalance,
    accountNumber: details.accountNumber,
    existingTransactions,
  });
}

export function findSmsSourceDuplicate(
  params: {
    sourceType: string;
    sourceMessageId: string | null;
    sourceFingerprint: string | null;
  },
  existingTransactions: readonly Transaction[],
): Transaction | null {
  if (params.sourceType.trim() !== "sms") return null;

  const sourceMessageId = params.sourceMessageId?.trim() ?? null;
  const sourceFingerprint = params.sourceFingerprint?.trim() ?? null;
  const hasMessageId = sourceMessageId != null && sourceMessageId.length > 0;
  const hasFingerprint =
    sourceFingerprint != null && sourceFingerprint.length > 0;

  if (!hasMessageId && !hasFingerprint) return null;

  for (const transaction of existingTransactions) {
    if (transaction.source_type !== "sms") continue;

    if (
      hasFingerprint &&
      transaction.source_fingerprint === sourceFingerprint
    ) {
      return transaction;
    }

    if (!hasMessageId || transaction.source_message_id !== sourceMessageId) {
      continue;
    }

    const existingFingerprint = transaction.source_fingerprint?.trim();
    if (
      !hasFingerprint ||
      !existingFingerprint ||
      existingFingerprint === sourceFingerprint
    ) {
      return transaction;
    }
  }

  return null;
}

export async function captureTransactionSourceSms({
  transactionReference,
  body,
  senderAddress,
  receivedAt,
  messageId,
}: {
  transactionReference: string;
  body: string;
  senderAddress: string;
  receivedAt?: Date | null;
  messageId?: string | number | null;
}): Promise<void> {
  const reference = transactionReference.trim();
  if (reference.length === 0 || body.trim().length === 0) return;

  const record = createTransactionSourceSmsRecord({
    transaction_reference: reference,
    body,
    sender_address: senderAddress,
    received_at: receivedAt ? receivedAt.toISOString() : null,
    message_id: normalizeMessageId(messageId),
  });

  saveTransactionSourceSms(record);
}

export async function showTransactionNotificationUnlessSelfTransfer(
  transaction: Transaction,
  bank: Bank | null,
  ports?: SmsIngestionPorts,
): Promise<void> {
  const previousTurn = _transactionNotificationTurn;
  let resolveCurrentTurn: () => void;
  const currentTurn = new Promise<void>((resolve) => {
    resolveCurrentTurn = resolve;
  });

  _transactionNotificationTurn = currentTurn;

  try {
    await previousTurn;

    try {
      const transactions = getAllTransactions(transaction.business_id);
      const banks = await resolveBanks({
        allowRemoteFetch: false,
        ...(ports?.config ? { config: ports.config } : {}),
      });
      const accounts =
        ports?.registeredAccounts ??
        getAccounts({
          businessId: transaction.business_id,
          branchId: transaction.branch_id,
        });
      const categories = ports?.categories ?? [];
      const suppressedTransactions = transactionsToSuppress({
        transaction,
        transactions,
        banks,
        accounts,
        categories,
      });

      if (suppressedTransactions.length > 0) {
        const dismissedKeys = new Set<string>();
        for (const suppressed of suppressedTransactions) {
          const key = suppressed.reference ?? suppressed.id;
          if (dismissedKeys.has(key)) continue;
          dismissedKeys.add(key);

          if (ports?.notifier?.dismissTransactionNotification) {
            await ports.notifier.dismissTransactionNotification(suppressed);
          } else {
            await dismissTransactionNotification(suppressed);
          }
        }
        return;
      }
    } catch {
      // Proceed to dispatch notification if self-transfer check fails
    }

    if (ports?.notifier?.showTransactionNotification) {
      await ports.notifier.showTransactionNotification({ transaction, bank });
    } else {
      await showTransactionNotification({ transaction, bank });
    }
  } finally {
    resolveCurrentTurn!();
  }
}

function resolveAutoCategorySelection(params: {
  businessId: string;
  type: string | null;
  receiver: string | null;
  creditor: string | null;
}): { primaryCategoryId: string | null; categoryIds: string[] | null } {
  const clean = (value: string | null): string | null => {
    const trimmed = value?.trim();
    if (!trimmed) return null;
    return trimmed.replace(/\s+/g, " ");
  };

  const receiver = clean(params.receiver);
  const creditor = clean(params.creditor);
  const isCredit = (params.type ?? "").trim().toUpperCase() === "CREDIT";
  const counterparty = isCredit
    ? (creditor ?? receiver)
    : (receiver ?? creditor);
  if (!counterparty) {
    return { primaryCategoryId: null, categoryIds: null };
  }

  const flow = flowForTransactionType(params.type);
  const rules = findMatchingAutoCategoryRules({
    business_id: params.businessId,
    counterparty,
    flow,
  });
  if (rules.length === 0) {
    return { primaryCategoryId: null, categoryIds: null };
  }

  const ids = normalizeCategoryIds({
    ids: rules.map((r) => r.category_id),
    primaryCategoryId:
      rules.find((r) => r.is_primary)?.category_id ?? rules[0]!.category_id,
  });
  const primaryCategoryId = resolvePrimaryCategoryId({
    categoryId:
      rules.find((r) => r.is_primary)?.category_id ?? rules[0]!.category_id,
    categoryIds: ids,
  });

  return { primaryCategoryId, categoryIds: ids };
}

// ============================================================================
// Primary Ingestion Entry Points
// ============================================================================

export async function processMessage(
  messageBody: string,
  senderAddress: string,
  options?: {
    messageDate?: Date | null;
    notifyUser?: boolean;
    skipDashenExpenseDuplicates?: boolean;
    skipAutoCategorization?: boolean;
    allowRemoteBankFetch?: boolean;
    allowRemotePatternFetch?: boolean;
    sourceMessageId?: string | number | null;
    sourceSubscriptionId?: number | null;
    ports?: SmsIngestionPorts;
  },
): Promise<Transaction | null> {
  const ports = options?.ports;
  let effectiveBody = messageBody;
  let effectiveSender = senderAddress;
  let effectiveDate = options?.messageDate ?? null;
  let effectiveMessageId = normalizeMessageId(options?.sourceMessageId);
  let effectiveSubscriptionId = options?.sourceSubscriptionId ?? null;

  const allowRemoteBankFetch = options?.allowRemoteBankFetch ?? true;
  const allowRemotePatternFetch = options?.allowRemotePatternFetch ?? false;
  const notifyUser = options?.notifyUser ?? false;
  const skipDashenExpenseDuplicates =
    options?.skipDashenExpenseDuplicates ?? true;
  const skipAutoCategorization = options?.skipAutoCategorization ?? false;

  if (effectiveMessageId == null || effectiveSubscriptionId == null) {
    try {
      const bank = await getRelevantBank(senderAddress, {
        allowRemoteFetch: allowRemoteBankFetch,
        ...(ports?.config ? { config: ports.config } : {}),
      });

      if (bank?.sim_based === true) {
        const banks = await resolveBanks({
          allowRemoteFetch: allowRemoteBankFetch,
          ...(ports?.config ? { config: ports.config } : {}),
        });
        const sleepFn = ports?.sleep ?? defaultSleep;

        for (
          let attempt = 0;
          attempt < _canonicalInboxLookupAttempts;
          attempt++
        ) {
          if (attempt > 0) {
            await sleepFn(_canonicalInboxLookupDelayMs);
          }

          const inboxMessage = await findCanonicalInboxCopy({
            originalBody: messageBody,
            senderAddress,
            messageDate: options?.messageDate ?? null,
            bank,
            banks,
            allowIdentical: true,
            ...(ports ? { ports } : {}),
          });

          if (!inboxMessage?.body || !inboxMessage?.originatingAddress) {
            continue;
          }

          effectiveBody = inboxMessage.body;
          effectiveSender = inboxMessage.originatingAddress;
          effectiveDate =
            inboxMessage.timestamp > 0
              ? new Date(inboxMessage.timestamp)
              : (options?.messageDate ?? null);
          effectiveMessageId = normalizeMessageId(inboxMessage.id);
          effectiveSubscriptionId = inboxMessage.subscriptionId ?? null;
          break;
        }
      }
    } catch {
      // Proceed with incoming broadcast payload when canonical lookup is unavailable
    }
  }

  const result = await processMessageInternal(effectiveBody, effectiveSender, {
    messageDate: effectiveDate,
    sourceMessageId: effectiveMessageId,
    sourceSubscriptionId: effectiveSubscriptionId,
    notifyUser,
    skipDashenExpenseDuplicates,
    skipAutoCategorization,
    allowRemoteBankFetch,
    allowRemotePatternFetch,
    recordFailure: true,
    ...(ports ? { ports } : {}),
  });

  return result.transaction ?? null;
}

export async function retryFailedParse(
  messageBody: string,
  senderAddress: string,
  options?: {
    messageDate?: Date | null;
    skipDashenExpenseDuplicates?: boolean;
    skipAutoCategorization?: boolean;
    sourceMessageId?: string | number | null;
    sourceSubscriptionId?: number | null;
    ports?: SmsIngestionPorts;
  },
): Promise<ParseResult> {
  return processMessageInternal(messageBody, senderAddress, {
    messageDate: options?.messageDate ?? null,
    sourceMessageId: normalizeMessageId(options?.sourceMessageId),
    sourceSubscriptionId: options?.sourceSubscriptionId ?? null,
    notifyUser: false,
    skipDashenExpenseDuplicates: options?.skipDashenExpenseDuplicates ?? true,
    skipAutoCategorization: options?.skipAutoCategorization ?? false,
    allowRemoteBankFetch: false,
    allowRemotePatternFetch: false,
    recordFailure: false,
    ...(options?.ports ? { ports: options.ports } : {}),
  });
}

export async function processMessageInternal(
  messageBody: string,
  senderAddress: string,
  options?: {
    messageDate?: Date | null;
    notifyUser?: boolean;
    skipDashenExpenseDuplicates?: boolean;
    skipAutoCategorization?: boolean;
    allowRemoteBankFetch?: boolean;
    allowRemotePatternFetch?: boolean;
    recordFailure?: boolean;
    sourceMessageId?: string | null;
    sourceSubscriptionId?: number | null;
    ports?: SmsIngestionPorts;
  },
): Promise<ParseResult> {
  const ports = options?.ports;
  const allowRemoteBankFetch = options?.allowRemoteBankFetch ?? true;
  const allowRemotePatternFetch = options?.allowRemotePatternFetch ?? false;
  const notifyUser = options?.notifyUser ?? false;
  const recordFailure = options?.recordFailure ?? true;
  const skipDashenExpenseDuplicates =
    options?.skipDashenExpenseDuplicates ?? true;
  const skipAutoCategorization = options?.skipAutoCategorization ?? false;
  const messageDate = options?.messageDate ?? null;
  const sourceMessageId = normalizeMessageId(options?.sourceMessageId);
  const sourceSubscriptionId = options?.sourceSubscriptionId ?? null;

  // 1. Identify Bank
  const banks = await resolveBanks({
    allowRemoteFetch: allowRemoteBankFetch,
    ...(ports?.config ? { config: ports.config } : {}),
  });
  const bank = findBestBankForSenderAddress(senderAddress, banks);

  if (bank == null) {
    return createParseResult({
      status: ParseStatus.noBank,
      reason: "No matching bank",
    });
  }

  // 2. Non-ledger Telebirr Notifications Filter
  if (bank.id === 6 && isTelebirrAtmAuthorization(messageBody)) {
    return createParseResult({
      status: ParseStatus.duplicate,
      reason: "Ignored Telebirr ATM authorization notice",
    });
  }
  if (bank.id === 6 && isTelebirrAirtimeReceipt(messageBody)) {
    return createParseResult({
      status: ParseStatus.duplicate,
      reason: "Ignored Telebirr airtime receipt acknowledgement",
    });
  }

  // 3. Ensure active business context & check registered accounts
  const { business: activeBusiness, branch: activeBranch } =
    ensureBusinessContext();

  const registeredAccounts =
    ports?.registeredAccounts ??
    getAccounts({
      businessId: activeBusiness.id,
      branchId: activeBranch.id,
    });
  const hasRegisteredAccount = await hasRegisteredAccountForBank(
    bank.id,
    registeredAccounts,
  );
  if (!hasRegisteredAccount) {
    return createParseResult({
      status: ParseStatus.unregisteredBank,
      reason: "No registered account for this bank",
    });
  }

  // 4. Load SMS Patterns
  const patterns = await (ports?.config?.getPatterns ?? getPatterns)(
    allowRemotePatternFetch,
  );
  const relevantPatterns = patterns.filter((p) => p.bankId === bank.id);

  // 5. Pattern Parsing
  (ports?.config?.debugSms ?? debugSms)(messageBody);
  const cleanedMessageBody = (ports?.config?.cleanSmsText ?? cleanSmsText)(
    messageBody,
  );

  const details = await extractTransactionDetails(
    cleanedMessageBody,
    senderAddress,
    messageDate,
    relevantPatterns,
    { banks },
  );

  if (details == null) {
    if (notifyUser && recordFailure) {
      try {
        const canonicalResult = await retryCanonicalInboxCopy({
          originalBody: messageBody,
          senderAddress,
          messageDate,
          bank,
          skipDashenExpenseDuplicates,
          skipAutoCategorization,
          allowRemoteBankFetch,
          allowRemotePatternFetch,
          ...(ports ? { ports } : {}),
        });

        if (canonicalResult != null) {
          if (
            canonicalResult.status === ParseStatus.success &&
            canonicalResult.transaction != null
          ) {
            await showTransactionNotificationUnlessSelfTransfer(
              canonicalResult.transaction,
              bank,
              ports,
            );
          }
          return canonicalResult;
        }
      } catch {
        // Canonical inbox retry failed; fall through to failed parse recording
      }
    }

    if (recordFailure && looksLikeTransactionMessage(messageBody)) {
      await recordFailedParse({
        address: senderAddress,
        body: messageBody,
        reason: "No matching pattern found",
        timestamp: messageDate,
        bankId: bank.id,
        ...(ports ? { ports } : {}),
      });
    }

    return createParseResult({
      status: ParseStatus.noPattern,
      reason: "No matching pattern found",
    });
  }

  const parsedBankId =
    typeof details.bankId === "number" ? details.bankId : bank.id;
  const ownershipBank =
    parsedBankId === bank.id ? bank : bankById(banks, parsedBankId);

  let resolvedOwnership: ReturnType<typeof resolveSmsOwnershipWithSource> = null;
  if (ownershipBank != null && registeredAccounts.length > 0) {
    const bankAccounts = registeredAccounts.filter(
      (account) => account.bank_id === parsedBankId,
    );
    resolvedOwnership = resolveSmsOwnershipWithSource({
      bank: ownershipBank,
      accounts: bankAccounts,
      messageBody,
      parsedAccountNumber: details.accountNumber ?? null,
      sourceSubscriptionId,
    });
    if (resolvedOwnership != null) {
      if (sourceSubscriptionId != null && sourceSubscriptionId >= 0) {
        const greetingName = accountHolderNameFromGreeting(
          messageBody,
          bankAccounts,
        );
        if (greetingName != null) {
          bindSmsSubscription({
            accountId: resolvedOwnership.account.id,
            accountNumber: resolvedOwnership.account.account_number_masked,
            bankId: parsedBankId,
            subscriptionId: sourceSubscriptionId,
            businessId: activeBusiness.id,
            branchId: activeBranch.id,
          });
        }
      }
    }
  }
  const resolvedOwner = resolvedOwnership?.account ?? null;

  const smsSource = createSmsTransactionSourceFromParts({
    bankId: parsedBankId,
    ...(sourceMessageId != null ? { messageId: sourceMessageId } : {}),
    senderAddress,
    body: messageBody,
    ...(messageDate != null ? { dateMillis: messageDate.getTime() } : {}),
  });

  const scopedReference = scopeSmsReference({
    bankId: parsedBankId,
    reference: details.reference ?? null,
    transactionType: details.type,
    hasIdentity: hasSmsSourceIdentity(smsSource),
  });

  const effectiveNow = (ports?.now ?? (() => new Date()))();
  const capturedAtIso = effectiveNow.toISOString();
  const smsReceivedAtIso = messageDate != null ? messageDate.toISOString() : null;
  const transactionAtIso =
    messageDate != null ? messageDate.toISOString() : details.time;
  const transactionTimeInferred =
    messageDate == null && details.rawtime == null;

  const sourceFingerprint =
    smsSource.sourceFingerprint ??
    `sms|fallback|${parsedBankId}|${scopedReference ?? capturedAtIso}`;

  // 6. 3-Stage Deduplication against real MMKV v4 transactions
  const existingTx = getAllTransactions(activeBusiness.id);

  const smsSourceDuplicate = findSmsSourceDuplicate(
    {
      sourceType: "sms",
      sourceMessageId: smsSource.sourceMessageId ?? null,
      sourceFingerprint,
    },
    existingTx,
  );
  if (smsSourceDuplicate != null) {
    batch(() => {
      const shouldUpdateOwner =
        resolvedOwner != null && !hasManualOwnerAssignment(smsSourceDuplicate);
      const shouldEnrichSourceIds =
        (smsSourceDuplicate.source_message_id == null &&
          smsSource.sourceMessageId != null) ||
        (smsSourceDuplicate.source_subscription_id == null &&
          sourceSubscriptionId != null);

      if (shouldUpdateOwner || shouldEnrichSourceIds) {
        upsertTransaction(
          copyTransactionWith(smsSourceDuplicate, {
            ...(shouldUpdateOwner && resolvedOwner
              ? {
                  account_id: resolvedOwner.id,
                  owner_account_number: resolvedOwner.account_number_masked,
                  owner_assignment_source: automaticOwnerAssignment,
                }
              : {}),
            ...(smsSourceDuplicate.source_message_id == null &&
            smsSource.sourceMessageId != null
              ? { source_message_id: smsSource.sourceMessageId }
              : {}),
            ...(smsSourceDuplicate.source_subscription_id == null &&
            sourceSubscriptionId != null
              ? { source_subscription_id: sourceSubscriptionId }
              : {}),
          }),
        );
      }

      if (smsSourceDuplicate.reference) {
        void captureTransactionSourceSms({
          transactionReference: smsSourceDuplicate.reference,
          body: messageBody,
          senderAddress,
          receivedAt: messageDate,
          messageId: sourceMessageId,
        });
      }
    });

    return createParseResult({
      status: ParseStatus.duplicate,
      reason: "Duplicate SMS source",
    });
  }

  if (scopedReference != null) {
    const exactRefDuplicate = existingTx.find(
      (t) => t.reference === scopedReference,
    );
    if (exactRefDuplicate) {
      batch(() => {
        if (
          resolvedOwner != null &&
          !hasManualOwnerAssignment(exactRefDuplicate)
        ) {
          upsertTransaction(
            copyTransactionWith(exactRefDuplicate, {
              account_id: resolvedOwner.id,
              owner_account_number: resolvedOwner.account_number_masked,
              owner_assignment_source: automaticOwnerAssignment,
              ...(sourceSubscriptionId != null
                ? { source_subscription_id: sourceSubscriptionId }
                : {}),
              ...(sourceMessageId != null
                ? { source_message_id: sourceMessageId }
                : {}),
            }),
          );
        }

        void captureTransactionSourceSms({
          transactionReference: scopedReference,
          body: messageBody,
          senderAddress,
          receivedAt: messageDate,
          messageId: sourceMessageId,
        });
      });

      if (isAtmWithdrawal(details, messageBody)) {
        try {
          await createCashTransactionForAtmWithdrawal(
            exactRefDuplicate,
            existingTx,
            ports,
          );
        } catch {
          // Ignore non-fatal ATM cash leg failure on duplicate
        }
      }

      if (recordFailure) {
        await recordFailedParse({
          address: senderAddress,
          body: messageBody,
          reason: `Duplicate transaction ${scopedReference}`,
          timestamp: messageDate,
          bankId: parsedBankId,
          ...(ports ? { ports } : {}),
        });
      }

      return createParseResult({
        status: ParseStatus.duplicate,
        reason: `Duplicate transaction ${scopedReference}`,
      });
    }
  }

  if (
    skipDashenExpenseDuplicates &&
    isDashenExactDuplicate(details, existingTx)
  ) {
    if (recordFailure) {
      await recordFailedParse({
        address: senderAddress,
        body: messageBody,
        reason: "Duplicate Dashen transaction by amount and balance",
        timestamp: messageDate,
        bankId: parsedBankId,
        ...(ports ? { ports } : {}),
      });
    }
    return createParseResult({
      status: ParseStatus.duplicate,
      reason: "Duplicate Dashen transaction by amount and balance",
    });
  }

  // 7. Auto-Categorization & Canonical Transaction Build
  const autoCategories = skipAutoCategorization
    ? { primaryCategoryId: null, categoryIds: null }
    : resolveAutoCategorySelection({
        businessId: activeBusiness.id,
        type: details.type,
        receiver: details.receiver ?? null,
        creditor: details.creditor ?? null,
      });

  const newTx = createTransaction({
    business_id: activeBusiness.id,
    branch_id: activeBranch.id,
    account_id: resolvedOwner?.id ?? null,
    bank_id: parsedBankId,
    amount: details.amount ?? 0,
    currency_code: "ETB",
    reference: scopedReference,
    creditor: details.creditor ?? null,
    receiver: details.receiver ?? null,
    type: details.type,
    status: "CLEARED",
    flow_type: "DIRECT_SALE",
    current_balance: parseNullableBalance(details.currentBalance),
    service_charge: details.serviceCharge ?? null,
    vat: details.vat ?? null,
    disaster_recovery: details.disasterRecovery ?? null,
    total_amount: details.totalAmount ?? null,
    transaction_link: details.transactionLink ?? null,
    account_number: details.accountNumber ?? null,
    owner_account_number: resolvedOwner?.account_number_masked ?? null,
    owner_assignment_source: resolvedOwnership?.assignmentSource ?? null,
    category_id: autoCategories.primaryCategoryId,
    category_ids: autoCategories.categoryIds,
    source_type: "sms",
    source_message_id: smsSource.sourceMessageId ?? null,
    source_fingerprint: sourceFingerprint,
    source_subscription_id: sourceSubscriptionId,
    captured_at: capturedAtIso,
    sms_received_at: smsReceivedAtIso,
    transaction_at: transactionAtIso,
    transaction_time_inferred: transactionTimeInferred,
  });

  if (resolvedOwner != null && details.currentBalance != null) {
    const parsedBal = parseNullableBalance(details.currentBalance);
    if (parsedBal != null) {
      updateAccountBalanceFromSms({
        accountId: resolvedOwner.id,
        balance: parsedBal,
        balanceUpdatedAt: transactionAtIso,
      });
    }
  }

  // 8. Atomic MMKV v4 + Legend-State Batch Commit
  batch(() => {
    upsertTransaction(newTx);

    if (newTx.reference) {
      void captureTransactionSourceSms({
        transactionReference: newTx.reference,
        body: messageBody,
        senderAddress,
        receivedAt: messageDate,
        messageId: sourceMessageId,
      });
    }
  });

  const savedTx =
    (newTx.reference
      ? getTransactionByReference(newTx.reference, activeBusiness.id)
      : null) ?? newTx;

  if (isAtmWithdrawal(details, messageBody)) {
    try {
      await createCashTransactionForAtmWithdrawal(savedTx, existingTx, ports);
    } catch {
      // Non-fatal ATM cash leg creation failure
    }
  }

  if (notifyUser) {
    await showTransactionNotificationUnlessSelfTransfer(
      savedTx,
      ownershipBank,
      ports,
    );
  }

  return createParseResult({
    status: ParseStatus.success,
    transaction: savedTx,
  });
}


