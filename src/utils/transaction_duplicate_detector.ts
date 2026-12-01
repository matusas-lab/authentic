/**
 * transaction_duplicate_detector.ts
 *
 * Pure duplicate detection utilities for SMS-parsed canonical `Transaction` records.
 * Zero side effects — all functions are pure (no storage reads/writes).
 *
 * Mirrors: app/lib/utils/transaction_duplicate_detector.dart
 */

import {
  type Transaction,
  copyTransactionWith,
  displayReference,
  hasManualOwnerAssignment,
  normalizeCategoryIds,
  resolvePrimaryCategoryId,
  selectedCategoryIds,
} from "../models/transaction";
import { canonicalSmsReference } from "./sms_transaction_source";

// ─── Constants ────────────────────────────────────────────────────────────────

export const DASHEN_CANONICAL_MASK_PATTERN = 3;
export const DASHEN_LEGACY_MASK_PATTERN = 4;
export const DASHEN_DEDUPLICATION_WINDOW_MS = 10 * 60 * 60 * 1000; // 10 hours

// ─── Types ────────────────────────────────────────────────────────────────────

export type TransactionDeduplicationPlan = {
  /** The transaction to keep */
  keeper: Transaction;
  /** The keeper with fields merged from duplicates */
  mergedKeeper: Transaction;
  /** Transactions to delete */
  duplicates: Transaction[];
  /** Convenience: reference strings of duplicates */
  duplicateReferences: string[];
};

// ─── Public API ───────────────────────────────────────────────────────────────

export function hasExactAmountAndBalanceDuplicate(params: {
  bankId: number;
  type: string;
  amount: number;
  currentBalance: number | string | null | undefined;
  accountNumber: string | null | undefined;
  existingTransactions: readonly Transaction[];
}): boolean {
  const {
    bankId,
    type,
    amount,
    currentBalance,
    accountNumber,
    existingTransactions,
  } = params;

  const normalizedType = type.trim().toUpperCase();
  const normalizedAccount = _normalizeAccount(accountNumber);
  const normalizedBalance = _parseBalance(currentBalance);
  if (normalizedBalance === null) return false;

  for (const transaction of existingTransactions) {
    if (transaction.bank_id !== bankId) continue;
    if ((transaction.type ?? "").trim().toUpperCase() !== normalizedType) {
      continue;
    }
    if (Math.abs(transaction.amount - amount) > 0.0001) continue;

    const existingBalance = _parseBalance(transaction.current_balance);
    if (
      existingBalance === null ||
      Math.abs(existingBalance - normalizedBalance) > 0.0001
    ) {
      continue;
    }

    if (normalizedAccount === null) return true;

    if (_normalizeAccount(transaction.account_number) === normalizedAccount) {
      return true;
    }
  }

  return false;
}

export function buildLegacySmsReferenceDeduplicationPlans(params: {
  transactions: Iterable<Transaction>;
  bankId?: number | null;
}): TransactionDeduplicationPlan[] {
  const { transactions, bankId } = params;
  const groups = new Map<string, Transaction[]>();

  for (const transaction of transactions) {
    if (bankId != null && transaction.bank_id !== bankId) continue;
    const canonicalRef = canonicalSmsReference({
      bankId: transaction.bank_id,
      storedReference: transaction.reference,
    });
    if (!canonicalRef) continue;
    const type = (transaction.type ?? "").trim().toUpperCase();
    if (!type) continue;

    const key = [
      transaction.business_id,
      transaction.bank_id ?? "",
      canonicalRef,
      type,
      transaction.amount.toFixed(4),
    ].join("|");

    const list = groups.get(key);
    if (list) list.push(transaction);
    else groups.set(key, [transaction]);
  }

  const plans: TransactionDeduplicationPlan[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;

    const scoped = group.filter(
      (tx) => (tx.reference ?? "").trim() !== displayReference(tx),
    );
    const legacy = group.filter(
      (tx) => (tx.reference ?? "").trim() === displayReference(tx),
    );
    if (scoped.length === 0 || legacy.length === 0) continue;

    const owners = new Set(
      group
        .map((tx) => tx.owner_account_number?.trim())
        .filter((v): v is string => Boolean(v && v.length > 0))
        .map((v) => v.toUpperCase()),
    );
    const manualOwners = new Set(
      group
        .filter(hasManualOwnerAssignment)
        .map((tx) => tx.owner_account_number?.trim())
        .filter((v): v is string => Boolean(v && v.length > 0))
        .map((v) => v.toUpperCase()),
    );
    if (manualOwners.size > 1 || (manualOwners.size === 0 && owners.size > 1)) {
      continue;
    }

    const keeper = _selectLegacySmsKeeper(group);
    const duplicates = group.filter((tx) => tx.id !== keeper.id);
    if (duplicates.length === 0) continue;

    plans.push({
      keeper,
      mergedKeeper: _mergeTransactions(keeper, group),
      duplicates,
      duplicateReferences: duplicates.map((t) => t.reference ?? ""),
    });
  }

  return plans;
}

