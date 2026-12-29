/**
 * Local Transaction Notification Service (`expo-notifications`)
 *
 * Functional TypeScript port of Totals' `notification_service.dart` transaction alerts,
 * enforcing cashier privacy (`current_balance` is never included in notifications).
 */

import * as Notifications from "expo-notifications";
import { CASH_CONSTANTS } from "../constants/cash_constants";
import { flowForTransactionType } from "../models/auto_category_rule";
import type { Bank } from "../models/bank";
import type { Category } from "../models/category";
import {
  type Transaction,
  displayReference,
  resolvePrimaryCategoryId,
  selectedCategoryIds,
} from "../models/transaction";
import { categoryProvider$ } from "../providers/category_provider";
import {
  type BusinessMemberRole,
  MAX_QUICK_CATEGORIZE_PER_FLOW,
  isNotificationCategorizationAllowedForRole,
  notificationSettingsProvider$,
} from "../providers/notification_settings_provider";
import { setTransactionCategory } from "../repositories/transaction_repository";
import { recordDiagnostic } from "../utils/device_diagnostics";

export const TRANSACTION_NOTIFICATION_CHANNEL_ID = "transactions";
export const TRANSACTION_VIBRATION_PATTERN = [0, 250, 250, 250] as const;
export const QUICK_CATEGORIZE_ACTION_PREFIX = "quick_cat:";

let _initialized = false;
let _channelConfigured = false;
let _permissionRequestPromise: Promise<boolean> | null = null;

export function resetNotificationServiceForTests(): void {
  _initialized = false;
  _channelConfigured = false;
  _permissionRequestPromise = null;
}

export function getTransactionNotificationIdentifier(
  transaction: Pick<
    Transaction,
    | "id"
    | "reference"
    | "amount"
    | "transaction_at"
    | "sms_received_at"
    | "captured_at"
  >,
): string {
  const ref = transaction.reference?.trim();
  if (ref && ref.length > 0) {
    return `tx:${ref}`;
  }
  const time =
    transaction.transaction_at ??
    transaction.sms_received_at ??
    transaction.captured_at;
  return `tx:${time}|${transaction.amount}`;
}

