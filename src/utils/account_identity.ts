/**
 * Account Identity & SMS Ownership Resolution
 *
 * Functional TypeScript 1:1 port of Totals' `app/lib/utils/account_identity.dart`.
 */

import { getAllBanks } from "../data/all_banks_from_assets";
import type { Account } from "../models/account";
import { type Bank, createBank } from "../models/bank";
import {
  type Transaction,
  automaticOwnerAssignment,
} from "../models/transaction";

export const BANK_OWNERSHIP_BY_ID = new Map<
  number,
  Pick<Bank, "id" | "sim_based" | "uniform_masking" | "mask_pattern">
>(
  getAllBanks().map((bank) => [
    bank.id,
    createBank({
      id: bank.id,
      code: bank.shortName,
      name: bank.name,
      short_name: bank.shortName,
      sim_based: bank.simBased ?? false,
      uniform_masking: bank.uniformMasking ?? false,
      mask_pattern: bank.maskPattern ?? null,
    }),
  ]),
);

export interface ResolvedSmsOwnership {
  readonly account: Account;
  readonly assignmentSource: typeof automaticOwnerAssignment;
}

export type UnmatchedBankSmsKind =
  | "explicit_mismatch"
  | "missing_account_number";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Returns non-empty unique account number strings stored on an Authentic Account
 * (`account_match_key` and `account_number_masked`) for matching.
 */
export function accountNumberCandidates(
  account: Pick<Account, "account_match_key" | "account_number_masked">,
): string[] {
  const candidates: string[] = [];
  for (const raw of [account.account_match_key, account.account_number_masked]) {
    const trimmed = raw?.trim();
    if (trimmed && !candidates.includes(trimmed)) {
      candidates.push(trimmed);
    }
  }
  return candidates;
}

/**
 * Canonicalizes an account identifier for matching.
 *
 * SIM-backed Ethiopian wallets commonly expose the same user-entered number
 * as `09xxxxxxxx`, `9xxxxxxxx`, `2519xxxxxxxx`, or `+2519xxxxxxxx`.
 */
export function canonicalAccountNumber(
  bank: Pick<Bank, "sim_based">,
  raw: string | null | undefined,
): string | null {
  const value = raw?.trim();
  if (!value) return null;

  if (bank.sim_based === true) {
    let digits = value.replace(/[^0-9]/g, "");
    if (digits.startsWith("00251") && digits.length === 14) {
      digits = digits.substring(2);
    }
    if (digits.startsWith("251") && digits.length === 12) {
      return `0${digits.substring(3)}`;
    }
    if (
      digits.length === 9 &&
      (digits.startsWith("9") || digits.startsWith("7"))
    ) {
      return `0${digits}`;
    }
    return digits.length === 0 ? null : digits;
  }

  const compact = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return compact.length === 0 ? null : compact;
}

export function canonicalAccountHolderName(
  raw: string | null | undefined,
): string | null {
  const value = raw?.trim().toLowerCase();
  if (!value) return null;
  return value.replace(/\s+/g, " ");
}

function accountMaskPattern(raw: string | null | undefined): string | null {
  const value = raw?.trim().toUpperCase();
  if (!value) return null;

  let pattern = "";
  for (const character of value) {
    if (
      character === "*" ||
      character === "X" ||
      character === "•" ||
      character === "#"
    ) {
      pattern += "?";
    } else if (/^[A-Z0-9]$/.test(character)) {
      pattern += character;
    }
  }
  return pattern.length === 0 ? null : pattern;
}

function literalMaskPrefix(pattern: string): string {
  const wildcard = pattern.indexOf("?");
  return wildcard < 0 ? pattern : pattern.substring(0, wildcard);
}

function literalMaskSuffix(pattern: string): string {
  const wildcard = pattern.lastIndexOf("?");
  return wildcard < 0 ? pattern : pattern.substring(wildcard + 1);
}