export function buildDashenDeduplicationSuffixes(params: {
  accountNumbers: Iterable<string>;
  transactionAccountNumbers?: Iterable<string | null | undefined>;
}): Set<string> {
  const { accountNumbers, transactionAccountNumbers = [] } = params;

  const normalizedAccounts = [...accountNumbers]
    .map(_normalizeAccount)
    .filter((a): a is string => a !== null);

  const suffixes = new Set<string>();

  if (normalizedAccounts.length > 0) {
    const canonicalCounts = new Map<string, number>();
    for (const account of normalizedAccounts) {
      const canonicalSuffix = _accountSuffix(
        account,
        DASHEN_CANONICAL_MASK_PATTERN,
      );
      if (canonicalSuffix === null) continue;
      canonicalCounts.set(
        canonicalSuffix,
        (canonicalCounts.get(canonicalSuffix) ?? 0) + 1,
      );
    }

    const allowCanonicalFallback = normalizedAccounts.length === 1;

    for (const account of normalizedAccounts) {
      const legacySuffix = _accountSuffix(account, DASHEN_LEGACY_MASK_PATTERN);
      if (legacySuffix !== null) suffixes.add(legacySuffix);

      const canonicalSuffix = _accountSuffix(
        account,
        DASHEN_CANONICAL_MASK_PATTERN,
      );
      if (canonicalSuffix === null) continue;
      if (
        allowCanonicalFallback ||
        canonicalCounts.get(canonicalSuffix) === 1
      ) {
        suffixes.add(canonicalSuffix);
      }
    }
  }

  if (suffixes.size > 0) return suffixes;

  for (const accountNumber of transactionAccountNumbers) {
    const canonicalSuffix = _accountSuffix(
      accountNumber,
      DASHEN_CANONICAL_MASK_PATTERN,
    );
    if (canonicalSuffix !== null) suffixes.add(canonicalSuffix);

    const legacySuffix = _accountSuffix(
      accountNumber,
      DASHEN_LEGACY_MASK_PATTERN,
    );
    if (legacySuffix !== null) suffixes.add(legacySuffix);
  }

  return suffixes;
}