export function formatAmountWithCommas(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return safe.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function normalizeBankToken(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function notificationCounterpartyValue(
  transaction: Pick<Transaction, "type" | "creditor" | "receiver">,
): string | null {
  const isCredit = transaction.type === "CREDIT";
  const primary = isCredit
    ? transaction.creditor?.trim()
    : transaction.receiver?.trim();
  if (primary && primary.length > 0) return primary;

  const fallback = isCredit
    ? transaction.receiver?.trim()
    : transaction.creditor?.trim();
  if (fallback && fallback.length > 0) return fallback;
  return null;
}

function isMissingOrBankPlaceholder(
  value: string | null,
  bank: Bank | null,
): boolean {
  if (!value) return true;
  const normalized = normalizeBankToken(value);
  if (!normalized) return true;
  if (bank == null) return false;

  const bankTokens = new Set<string>([
    normalizeBankToken(bank.name),
    normalizeBankToken(bank.short_name),
    normalizeBankToken(bank.code),
    normalizeBankToken(CASH_CONSTANTS.BANK_NAME),
  ]);
  return bankTokens.has(normalized);
}

export function buildTransactionNotificationTitle(
  bank: Bank | null,
  transaction: Pick<Transaction, "bank_id" | "type">,
): string {
  const bankLabel =
    transaction.bank_id === CASH_CONSTANTS.BANK_ID
      ? CASH_CONSTANTS.BANK_SHORT_NAME
      : (bank?.short_name || bank?.name || "Authentic");
  const kind =
    transaction.type === "CREDIT"
      ? "Money In"
      : transaction.type === "DEBIT"
        ? "Money Out"
        : "Transaction";
  return `${bankLabel} • ${kind}`;
}

export function buildTransactionNotificationBody(
  transaction: Pick<
    Transaction,
    | "bank_id"
    | "type"
    | "amount"
    | "currency_code"
    | "creditor"
    | "receiver"
    | "reference"
  >,
  bank: Bank | null,
  categoryLabel?: string | null,
): string {
  const sign =
    transaction.type === "CREDIT"
      ? "+"
      : transaction.type === "DEBIT"
        ? "-"
        : "";
  const currency = transaction.currency_code?.trim() || "ETB";
  const formattedAmount = `${sign}${currency} ${formatAmountWithCommas(transaction.amount)}`;

  const rawCounterparty = notificationCounterpartyValue(transaction);
  const counterparty = isMissingOrBankPlaceholder(rawCounterparty, bank)
    ? null
    : rawCounterparty;

  const cleanRef = displayReference(transaction);
  const parts = [formattedAmount];
  if (counterparty) parts.push(counterparty);
  if (categoryLabel?.trim()) parts.push(categoryLabel.trim());
  if (cleanRef) parts.push(`Ref: ${cleanRef}`);
  return parts.join(" • ");
}

export function buildQuickCategorizeActionId(categoryId: string): string {
  return `${QUICK_CATEGORIZE_ACTION_PREFIX}${categoryId}`;
}

export function parseQuickCategorizeActionId(
  actionId: string | null | undefined,
): string | null {
  if (!actionId || !actionId.startsWith(QUICK_CATEGORIZE_ACTION_PREFIX)) {
    return null;
  }
  const categoryId = actionId.slice(QUICK_CATEGORIZE_ACTION_PREFIX.length);
  return categoryId.length > 0 ? categoryId : null;
}

function resolveCategoryLabel(
  transaction: Pick<Transaction, "category_id" | "category_ids">,
): string | null {
  const primaryId = resolvePrimaryCategoryId({
    categoryId: transaction.category_id,
    categoryIds: selectedCategoryIds(transaction),
  });
  if (!primaryId) return null;
  const cat = categoryProvider$.byId.peek()[primaryId];
  return cat?.is_active ? cat.name : null;
}

function resolveQuickCategorizeCategories(
  transaction: Pick<Transaction, "type" | "category_id" | "category_ids">,
): Category[] {
  if (
    transaction.category_id ||
    selectedCategoryIds(transaction).length > 0
  ) {
    return [];
  }
  const isIncome = flowForTransactionType(transaction.type) === "income";
  const configuredIds = isIncome
    ? notificationSettingsProvider$.quickCategorizeIncomeIds.peek()
    : notificationSettingsProvider$.quickCategorizeExpenseIds.peek();

  if (configuredIds.length === 0) return [];
  const categoriesById = categoryProvider$.byId.peek();
  const resolved: Category[] = [];
  for (const id of configuredIds) {
    const cat = categoriesById[id];
    if (cat?.is_active) {
      resolved.push(cat);
    }
    if (resolved.length >= MAX_QUICK_CATEGORIZE_PER_FLOW) break;
  }
  return resolved;
}

export async function ensureNotificationServiceInitialized(): Promise<void> {
  if (_initialized) return;

  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
        priority: Notifications.AndroidNotificationPriority.MAX,
      }),
    });
  } catch (error) {
    recordDiagnostic({
      category: "notifications",
      severity: "warn",
      code: "NOTIFICATION_HANDLER_INIT_FAILED",
      message: "Failed to configure local notification foreground handler.",
      error,
    });
  }

  try {
    await Notifications.setNotificationChannelAsync(
      TRANSACTION_NOTIFICATION_CHANNEL_ID,
      {
        name: "Transactions",
        description: "Notifications when a new transaction is detected",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [...TRANSACTION_VIBRATION_PATTERN],
        enableVibrate: true,
      },
    );
    _channelConfigured = true;
  } catch (error) {
    _channelConfigured = false;
    recordDiagnostic({
      category: "notifications",
      severity: "warn",
      code: "NOTIFICATION_CHANNEL_INIT_FAILED",
      message:
        "Notification channel setup failed; alerts will fall back to default trigger.",
      error,
    });
  }

  _initialized = true;
}

