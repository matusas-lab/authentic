/**
 * Bank Sender Matcher Utilities
 * 1:1 Functional TypeScript parity with `app/lib/utils/bank_sender_matcher.dart`.
 */

import { type Bank, parseBankSenderIds } from "../models/bank";

export function normalizeBankSenderToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

interface BankSenderMatch {
  readonly bank: Bank;
  readonly codeLength: number;
  readonly isExact: boolean;
  readonly startsAtBeginning: boolean;
  readonly unmatchedLength: number;
}

function isMatchBetterThan(
  candidate: BankSenderMatch,
  other?: BankSenderMatch | null,
): boolean {
  if (other == null) return true;
  if (candidate.isExact !== other.isExact) return candidate.isExact;
  if (candidate.codeLength !== other.codeLength) {
    return candidate.codeLength > other.codeLength;
  }
  if (candidate.startsAtBeginning !== other.startsAtBeginning) {
    return candidate.startsAtBeginning;
  }
  if (candidate.unmatchedLength !== other.unmatchedLength) {
    return candidate.unmatchedLength < other.unmatchedLength;
  }
  return false;
}

export function findBestBankForSenderAddress(
  originatingAddress: string | null | undefined,
  banks: Iterable<Bank>,
): Bank | null {
  const normalizedAddress =
    originatingAddress == null
      ? ""
      : normalizeBankSenderToken(originatingAddress);
  if (normalizedAddress.length === 0) return null;

  let bestMatch: BankSenderMatch | null = null;
  for (const bank of banks) {
    for (const code of parseBankSenderIds(bank)) {
      const normalizedCode = normalizeBankSenderToken(code);
      if (normalizedCode.length === 0) continue;

      const matchIndex = normalizedAddress.indexOf(normalizedCode);
      if (matchIndex < 0) continue;

      const match: BankSenderMatch = {
        bank,
        codeLength: normalizedCode.length,
        isExact: normalizedAddress === normalizedCode,
        startsAtBeginning: matchIndex === 0,
        unmatchedLength: normalizedAddress.length - normalizedCode.length,
      };

      if (isMatchBetterThan(match, bestMatch)) {
        bestMatch = match;
      }
    }
  }

  return bestMatch?.bank ?? null;
}

export function senderAddressMatchesBank(
  bank: Bank,
  originatingAddress: string | null | undefined,
  { allBanks }: { allBanks?: Iterable<Bank> } = {},
): boolean {
  if (allBanks != null) {
    const bestMatch = findBestBankForSenderAddress(
      originatingAddress,
      allBanks,
    );
    if (bestMatch != null) return bestMatch.id === bank.id;
  }

  const normalizedAddress =
    originatingAddress == null
      ? ""
      : normalizeBankSenderToken(originatingAddress);
  if (normalizedAddress.length === 0) return false;

  for (const code of parseBankSenderIds(bank)) {
    const normalizedCode = normalizeBankSenderToken(code);
    if (normalizedCode.length === 0) continue;
    if (normalizedAddress.includes(normalizedCode)) return true;
  }
  return false;
}