export function buildExactAmountAndBalanceDeduplicationPlans(params: {
  bankId: number;
  type: string;
  transactions: Iterable<Transaction>;
  accountSuffix?: string | null;
  matchTransactionsWithoutAccountNumber?: boolean;
}): TransactionDeduplicationPlan[] {
  const {
    bankId,
    type,
    transactions,
    accountSuffix,
    matchTransactionsWithoutAccountNumber = false,
  } = params;

  const normalizedType = type.trim().toUpperCase();
  const normalizedSuffix = _normalizeAccount(accountSuffix);

  const groupedTransactions = new Map<string, Transaction[]>();

  for (const transaction of transactions) {
    if (transaction.bank_id !== bankId) continue;
    if ((transaction.type ?? "").trim().toUpperCase() !== normalizedType) {
      continue;
    }

    const normalizedBalance = _parseBalance(transaction.current_balance);
    if (normalizedBalance === null) continue;

    const normalizedAccount = _normalizeAccount(transaction.account_number);

    if (normalizedSuffix !== null) {
      if (normalizedAccount === null) {
        if (!matchTransactionsWithoutAccountNumber) continue;
      } else if (!normalizedAccount.endsWith(normalizedSuffix)) {
        continue;
      }
    }

    const accountKey = normalizedSuffix ?? normalizedAccount ?? "";
    const groupKey = [
      accountKey,
      transaction.amount.toFixed(4),
      normalizedBalance.toFixed(4),
    ].join("|");

    const group = groupedTransactions.get(groupKey);
    if (group) {
      group.push(transaction);
    } else {
      groupedTransactions.set(groupKey, [transaction]);
    }
  }

  const plans: TransactionDeduplicationPlan[] = [];

  for (const group of groupedTransactions.values()) {
    const duplicateClusters = _clusterDuplicateCandidates(group);

    for (const cluster of duplicateClusters) {
      if (cluster.length < 2) continue;

      const keeper = _selectKeeper(cluster);
      const mergedKeeper = _mergeTransactions(keeper, cluster);
      const duplicates = cluster.filter((t) => t.id !== keeper.id);
      if (duplicates.length === 0) continue;

      plans.push({
        keeper,
        mergedKeeper,
        duplicates,
        duplicateReferences: duplicates.map((t) => t.reference ?? ""),
      });
    }
  }

  return plans;
}

// ─── Private Helpers ──────────────────────────────────────────────────────────

function _transactionTimeIso(tx: Transaction): string | null {
  return tx.transaction_at ?? tx.sms_received_at ?? tx.captured_at;
}

function _clusterDuplicateCandidates(
  transactions: Transaction[],
): Transaction[][] {
  if (transactions.length < 2) return [];

  const sorted = [...transactions].sort(
    (a, b) => _sortTime(a).getTime() - _sortTime(b).getTime(),
  );

  const clusters: Transaction[][] = [];
  let currentCluster: Transaction[] = [];
  let clusterStartTime: Date | null = null;

  for (const transaction of sorted) {
    const transactionTime = _parseTime(_transactionTimeIso(transaction));

    if (currentCluster.length === 0) {
      currentCluster = [transaction];
      clusterStartTime = transactionTime;
      continue;
    }

    const isSameCluster =
      clusterStartTime === null ||
      transactionTime === null ||
      Math.abs(transactionTime.getTime() - clusterStartTime.getTime()) <=
        DASHEN_DEDUPLICATION_WINDOW_MS;

    if (isSameCluster) {
      currentCluster.push(transaction);
      if (clusterStartTime === null) clusterStartTime = transactionTime;
    } else {
      clusters.push(currentCluster);
      currentCluster = [transaction];
      clusterStartTime = transactionTime;
    }
  }

  if (currentCluster.length > 0) clusters.push(currentCluster);

  return clusters;
}

function _selectKeeper(transactions: Transaction[]): Transaction {
  let keeper = transactions[0]!;
  for (const candidate of transactions.slice(1)) {
    if (_compareTransactionRichness(candidate, keeper) > 0) {
      keeper = candidate;
    }
  }
  return keeper;
}

function _selectLegacySmsKeeper(transactions: Transaction[]): Transaction {
  let keeper = transactions[0]!;
  for (const candidate of transactions.slice(1)) {
    if (_legacySmsKeeperScore(candidate) > _legacySmsKeeperScore(keeper)) {
      keeper = candidate;
    }
  }
  return keeper;
}

function _legacySmsKeeperScore(transaction: Transaction): number {
  let score = _detailScore(transaction);
  if (hasManualOwnerAssignment(transaction)) score += 10000;
  if ((transaction.reference ?? "").trim() !== displayReference(transaction)) {
    score += 100;
  }
  if (_hasText(transaction.owner_account_number)) score += 40;
  if (_hasText(transaction.source_message_id)) score += 15;
  if (
    transaction.source_subscription_id != null &&
    transaction.source_subscription_id >= 0
  ) {
    score += 10;
  }
  if (_hasText(transaction.source_fingerprint)) score += 5;
  return score;
}