export async function arePermissionsGranted(): Promise<boolean> {
  try {
    const existing = await Notifications.getPermissionsAsync();
    return Boolean(existing.granted);
  } catch (error) {
    recordDiagnostic({
      category: "notifications",
      severity: "warn",
      code: "NOTIFICATION_PERMISSION_CHECK_FAILED",
      message: "Failed to check local notification permissions.",
      error,
    });
    return false;
  }
}

/**
 * Prompts for local notification permissions once if not already granted,
 * mirroring Totals' `NotificationService.requestPermissionsIfNeeded()`.
 */
export async function requestPermissionsIfNeeded(): Promise<boolean> {
  if (_permissionRequestPromise) {
    return _permissionRequestPromise;
  }

  _permissionRequestPromise = (async () => {
    try {
      await ensureNotificationServiceInitialized();
      if (await arePermissionsGranted()) {
        return true;
      }
      const requested = await Notifications.requestPermissionsAsync();
      return Boolean(requested.granted);
    } catch (error) {
      recordDiagnostic({
        category: "notifications",
        severity: "warn",
        code: "NOTIFICATION_PERMISSION_REQUEST_FAILED",
        message: "Failed to request local notification permissions.",
        error,
      });
      return false;
    } finally {
      _permissionRequestPromise = null;
    }
  })();

  return _permissionRequestPromise;
}

export const requestTransactionNotificationPermissions =
  requestPermissionsIfNeeded;

async function scheduleWithAndroidFallback({
  identifier,
  title,
  body,
  categoryIdentifier,
  includeVibration = true,
  data,
}: {
  identifier?: string;
  title: string;
  body: string;
  categoryIdentifier?: string;
  includeVibration?: boolean;
  data: Record<string, unknown>;
}): Promise<string | null> {
  const trigger = _channelConfigured
    ? { channelId: TRANSACTION_NOTIFICATION_CHANNEL_ID }
    : null;

  try {
    return await Notifications.scheduleNotificationAsync({
      ...(identifier ? { identifier } : {}),
      content: {
        title,
        body,
        sound: "default",
        ...(includeVibration
          ? { vibrate: [...TRANSACTION_VIBRATION_PATTERN] }
          : {}),
        priority: Notifications.AndroidNotificationPriority.MAX,
        ...(categoryIdentifier ? { categoryIdentifier } : {}),
        data,
      },
      trigger,
    });
  } catch (error) {
    recordDiagnostic({
      category: "notifications",
      severity: "warn",
      code: "NOTIFICATION_SCHEDULE_DEGRADED",
      message:
        "Rich notification scheduling failed; retrying with plain fallback alert.",
      error,
      context: {
        hadChannel: _channelConfigured,
        hadCategory: Boolean(categoryIdentifier),
      },
    });

    try {
      return await Notifications.scheduleNotificationAsync({
        ...(identifier ? { identifier } : {}),
        content: {
          title,
          body,
          sound: "default",
          data,
        },
        trigger: null,
      });
    } catch (fallbackError) {
      recordDiagnostic({
        category: "notifications",
        severity: "error",
        code: "NOTIFICATION_SCHEDULE_FAILED",
        message: "Both rich and plain notification scheduling failed.",
        error: fallbackError,
      });
      return null;
    }
  }
}

export async function showTransactionNotification({
  transaction,
  bank,
  memberRole = "owner",
}: {
  transaction: Transaction;
  bank: Bank | null;
  memberRole?: BusinessMemberRole | string | null;
}): Promise<string | null> {
  await ensureNotificationServiceInitialized();

  const allowCategorization =
    isNotificationCategorizationAllowedForRole(memberRole);

  const identifier = getTransactionNotificationIdentifier(transaction);
  const title = buildTransactionNotificationTitle(bank, transaction);
  const categoryLabel = allowCategorization
    ? resolveCategoryLabel(transaction)
    : null;
  const body = buildTransactionNotificationBody(
    transaction,
    bank,
    categoryLabel,
  );

  let categoryIdentifier: string | undefined;
  if (allowCategorization) {
    const quickCategories = resolveQuickCategorizeCategories(transaction);
    if (quickCategories.length > 0) {
      const flow = flowForTransactionType(transaction.type);
      const catId = `tx_quick_cat_${flow}`;
      try {
        await Notifications.setNotificationCategoryAsync(
          catId,
          quickCategories.map((cat) => ({
            identifier: buildQuickCategorizeActionId(cat.id),
            buttonTitle: cat.name,
            options: { opensAppToForeground: false },
          })),
        );
        categoryIdentifier = catId;
      } catch (error) {
        recordDiagnostic({
          category: "notifications",
          severity: "warn",
          code: "NOTIFICATION_CATEGORY_FAILED",
          message:
            "Quick-categorize action setup failed; showing notification without actions.",
          error,
          context: { categoryIdentifier: catId },
        });
      }
    }
  }

  return scheduleWithAndroidFallback({
    identifier,
    title,
    body,
    categoryIdentifier,
    data: {
      transactionId: transaction.id,
      reference: transaction.reference ?? "",
      bankId: transaction.bank_id ?? null,
    },
  });
}

