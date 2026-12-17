/**
 * Local Transaction Notification Service (`expo-notifications`)
 *
 * Functional TypeScript port of Totals' `notification_service.dart` transaction alerts,
 * enforcing cashier privacy (`current_balance` is never included in notifications).
 */

import * as Notifications from "expo-notifications";
import { CASH_CONSTANTS } from "../constants/cash_constants";
import type { Bank } from "../models/bank";
import { type Transaction, displayReference } from "../models/transaction";

export const TRANSACTION_NOTIFICATION_CHANNEL_ID = "transactions";
export const TRANSACTION_VIBRATION_PATTERN = [0, 250, 250, 250] as const;

let _initialized = false;
let _permissionRequestInProgress = false;

export function resetNotificationServiceForTests(): void {
  _initialized = false;
  _permissionRequestInProgress = false;
}

export function getTransactionNotificationIdentifier(
  transaction: Pick<
    Transaction,
    "id" | "reference" | "amount" | "transaction_at" | "sms_received_at" | "captured_at"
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
  return safe
    .toFixed(2)
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function normalizeBankToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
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
      : (bank?.short_name ?? "Authentic");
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
    "bank_id" | "type" | "amount" | "currency_code" | "creditor" | "receiver" | "reference"
  >,
  bank: Bank | null,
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
  if (cleanRef) parts.push(`Ref: ${cleanRef}`);
  return parts.join(" • ");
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
  } catch {
    // Ignore handler errors in unsupported environments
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
  } catch {
    // Non-Android / unsupported platforms
  }

  _initialized = true;
}

export async function arePermissionsGranted(): Promise<boolean> {
  try {
    const existing = await Notifications.getPermissionsAsync();
    return Boolean(existing.granted);
  } catch (error) {
    if (__DEV__) {
      console.warn(
        "debug: Failed to check notification permission status:",
        error,
      );
    }
    return false;
  }
}

/**
 * Prompts for local notification permissions once if not already granted,
 * mirroring Totals' `NotificationService.requestPermissionsIfNeeded()`.
 */
export async function requestPermissionsIfNeeded(): Promise<boolean> {
  if (_permissionRequestInProgress) {
    return arePermissionsGranted();
  }

  _permissionRequestInProgress = true;
  try {
    await ensureNotificationServiceInitialized();
    if (await arePermissionsGranted()) {
      return true;
    }
    const requested = await Notifications.requestPermissionsAsync();
    return Boolean(requested.granted);
  } catch (error) {
    if (__DEV__) {
      console.warn("debug: Notification permission request failed:", error);
    }
    return false;
  } finally {
    _permissionRequestInProgress = false;
  }
}

export const requestTransactionNotificationPermissions =
  requestPermissionsIfNeeded;

export async function showTransactionNotification({
  transaction,
  bank,
}: {
  transaction: Transaction;
  bank: Bank | null;
}): Promise<string | null> {
  try {
    await ensureNotificationServiceInitialized();

    const identifier = getTransactionNotificationIdentifier(transaction);
    const title = buildTransactionNotificationTitle(bank, transaction);
    const body = buildTransactionNotificationBody(transaction, bank);

    return await Notifications.scheduleNotificationAsync({
      identifier,
      content: {
        title,
        body,
        sound: "default",
        vibrate: [...TRANSACTION_VIBRATION_PATTERN],
        priority: Notifications.AndroidNotificationPriority.MAX,
        data: {
          transactionId: transaction.id,
          reference: transaction.reference ?? "",
          bankId: transaction.bank_id ?? null,
        },
      },
      trigger: {
        channelId: TRANSACTION_NOTIFICATION_CHANNEL_ID,
      },
    });
  } catch (error) {
    if (__DEV__) {
      console.warn("debug: Failed to show transaction notification:", error);
    }
    return null;
  }
}

export async function dismissTransactionNotification(
  transaction: Pick<
    Transaction,
    "id" | "reference" | "amount" | "transaction_at" | "sms_received_at" | "captured_at"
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

  try {
    await ensureNotificationServiceInitialized();
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: copy.title,
        body: copy.body,
        sound: "default",
        data: { summaryKind: kind, isTest: true },
      },
      trigger: {
        channelId: TRANSACTION_NOTIFICATION_CHANNEL_ID,
      },
    });
  } catch {
    return null;
  }
}