function _compareTransactionRichness(
  left: Transaction,
  right: Transaction,
): number {
  const scoreDiff = _detailScore(left) - _detailScore(right);
  if (scoreDiff !== 0) return scoreDiff;

  const populatedFieldsDiff =
    _populatedFieldCount(left) - _populatedFieldCount(right);
  if (populatedFieldsDiff !== 0) return populatedFieldsDiff;

  const textLengthDiff = _textDataLength(left) - _textDataLength(right);
  if (textLengthDiff !== 0) return textLengthDiff;

  const leftTime = _parseTime(_transactionTimeIso(left));
  const rightTime = _parseTime(_transactionTimeIso(right));
  if (leftTime !== null && rightTime !== null) {
    return leftTime.getTime() - rightTime.getTime();
  }
  if (leftTime !== null) return 1;
  if (rightTime !== null) return -1;

  return (right.reference ?? "").localeCompare(left.reference ?? "");
}

function _detailScore(transaction: Transaction): number {
  let score = 0;
  if (hasManualOwnerAssignment(transaction)) score += 10000;
  if (_hasText(transaction.receiver)) score += 5;
  if (_hasText(transaction.creditor)) score += 5;
  if (_hasValue(transaction.vat)) score += 4;
  if (_hasValue(transaction.service_charge)) score += 4;
  if (_hasText(transaction.transaction_link)) score += 2;
  if (_hasText(transaction.account_number)) score += 2;
  if (_hasBalanceValue(transaction.current_balance)) score += 2;
  if (_hasText(transaction.status)) score += 1;
  if (_hasText(_transactionTimeIso(transaction))) score += 1;
  if (transaction.category_id != null) score += 2;
  return score;
}

function _populatedFieldCount(transaction: Transaction): number {
  let count = 0;
  if (_hasText(transaction.receiver)) count++;
  if (_hasText(transaction.creditor)) count++;
  if (_hasText(transaction.transaction_link)) count++;
  if (_hasText(transaction.account_number)) count++;
  if (_hasBalanceValue(transaction.current_balance)) count++;
  if (_hasText(transaction.status)) count++;
  if (_hasText(_transactionTimeIso(transaction))) count++;
  if (_hasValue(transaction.vat)) count++;
  if (_hasValue(transaction.service_charge)) count++;
  if (transaction.category_id != null) count++;
  return count;
}

function _textDataLength(transaction: Transaction): number {
  return [
    transaction.receiver,
    transaction.creditor,
    transaction.transaction_link,
    transaction.account_number,
    transaction.current_balance != null
      ? String(transaction.current_balance)
      : null,
    transaction.status,
    _transactionTimeIso(transaction),
  ].reduce<number>((sum, value) => sum + (value?.trim().length ?? 0), 0);
}