export async function handleNotificationActionResponse(
  response: Notifications.NotificationResponse,
): Promise<boolean> {
  const categoryId = parseQuickCategorizeActionId(response.actionIdentifier);
  const data = response.notification.request.content.data as
    | { transactionId?: unknown }
    | undefined;
  const transactionId =
    typeof data?.transactionId === "string" ? data.transactionId : null;
  if (!categoryId || !transactionId) {
    return false;
  }

  const updated = setTransactionCategory({ transactionId, categoryId });
  if (!updated) {
    recordDiagnostic({
      category: "notifications",
      severity: "warn",
      code: "NOTIFICATION_ACTION_TX_NOT_FOUND",
      message:
        "Notification quick-categorize target transaction was not found in store.",
      context: { transactionId, categoryId },
    });
    return false;
  }

  const identifier = response.notification.request.identifier;
  if (identifier) {
    try {
      await Notifications.dismissNotificationAsync(identifier);
    } catch {
      // Ignore dismissal errors when notification is already gone
    }
  }
  return true;
}

export function startNotificationResponseListener(): { remove: () => void } {
  const subscription = Notifications.addNotificationResponseReceivedListener(
    (response) => {
      void handleNotificationActionResponse(response);
    },
  );

  const getLastResponse = (
    Notifications as unknown as {
      getLastNotificationResponseAsync?: () => Promise<Notifications.NotificationResponse | null>;
    }
  ).getLastNotificationResponseAsync;
  if (typeof getLastResponse === "function") {
    void getLastResponse()
      .then((response) => {
        if (response) {
          return handleNotificationActionResponse(response);
        }
        return false;
      })
      .catch((error) => {
        recordDiagnostic({
          category: "notifications",
          severity: "warn",
          code: "NOTIFICATION_LAST_RESPONSE_FAILED",
          message: "Failed to read cold-start notification response.",
          error,
        });
      });
  }

  return subscription;
}

export async function dismissTransactionNotification(
  transaction: Pick<
    Transaction,
    | "id"
    | "reference"
    | "amount"
    | "transaction_at"
    | "sms_received_at"
    | "captured_at"
  >,
): Promise<void> {
  const identifier = getTransactionNotificationIdentifier(transaction);
  try {
    await ensureNotificationServiceInitialized();
    await Notifications.dismissNotificationAsync(identifier);
  } catch {
    // Ignore dismissal errors when notification is already gone
  }
}

export type SummaryNotificationKind = "daily" | "weekly" | "monthly";

export async function sendTestSummaryNotification(
  kind: SummaryNotificationKind,
): Promise<string | null> {
  const copy =
    kind === "daily"
      ? {
          title: "Daily Spending Summary",
          body: "Sample daily summary: review today's income and expenses.",
        }
      : kind === "weekly"
        ? {
            title: "Weekly Spending Summary",
            body: "Sample weekly summary: review last week's cashflow.",
          }
        : {
            title: "Monthly Spending Summary",
            body: "Sample monthly summary: review last month's totals.",
          };

  await ensureNotificationServiceInitialized();
  return scheduleWithAndroidFallback({
    title: copy.title,
    body: copy.body,
    includeVibration: false,
    data: { summaryKind: kind, isTest: true },
  });
}
