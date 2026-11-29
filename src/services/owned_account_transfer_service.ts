/**
 * Owned-Account Self-Transfer Matcher
 *
 * Functional TypeScript 1:1 port of Totals' `app/lib/services/owned_account_transfer_service.dart`.
 */

import type { Account } from "../models/account";
import { type Bank, parseBankSenderIds } from "../models/bank";
import type { Transaction } from "../models/transaction";
import {
  accountNumberCandidates,
  registeredAccountNumbersMatch,
  resolveTransactionOwnership,
} from "../utils/account_identity";

export const IDENTITY_MATCH_WINDOW_MS = 10 * 60 * 1000;
export const TIMESTAMP_ONLY_MATCH_WINDOW_MS = 15 * 1000;
export const TRANSFER_AMOUNT_TOLERANCE = 0.01;

export interface OwnedAccountTransferMatch {
  readonly debitTransaction: Transaction;
  readonly creditTransaction: Transaction;
  readonly debitAccount: Account;
  readonly creditAccount: Account;
  readonly timeDeltaMs: number;
}

interface OwnedTransaction {
  readonly transaction: Transaction;
  readonly owner: Account;
  readonly bank: Bank;
  readonly timeMs: number;
}

interface TransferCandidate {
  readonly debit: OwnedTransaction;
  readonly credit: OwnedTransaction;
  readonly timeDeltaMs: number;
  readonly evidenceScore: number;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function transactionText(transaction: Transaction): string {
  return [transaction.creditor, transaction.receiver, transaction.note]
    .filter((item): item is string => typeof item === "string" && item.length > 0)
    .join(" ")
    .trim();
}

function normalizedTransactionText(transaction: Transaction): string {
  return normalizeToken(transactionText(transaction));
}

function tokensForBank(bank: Bank): Set<string> {
  const tokens = new Set<string>([
    normalizeToken(bank.name),
    normalizeToken(bank.short_name),
    normalizeToken(bank.code),
    ...parseBankSenderIds(bank).map(normalizeToken),
  ]);
  for (const token of Array.from(tokens)) {
    if (token.length < 3) {
      tokens.delete(token);
    }
  }
  return tokens;
}

function mentionsBank(
  transaction: Transaction,
  tokens: ReadonlySet<string>,
): boolean {
  const rawText = transactionText(transaction).toLowerCase();
  if (!rawText) return false;
  const normalizedText = normalizeToken(rawText);

  for (const token of tokens) {
    if (!token) continue;
    if (token.length > 3) {
      if (normalizedText.includes(token)) return true;
      continue;
    }

    // Short bank codes such as CBE and BOA must be complete words so
    // "CBEBirr" does not falsely match "CBE".
    if (
      new RegExp(`(^|[^a-z0-9])${escapeRegExp(token)}([^a-z0-9]|$)`).test(
        rawText,
      )
    ) {
      return true;
    }
  }
  return false;
}

function mentionsHolder(transaction: Transaction, holderName: string): boolean {
  const holder = normalizeToken(holderName);
  if (holder.length < 4) return false;
  return normalizedTransactionText(transaction).includes(holder);
}

function parseTransactionTimeMs(transaction: Transaction): number | null {
  const raw =
    transaction.transaction_at ??
    transaction.sms_received_at ??
    transaction.captured_at;
  if (!raw || raw.trim().length === 0) return null;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? null : parsed;
}

function amountCents(amount: number): number {
  return Math.round(Math.abs(amount) * 100);
}

function amountsMatch(left: number, right: number): boolean {
  return Math.abs(Math.abs(left) - Math.abs(right)) <= TRANSFER_AMOUNT_TOLERANCE;
}

function contextsCanMatch(
  left: OwnedTransaction,
  right: OwnedTransaction,
): boolean {
  if (left.transaction.business_id !== right.transaction.business_id) {
    return false;
  }
  const leftBranch = left.transaction.branch_id ?? left.owner.branch_id;
  const rightBranch = right.transaction.branch_id ?? right.owner.branch_id;
  return leftBranch == null || rightBranch == null || leftBranch === rightBranch;
}

function isSameAccount(
  left: OwnedTransaction,
  right: OwnedTransaction,
): boolean {
  if (left.bank.id !== right.bank.id) return false;
  if (left.owner.id === right.owner.id) return true;
  const leftCandidates = accountNumberCandidates(left.owner);
  const rightCandidates = accountNumberCandidates(right.owner);
  return leftCandidates.some((l) =>
    rightCandidates.some((r) => registeredAccountNumbersMatch(left.bank, l, r)),
  );
}

export function findOwnedAccountTransferMatches({
  transactions,
  banks,
  accounts,
}: {
  transactions: readonly Transaction[];
  banks: readonly Bank[];
  accounts: readonly Account[];
}): OwnedAccountTransferMatch[] {
  const banksById = new Map<number, Bank>();
  const bankTokens = new Map<number, Set<string>>();
  for (const bank of banks) {
    banksById.set(bank.id, bank);
    bankTokens.set(bank.id, tokensForBank(bank));
  }

  const ownedTransactions: OwnedTransaction[] = [];
  for (const transaction of transactions) {
    const bankId = transaction.bank_id;
    const timeMs = parseTransactionTimeMs(transaction);
    if (bankId == null || timeMs == null) continue;
    if (transaction.type !== "CREDIT" && transaction.type !== "DEBIT") continue;

    const bank = banksById.get(bankId);
    if (!bank) continue;

    const owner = resolveTransactionOwnership({
      transaction,
      bank,
      accounts,
    });
    if (!owner) continue;

    ownedTransactions.push({
      transaction,
      owner,
      bank,
      timeMs,
    });
  }

  const creditsByCents = new Map<number, OwnedTransaction[]>();
  for (const owned of ownedTransactions) {
    if (owned.transaction.type !== "CREDIT") continue;
    const cents = amountCents(owned.transaction.amount);
    const list = creditsByCents.get(cents);
    if (list) {
      list.push(owned);
    } else {
      creditsByCents.set(cents, [owned]);
    }
  }

  const candidates: TransferCandidate[] = [];
  for (const debit of ownedTransactions) {
    if (debit.transaction.type !== "DEBIT") continue;
    const cents = amountCents(debit.transaction.amount);

    for (const candidateCents of [cents - 1, cents, cents + 1]) {
      const creditGroup = creditsByCents.get(candidateCents);
      if (!creditGroup) continue;

      for (const credit of creditGroup) {
        if (
          !contextsCanMatch(debit, credit) ||
          isSameAccount(debit, credit) ||
          !amountsMatch(debit.transaction.amount, credit.transaction.amount)
        ) {
          continue;
        }

        const deltaMs = Math.abs(debit.timeMs - credit.timeMs);
        if (deltaMs > IDENTITY_MATCH_WINDOW_MS) continue;

        const hasBankEvidence =
          mentionsBank(
            debit.transaction,
            bankTokens.get(credit.bank.id) ?? new Set<string>(),
          ) ||
          mentionsBank(
            credit.transaction,
            bankTokens.get(debit.bank.id) ?? new Set<string>(),
          );
        const hasHolderEvidence =
          mentionsHolder(debit.transaction, credit.owner.account_holder_name) ||
          mentionsHolder(credit.transaction, debit.owner.account_holder_name);
        const hasTightUnlabeledPair =
          deltaMs <= TIMESTAMP_ONLY_MATCH_WINDOW_MS &&
          normalizedTransactionText(debit.transaction).length === 0 &&
          normalizedTransactionText(credit.transaction).length === 0;

        if (!hasBankEvidence && !hasHolderEvidence && !hasTightUnlabeledPair) {
          continue;
        }

        candidates.push({
          debit,
          credit,
          timeDeltaMs: deltaMs,
          evidenceScore:
            (hasBankEvidence ? 100 : 0) +
            (hasHolderEvidence ? 50 : 0) +
            (hasTightUnlabeledPair ? 20 : 0),
        });
      }
    }
  }

  candidates.sort((left, right) => {
    if (right.evidenceScore !== left.evidenceScore) {
      return right.evidenceScore - left.evidenceScore;
    }
    if (left.timeDeltaMs !== right.timeDeltaMs) {
      return left.timeDeltaMs - right.timeDeltaMs;
    }
    const leftDebitRef =
      left.debit.transaction.reference ?? left.debit.transaction.id;
    const rightDebitRef =
      right.debit.transaction.reference ?? right.debit.transaction.id;
    const debitComparison = leftDebitRef.localeCompare(rightDebitRef);
    if (debitComparison !== 0) return debitComparison;

    const leftCreditRef =
      left.credit.transaction.reference ?? left.credit.transaction.id;
    const rightCreditRef =
      right.credit.transaction.reference ?? right.credit.transaction.id;
    return leftCreditRef.localeCompare(rightCreditRef);
  });

  const usedKeys = new Set<string>();
  const matches: OwnedAccountTransferMatch[] = [];
  for (const candidate of candidates) {
    const debitKey =
      candidate.debit.transaction.reference ?? candidate.debit.transaction.id;
    const creditKey =
      candidate.credit.transaction.reference ?? candidate.credit.transaction.id;
    if (usedKeys.has(debitKey) || usedKeys.has(creditKey)) continue;

    usedKeys.add(debitKey);
    usedKeys.add(creditKey);
    matches.push({
      debitTransaction: candidate.debit.transaction,
      creditTransaction: candidate.credit.transaction,
      debitAccount: candidate.debit.owner,
      creditAccount: candidate.credit.owner,
      timeDeltaMs: candidate.timeDeltaMs,
    });
  }

  return matches;
}

