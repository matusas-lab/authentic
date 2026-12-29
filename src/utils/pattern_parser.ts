/**
 * SMS Pattern Matching & Extraction Parser
 *
 * 1:1 Functional TypeScript replica of Totals' `app/lib/utils/pattern_parser.dart`
 */

import type { Bank } from "../models/bank";
import { compilePatternRegex, type SmsPattern } from "../models/sms_pattern";
import { getBanks } from "../services/bank_config_service";
import { recordDiagnostic } from "./device_diagnostics";
import {
  extractReferenceFromLink,
  extractTransactionLinkFromMessage,
} from "./transaction_link_utils";

const MAX_COMPILED_REGEX_CACHE_SIZE = 256;
const _compiledRegexCache = new Map<string, RegExp | Error>();

export function clearPatternRegexCacheForTests(): void {
  _compiledRegexCache.clear();
}

function cacheCompiledPatternEntry(
  regexSource: string,
  entry: RegExp | Error,
): void {
  if (_compiledRegexCache.size >= MAX_COMPILED_REGEX_CACHE_SIZE) {
    const oldestKey = _compiledRegexCache.keys().next().value;
    if (oldestKey !== undefined) {
      _compiledRegexCache.delete(oldestKey);
    }
  }
  _compiledRegexCache.set(regexSource, entry);
}

function getCompiledPatternRegex(pattern: SmsPattern): RegExp | null {
  const cached = _compiledRegexCache.get(pattern.regex);
  if (cached) {
    return cached instanceof Error ? null : cached;
  }

  try {
    const compiled = compilePatternRegex(pattern.regex);
    cacheCompiledPatternEntry(pattern.regex, compiled);
    return compiled;
  } catch (error) {
    const compileError =
      error instanceof Error ? error : new Error(String(error));
    cacheCompiledPatternEntry(pattern.regex, compileError);
    recordDiagnostic({
      category: "sms_ingestion",
      severity: "warn",
      code: "PATTERN_REGEX_ERROR",
      message: "Failed to compile SMS pattern regex; skipping pattern.",
      error: compileError,
      context: {
        bankId: pattern.bankId,
        description: pattern.description ?? null,
      },
    });
    return null;
  }
}

export interface ParsedTransactionDetails {
  type: string;
  bankId: number;
  patternDescription: string;
  amount: number | null;
  currentBalance?: string | null;
  accountNumber?: string;
  reference?: string;
  creditor?: string;
  receiver?: string;
  serviceCharge?: number;
  vat?: number;
  disasterRecovery?: number;
  totalAmount?: number;
  rawtime?: string;
  time: string;
  transactionLink?: string;
}

/**
 * Iterates through `patterns` and returns extracted transaction fields for the
 * first matching pattern, or `null` otherwise.
 */