function matchingEdgeEvidence(
  left: string,
  right: string,
  fromEnd = false,
): number {
  const overlap = Math.min(left.length, right.length);
  for (let offset = 0; offset < overlap; offset++) {
    const leftIndex = fromEnd ? left.length - offset - 1 : offset;
    const rightIndex = fromEnd ? right.length - offset - 1 : offset;
    if (left[leftIndex] !== right[rightIndex]) return -1;
  }
  return overlap;
}

function maskedAccountNumbersMatch(
  left: string | null | undefined,
  right: string | null | undefined,
  minimumEvidence: number,
): boolean {
  const leftPattern = accountMaskPattern(left);
  const rightPattern = accountMaskPattern(right);
  if (leftPattern == null || rightPattern == null) return false;
  if (!leftPattern.includes("?") && !rightPattern.includes("?")) return false;

  if (leftPattern.length === rightPattern.length) {
    let evidence = 0;
    for (let index = 0; index < leftPattern.length; index++) {
      const leftCharacter = leftPattern[index];
      const rightCharacter = rightPattern[index];
      if (leftCharacter === "?" || rightCharacter === "?") continue;
      if (leftCharacter !== rightCharacter) return false;
      evidence++;
    }
    return evidence >= minimumEvidence;
  }

  const prefixEvidence = matchingEdgeEvidence(
    literalMaskPrefix(leftPattern),
    literalMaskPrefix(rightPattern),
  );
  if (prefixEvidence < 0) return false;
  const suffixEvidence = matchingEdgeEvidence(
    literalMaskSuffix(leftPattern),
    literalMaskSuffix(rightPattern),
    true,
  );
  if (suffixEvidence < 0) return false;
  return prefixEvidence + suffixEvidence >= minimumEvidence;
}

export function accountNumbersMatch(
  bank: Pick<Bank, "sim_based" | "uniform_masking" | "mask_pattern">,
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  const leftValue = canonicalAccountNumber(bank, left);
  const rightValue = canonicalAccountNumber(bank, right);
  if (leftValue == null || rightValue == null) return false;

  if (bank.sim_based === true) return leftValue === rightValue;

  const maskLength = bank.uniform_masking === true ? bank.mask_pattern : null;
  if (
    maskedAccountNumbersMatch(
      left,
      right,
      maskLength != null && maskLength > 0 ? maskLength : 3,
    )
  ) {
    return true;
  }

  if (maskLength != null && maskLength > 0) {
    if (leftValue.length < maskLength || rightValue.length < maskLength) {
      return false;
    }
    return (
      leftValue.substring(leftValue.length - maskLength) ===
      rightValue.substring(rightValue.length - maskLength)
    );
  }

  return leftValue === rightValue;
}

/**
 * Compares two durable, user-entered account identities without suffix fallback.
 */
export function registeredAccountNumbersMatch(
  bank: Pick<Bank, "sim_based">,
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  const leftValue = canonicalAccountNumber(bank, left);
  const rightValue = canonicalAccountNumber(bank, right);
  return leftValue != null && rightValue != null && leftValue === rightValue;
}

export function accountHolderNamesMatch(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  const leftValue = canonicalAccountHolderName(left);
  const rightValue = canonicalAccountHolderName(right);
  return leftValue != null && leftValue === rightValue;
}

function accountMatchesNumber(
  bank: Pick<Bank, "sim_based" | "uniform_masking" | "mask_pattern">,
  account: Pick<Account, "account_match_key" | "account_number_masked">,
  candidateNumber: string,
): boolean {
  return accountNumberCandidates(account).some((candidate) =>
    accountNumbersMatch(bank, candidateNumber, candidate),
  );
}

function accountMatchesRegisteredNumber(
  bank: Pick<Bank, "sim_based">,
  account: Pick<Account, "account_match_key" | "account_number_masked">,
  candidateNumber: string,
): boolean {
  return accountNumberCandidates(account).some((candidate) =>
    registeredAccountNumbersMatch(bank, candidate, candidateNumber),
  );
}