function _mergeTransactions(
  keeper: Transaction,
  transactions: Transaction[],
): Transaction {
  let merged = keeper;

  for (const transaction of transactions) {
    if (transaction.id === keeper.id) continue;

    const keeperIds = selectedCategoryIds(merged);
    const candidateIds = selectedCategoryIds(transaction);
    const mergedCategoryIds = normalizeCategoryIds({
      ids: [...keeperIds, ...candidateIds],
      primaryCategoryId: resolvePrimaryCategoryId({
        categoryId: merged.category_id ?? transaction.category_id,
        categoryIds: [...keeperIds, ...candidateIds],
      }),
    });
    const nextCategoryId = resolvePrimaryCategoryId({
      categoryId: merged.category_id ?? transaction.category_id,
      categoryIds: mergedCategoryIds,
    });

    const manualOwner = hasManualOwnerAssignment(merged)
      ? merged
      : hasManualOwnerAssignment(transaction)
        ? transaction
        : null;

    merged = copyTransactionWith(merged, {
      creditor: _pickBetterText(merged.creditor, transaction.creditor) ?? null,
      receiver: _pickBetterText(merged.receiver, transaction.receiver) ?? null,
      note: _pickBetterText(merged.note, transaction.note) ?? null,
      transaction_at:
        _pickBetterText(merged.transaction_at, transaction.transaction_at) ??
        null,
      status: _pickBetterText(merged.status, transaction.status) ?? null,
      current_balance:
        merged.current_balance ?? transaction.current_balance ?? null,
      transaction_link:
        _pickBetterText(
          merged.transaction_link,
          transaction.transaction_link,
        ) ?? null,
      account_number:
        _pickBetterText(merged.account_number, transaction.account_number) ??
        null,
      owner_account_number:
        manualOwner?.owner_account_number ??
        _pickBetterText(
          merged.owner_account_number,
          transaction.owner_account_number,
        ) ??
        null,
      owner_assignment_source:
        manualOwner?.owner_assignment_source ??
        _pickExistingText(
          merged.owner_assignment_source,
          transaction.owner_assignment_source,
        ) ??
        null,
      category_id: nextCategoryId,
      category_ids: mergedCategoryIds,
      branch_id: merged.branch_id ?? transaction.branch_id ?? null,
      service_charge:
        _pickBetterNumber(merged.service_charge, transaction.service_charge) ??
        null,
      vat: _pickBetterNumber(merged.vat, transaction.vat) ?? null,
      source_type:
        _pickExistingText(merged.source_type, transaction.source_type) ?? null,
      source_message_id:
        _pickExistingText(
          merged.source_message_id,
          transaction.source_message_id,
        ) ?? null,
      source_fingerprint:
        _pickExistingText(
          merged.source_fingerprint,
          transaction.source_fingerprint,
        ) ?? merged.source_fingerprint,
      source_subscription_id: _pickBetterSubscription(
        merged.source_subscription_id,
        transaction.source_subscription_id,
      ),
    });
  }

  return merged;
}

// ─── Micro Utilities ──────────────────────────────────────────────────────────

function _parseBalance(
  raw: number | string | null | undefined,
): number | null {
  if (raw == null) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const cleaned = raw.trim().replace(/,/g, "");
  if (!cleaned) return null;
  const parsed = parseFloat(cleaned);
  return Number.isNaN(parsed) ? null : parsed;
}

function _parseTime(raw: string | null | undefined): Date | null {
  if (!_hasText(raw)) return null;
  const parsed = new Date(raw!.trim());
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function _sortTime(transaction: Transaction): Date {
  return _parseTime(_transactionTimeIso(transaction)) ?? new Date(0);
}

function _normalizeAccount(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const cleaned = raw.trim();
  return cleaned || null;
}

function _accountSuffix(
  raw: string | null | undefined,
  maskPattern: number,
): string | null {
  const normalized = _normalizeAccount(raw);
  if (normalized === null) return null;
  if (maskPattern > 0 && normalized.length > maskPattern) {
    return normalized.substring(normalized.length - maskPattern);
  }
  return normalized;
}

function _pickBetterText(
  current: string | null | undefined,
  candidate: string | null | undefined,
): string | null | undefined {
  if (!_hasText(current)) return candidate;
  if (!_hasText(candidate)) return current;
  return candidate!.trim().length > current!.trim().length
    ? candidate
    : current;
}

function _pickExistingText(
  current: string | null | undefined,
  candidate: string | null | undefined,
): string | null | undefined {
  return _hasText(current) ? current : candidate;
}

function _pickBetterNumber(
  current: number | null | undefined,
  candidate: number | null | undefined,
): number | null | undefined {
  if (!_hasValue(current)) return candidate;
  if (!_hasValue(candidate)) return current;
  return Math.abs(candidate!) - Math.abs(current!) > 0.0001
    ? candidate
    : current;
}

function _pickBetterSubscription(
  current: number | null | undefined,
  candidate: number | null | undefined,
): number | null {
  if (current != null && current >= 0) return current;
  if (candidate != null && candidate >= 0) return candidate;
  return null;
}

function _hasText(value: string | null | undefined): boolean {
  return value != null && value.trim().length > 0;
}

function _hasValue(value: number | null | undefined): boolean {
  return value != null && Math.abs(value) > 0.0001;
}

function _hasBalanceValue(value: number | null | undefined): boolean {
  return value != null && Number.isFinite(value);
}