export async function extractTransactionDetails(
  messageBody: string,
  _sender: string,
  receivedAt: Date | null,
  patterns: readonly SmsPattern[],
  { banks }: { banks?: readonly Bank[] } = {},
): Promise<ParsedTransactionDetails | null> {
  const cleanBody = messageBody.trim();
  const effectiveTimestamp = receivedAt ?? new Date();
  let resolvedBanks: readonly Bank[] | undefined = banks;

  async function resolveAvailableBanks(): Promise<readonly Bank[]> {
    if (resolvedBanks) return resolvedBanks;
    try {
      resolvedBanks = await getBanks({ allowRemoteFetch: false });
    } catch (error) {
      recordDiagnostic({
        category: "sms_ingestion",
        severity: "warn",
        code: "PATTERN_BANK_LOOKUP_ERROR",
        message: "Failed to load banks while masking extracted account number.",
        error,
      });
      resolvedBanks = [];
    }
    return resolvedBanks;
  }

  for (const pattern of patterns) {
    const regExp = getCompiledPatternRegex(pattern);
    if (!regExp) {
      continue;
    }

    try {
      const match = regExp.exec(cleanBody);

      if (match == null) continue;

      const groups = match.groups ?? {};
      const extracted: ParsedTransactionDetails = {
        type: pattern.type,
        bankId: pattern.bankId,
        patternDescription: pattern.description,
        amount: null,
        time: effectiveTimestamp.toISOString(),
      };

      if ("amount" in groups && groups["amount"] !== undefined) {
        const cleanedAmount = cleanNumber(groups["amount"]);
        const parsedAmount = cleanedAmount ? parseFloat(cleanedAmount) : NaN;
        extracted.amount = Number.isNaN(parsedAmount) ? null : parsedAmount;
      }

      if ("balance" in groups && groups["balance"] !== undefined) {
        extracted.currentBalance = cleanNumber(groups["balance"]);
      }

      if ("account" in groups && groups["account"] !== undefined) {
        const raw = groups["account"];
        if (raw != null) {
          const availableBanks = await resolveAvailableBanks();
          const bank = availableBanks.find((b) => b.id === pattern.bankId);

          if (
            bank &&
            bank.uniform_masking === true &&
            bank.mask_pattern != null &&
            bank.mask_pattern > 0
          ) {
            extracted.accountNumber =
              raw.length >= bank.mask_pattern
                ? raw.substring(raw.length - bank.mask_pattern)
                : raw;
          } else {
            extracted.accountNumber = raw;
          }
        }
      }

      if ("reference" in groups && groups["reference"] !== undefined) {
        extracted.reference = groups["reference"];
      }

      if ("type" in groups && groups["type"] !== undefined) {
        const normalized = normalizeType(groups["type"]);
        if (normalized != null) {
          extracted.type = normalized;
        }
      }

      if ("creditor" in groups && groups["creditor"] !== undefined) {
        extracted.creditor = groups["creditor"];
      }

      if ("receiver" in groups && groups["receiver"] !== undefined) {
        extracted.receiver = groups["receiver"];
      }

      assignOptionalAmount(extracted, "serviceCharge", groups, [
        "serviceCharge",
        "ServiceCharge",
        "servicecharge",
        "service_charge",
      ]);
      assignOptionalAmount(extracted, "vat", groups, ["vat", "VAT"]);
      assignOptionalAmount(extracted, "disasterRecovery", groups, [
        "disasterRecovery",
        "disasterFund",
        "drrf",
      ]);
      assignOptionalAmount(extracted, "totalAmount", groups, ["totalAmount"]);

      let counterparty = firstNamedGroup(groups, [
        "sender",
        "source",
        "agent",
        "payer",
        "from",
      ]);

      const normalized = extracted.type.toUpperCase();
      if (normalized.includes("CREDIT")) {
        if (counterparty == null) {
          counterparty = fallbackCounterparty(cleanBody);
        }
        if (counterparty != null && counterparty.trim().length > 0) {
          if (extracted.creditor == null) {
            extracted.creditor = counterparty.trim();
          }
        }
      }

      if ("time" in groups && groups["time"] !== undefined) {
        extracted.rawtime = groups["time"];
      }
      extracted.time = effectiveTimestamp.toISOString();

      const transactionLink = extractTransactionLinkFromMessage({
        messageBody: cleanBody,
        pattern,
        reference:
          extracted.reference != null ? String(extracted.reference) : null,
      });
      if (transactionLink != null) {
        extracted.transactionLink = transactionLink;
        const linkedReference = extractReferenceFromLink(transactionLink);
        if (
          (extracted.reference == null ||
            extracted.reference.trim().length === 0) &&
          linkedReference != null
        ) {
          extracted.reference = linkedReference;
        }
      }

      if (pattern.refRequired === false && extracted.reference == null) {
        extracted.reference = `${pattern.bankId}_${effectiveTimestamp.toISOString()}`;
      }

      const requiresReference = pattern.refRequired === true;
      const requiresAccount =
        pattern.hasAccount === true && "account" in groups;

      if (extracted.amount == null || Number.isNaN(extracted.amount)) {
        continue;
      }

      if ("balance" in groups && extracted.currentBalance == null) {
        continue;
      }

      if (requiresReference && extracted.reference == null) {
        continue;
      }

      if (requiresAccount && extracted.accountNumber == null) {
        continue;
      }

      return extracted;
    } catch (error) {
      recordDiagnostic({
        category: "sms_ingestion",
        severity: "warn",
        code: "PATTERN_EXTRACT_ERROR",
        message: "Unexpected error while extracting transaction fields from SMS.",
        error,
        context: {
          bankId: pattern.bankId,
          description: pattern.description ?? null,
        },
      });
    }
  }

  return null;
}

export function assignOptionalAmount(
  target: ParsedTransactionDetails,
  key: "serviceCharge" | "vat" | "disasterRecovery" | "totalAmount",
  groups: Record<string, string | undefined>,
  groupNames: readonly string[],
): void {
  for (const name of groupNames) {
    if (!(name in groups) || groups[name] === undefined) continue;
    const cleaned = cleanNumber(groups[name]);
    const value = cleaned == null ? null : parseFloat(cleaned);
    if (value != null && !Number.isNaN(value)) {
      target[key] = value;
    }
    return;
  }
}

export function firstNamedGroup(
  groups: Record<string, string | undefined>,
  groupNames: readonly string[],
): string | null {
  for (const name of groupNames) {
    if (!(name in groups) || groups[name] === undefined) continue;
    const value = groups[name];
    if (value != null && value.trim().length > 0) return value;
  }
  return null;
}

export function fallbackCounterparty(body: string): string | null {
  const patterns = [
    /from\s+(.+?)\s+(?:to|on|at|ref|reference|transaction|balance)/i,
    /by\s+(.+?)\s+(?:on|through|ref|reference|transaction|balance)/i,
    /with\s+agent\s+(.+?)\s+(?:on|at|ref|reference|transaction|balance)/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(body);
    if (match == null) continue;
    const value = match[1]?.trim();
    if (value == null || value.length === 0) continue;
    const lower = value.toLowerCase();
    if (lower.includes("your account")) continue;
    if (lower.includes("your telebirr")) continue;
    if (lower.includes("your mpesa")) continue;
    return value;
  }
  return null;
}

export function cleanNumber(input?: string | null): string | null {
  if (input == null) return null;

  let cleaned = input.replace(/,/g, "").trim();
  cleaned = cleaned.replace(/[^0-9.]+$/, "");
  cleaned = cleaned.replace(/\.+$/, "");

  return cleaned.length > 0 ? cleaned : null;
}

export function normalizeType(rawType?: string | null): string | null {
  if (rawType == null) return null;
  const lower = rawType.toLowerCase();
  if (lower.includes("debit")) return "DEBIT";
  if (lower.includes("credit")) return "CREDIT";
  return null;
}