function openingAccountGreeting(messageBody: string): string | null {
  const greetingMatch = /^\s*(?:dear|hi|hello)\s+([^,;:\r\n]{1,100})/i.exec(
    messageBody,
  );
  return canonicalAccountHolderName(greetingMatch?.[1]);
}

function isGenericAccountGreeting(greeting: string): boolean {
  return /^(?:(?:valued|dear)\s+)?(?:customer|user|client|member|sir|madam)\b/i.test(
    greeting,
  );
}

function matchAccountHolderNameFromGreeting(
  greeting: string | null,
  accounts: readonly Account[],
): string | null {
  if (greeting == null || isGenericAccountGreeting(greeting)) return null;

  const fullMatches: string[] = [];
  const firstNameMatches: string[] = [];

  for (const account of accounts) {
    const name = canonicalAccountHolderName(account.account_holder_name);
    if (name == null) continue;

    const nameParts = name.split(" ").filter((part) => part.length > 0);
    const firstName = nameParts.length === 0 ? name : nameParts[0]!;
    const fullNameMatch = new RegExp(
      `(?:^|\\s)${escapeRegExp(name)}(?:\\s|$)`,
      "i",
    ).test(greeting);
    const firstNameMatch = new RegExp(
      `(?:^|\\s)${escapeRegExp(firstName)}(?:\\s|$)`,
      "i",
    ).test(greeting);

    if (fullNameMatch && !fullMatches.includes(account.account_holder_name)) {
      fullMatches.push(account.account_holder_name);
    }
    if (
      firstNameMatch &&
      !firstNameMatches.includes(account.account_holder_name)
    ) {
      firstNameMatches.push(account.account_holder_name);
    }
  }

  if (fullMatches.length === 1) return fullMatches[0]!;
  if (fullMatches.length > 1) return null;
  return firstNameMatches.length === 1 ? firstNameMatches[0]! : null;
}

function ownerAccountNumbersFromMessage(messageBody: string): string[] {
  const regex =
    /\byour\s+(?:(?:e-?money|bank|telebirr)\s+)?account(?:\s+(?:number|no\.?))?\s*(?:is|:)?\s*['"\u2018\u2019]?([+0-9][+0-9Xx*\\/\-\s]{2,39})/gim;
  const values: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(messageBody)) !== null) {
    const value = match[1]?.trim();
    if (!value || !/\d/.test(value)) continue;
    if (!values.includes(value)) values.push(value);
  }
  return values;
}

/**
 * Finds the registered account that owns parsed SMS data.
 *
 * Precedence: unique greeting name > learned device-local SIM subscription >
 * uniquely matching parsed number.
 */
export function resolveAccountOwnership({
  bank,
  accounts,
  parsedAccountNumber,
  parsedAccountHolderName,
  sourceSubscriptionId,
}: {
  bank: Pick<Bank, "id" | "sim_based" | "uniform_masking" | "mask_pattern">;
  accounts: readonly Account[];
  parsedAccountNumber?: string | null;
  parsedAccountHolderName?: string | null;
  sourceSubscriptionId?: number | null;
}): Account | null {
  const bankAccounts = accounts.filter(
    (account) => account.bank_id === bank.id,
  );
  if (bankAccounts.length === 0) return null;

  const subscriptionMatches =
    sourceSubscriptionId != null && sourceSubscriptionId >= 0
      ? bankAccounts.filter(
          (account) => account.sms_subscription_id === sourceSubscriptionId,
        )
      : [];

  const trimmedParsedNumber = parsedAccountNumber?.trim();
  const numberMatches =
    trimmedParsedNumber && trimmedParsedNumber.length > 0
      ? bankAccounts.filter((account) =>
          accountMatchesNumber(bank, account, trimmedParsedNumber),
        )
      : [];

  const trimmedHolderName = parsedAccountHolderName?.trim();
  const nameMatches =
    trimmedHolderName && trimmedHolderName.length > 0
      ? bankAccounts.filter((account) =>
          accountHolderNamesMatch(
            trimmedHolderName,
            account.account_holder_name,
          ),
        )
      : [];

  if (nameMatches.length === 1) {
    return nameMatches[0]!;
  }
  if (subscriptionMatches.length === 1) {
    return subscriptionMatches[0]!;
  }
  if (numberMatches.length === 1) {
    return numberMatches[0]!;
  }

  return null;
}

/**
 * Resolves SMS ownership and returns whether attribution was explicit
 * (`automaticOwnerAssignment`) or fell back to the bank's single Default Account
 * (`defaultOwnerAssignment`).
 */
export function resolveSmsOwnershipWithSource({
  bank,
  accounts,
  messageBody,
  parsedAccountNumber,
  sourceSubscriptionId,
}: {
  bank: Pick<Bank, "id" | "sim_based" | "uniform_masking" | "mask_pattern">;
  accounts: readonly Account[];
  messageBody: string;
  parsedAccountNumber?: string | null;
  sourceSubscriptionId?: number | null;
}): ResolvedSmsOwnership | null {
  const bankAccounts = accounts.filter(
    (account) => account.bank_id === bank.id,
  );
  if (bankAccounts.length === 0) return null;

  const greeting = openingAccountGreeting(messageBody);
  const greetingOwner = matchAccountHolderNameFromGreeting(
    greeting,
    bankAccounts,
  );

  // A concrete name in the opening greeting describes the wallet owner.
  if (
    greeting != null &&
    !isGenericAccountGreeting(greeting) &&
    greetingOwner == null
  ) {
    return null;
  }

  // Explicit account numbers in the SMS body are authoritative and must not be
  // overridden by a matching greeting name or SIM subscription.
  const contextualNumbers = ownerAccountNumbersFromMessage(messageBody);
  if (contextualNumbers.length > 0) {
    const contextualMatches = bankAccounts.filter((account) =>
      contextualNumbers.some((number) =>
        accountMatchesNumber(bank, account, number),
      ),
    );
    if (contextualMatches.length === 1) {
      return {
        account: contextualMatches[0]!,
        assignmentSource: automaticOwnerAssignment,
      };
    }
    return null;
  }

  const hasExplicitParsedAccountNumber =
    bank.sim_based !== true &&
    canonicalAccountNumber(bank, parsedAccountNumber) != null;
  if (hasExplicitParsedAccountNumber) {
    const numberMatches = bankAccounts.filter((account) =>
      accountMatchesNumber(bank, account, parsedAccountNumber!.trim()),
    );
    if (numberMatches.length === 1) {
      return {
        account: numberMatches[0]!,
        assignmentSource: automaticOwnerAssignment,
      };
    }
    return null;
  }

  if (greetingOwner != null) {
    const owner = resolveAccountOwnership({
      bank,
      accounts: bankAccounts,
      parsedAccountHolderName: greetingOwner,
    });
    return owner != null
      ? { account: owner, assignmentSource: automaticOwnerAssignment }
      : null;
  }

  const resolved = resolveAccountOwnership({
    bank,
    accounts: bankAccounts,
    parsedAccountNumber: null,
    parsedAccountHolderName: null,
    sourceSubscriptionId: sourceSubscriptionId ?? null,
  });
  if (resolved != null) {
    return {
      account: resolved,
      assignmentSource: automaticOwnerAssignment,
    };
  }

  return null;
}

/**
 * Classifies an unmatched Bank SMS (`resolveSmsOwnershipWithSource(...) === null`)
 * into an explicit account-number/owner mismatch (drop) vs. missing account number
 * (hold locally for Owner confirmation).
 */
export function classifyUnmatchedBankSms({
  bank,
  messageBody,
  parsedAccountNumber,
}: {
  bank: Pick<Bank, "id" | "sim_based" | "uniform_masking" | "mask_pattern">;
  accounts?: readonly Account[];
  messageBody: string;
  parsedAccountNumber?: string | null;
}): UnmatchedBankSmsKind {
  if (ownerAccountNumbersFromMessage(messageBody).length > 0) {
    return "explicit_mismatch";
  }

  if (
    bank.sim_based !== true &&
    canonicalAccountNumber(bank, parsedAccountNumber) != null
  ) {
    return "explicit_mismatch";
  }

  return "missing_account_number";
}

export function resolveSmsOwnership(params: {
  bank: Pick<Bank, "id" | "sim_based" | "uniform_masking" | "mask_pattern">;
  accounts: readonly Account[];
  messageBody: string;
  parsedAccountNumber?: string | null;
  sourceSubscriptionId?: number | null;
}): Account | null {
  return resolveSmsOwnershipWithSource(params)?.account ?? null;
}

export function accountHolderNameFromGreeting(
  messageBody: string,
  accounts: readonly Account[],
): string | null {
  return matchAccountHolderNameFromGreeting(
    openingAccountGreeting(messageBody),
    accounts,
  );
}

export function suggestedAccountHolderNameFromSms(
  messageBody: string,
): string | null {
  const match = /^\s*(?:dear|hi|hello)\s+([^,;:\r\n]{1,100})/i.exec(
    messageBody,
  );
  const raw = match?.[1]
    ?.trim()
    .replace(/[\s.!]+$/, "")
    .replace(/\s+/g, " ");
  const canonical = canonicalAccountHolderName(raw);
  if (canonical == null || isGenericAccountGreeting(canonical)) return null;
  return raw ?? null;
}

export function hasUnmatchedSpecificAccountGreeting(
  messageBody: string,
  accounts: readonly Account[],
): boolean {
  const greeting = openingAccountGreeting(messageBody);
  if (greeting == null || isGenericAccountGreeting(greeting)) return false;
  return matchAccountHolderNameFromGreeting(greeting, accounts) == null;
}

export function resolveTransactionOwnership({
  transaction,
  bank,
  accounts,
}: {
  transaction: Pick<
    Transaction,
    | "bank_id"
    | "account_id"
    | "owner_account_number"
    | "account_number"
    | "source_subscription_id"
  >;
  bank: Pick<Bank, "id" | "sim_based" | "uniform_masking" | "mask_pattern">;
  accounts: readonly Account[];
}): Account | null {
  if (transaction.bank_id !== bank.id) return null;
  const bankAccounts = accounts.filter(
    (account) => account.bank_id === bank.id,
  );
  if (bankAccounts.length === 0) return null;

  const ownedNumber = transaction.owner_account_number?.trim();
  if (ownedNumber && ownedNumber.length > 0) {
    const matches = bankAccounts.filter((account) =>
      accountMatchesRegisteredNumber(bank, account, ownedNumber),
    );
    return matches.length === 1 ? matches[0]! : null;
  }

  if (transaction.account_id) {
    const idMatch = bankAccounts.find(
      (account) => account.id === transaction.account_id,
    );
    if (idMatch) return idMatch;
  }

  return resolveAccountOwnership({
    bank,
    accounts: bankAccounts,
    parsedAccountNumber:
      bank.sim_based === true ? null : transaction.account_number,
    sourceSubscriptionId: transaction.source_subscription_id,
  });
}

export function transactionBelongsToAccount({
  transaction,
  account,
  bank,
  accounts,
}: {
  transaction: Pick<
    Transaction,
    | "bank_id"
    | "account_id"
    | "owner_account_number"
    | "account_number"
    | "source_subscription_id"
  >;
  account: Account;
  bank: Pick<Bank, "id" | "sim_based" | "uniform_masking" | "mask_pattern">;
  accounts: readonly Account[];
}): boolean {
  const owner = resolveTransactionOwnership({
    transaction,
    bank,
    accounts,
  });
  if (owner == null) return false;
  return (
    owner.id === account.id ||
    accountNumberCandidates(account).some((candidate) =>
      accountMatchesRegisteredNumber(bank, owner, candidate),
    )
  );
}

