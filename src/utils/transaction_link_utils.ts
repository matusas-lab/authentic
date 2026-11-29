import type { SmsPattern } from "@/models/sms_pattern";
import { type Transaction, displayReference } from "@/models/transaction";

export interface ExtractTransactionLinkProps {
  readonly messageBody: string;
  readonly pattern: SmsPattern;
  readonly reference?: string | null;
}

export interface InferTransactionLinkProps {
  readonly bankId?: number | null;
  readonly reference?: string | null;
}

const URL_PATTERN = /https?:\/\/[^\s<>"']+/gi;
const TRAILING_PUNCTUATION_REGEX = /[\].,;:)\s]+$/;
const TELEBIRR_RECEIPT_REF_REGEX = /^[A-Za-z0-9@.\-]+$/;

export function normalizeReference(reference?: string | null): string | null {
  const trimmed = reference?.trim();
  return trimmed || null;
}

export function normalizeHttpUrl(rawUrl?: string | null): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;

  const cleaned = trimmed.replace(TRAILING_PUNCTUATION_REGEX, "");
  if (!URL.canParse(cleaned)) {
    return null;
  }

  const url = new URL(cleaned);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return null;
  }

  return url.href;
}

function looksLikeReceiptMessage(
  messageBody: string,
  pattern: SmsPattern,
): boolean {
  const normalized =
    `${pattern.description ?? ""} ${pattern.regex} ${messageBody}`.toLowerCase();
  return (
    normalized.includes("receipt") ||
    normalized.includes("branchreceipt") ||
    normalized.includes("?trx=") ||
    normalized.includes("?id=") ||
    normalized.includes("share.zemenbank.com/rt/")
  );
}

/**
 * Extracts a bank reference embedded in a known receipt URL.
 * Mirrors `TransactionLinkUtils.extractReferenceFromLink` in Totals.
 */
export function extractReferenceFromLink(
  rawLink?: string | null,
): string | null {
  const normalized = normalizeHttpUrl(rawLink);
  if (!normalized) return null;

  const url = new URL(normalized);
  for (const key of ["id", "reference", "trx"] as const) {
    const value = url.searchParams.get(key)?.trim();
    if (value && TELEBIRR_RECEIPT_REF_REGEX.test(value)) {
      return value;
    }
  }

  const segments = url.pathname.split("/").filter(Boolean);
  for (let index = 0; index + 1 < segments.length; index += 1) {
    if (segments[index]!.toLowerCase() !== "receipt") continue;
    const value = segments[index + 1]!.trim();
    if (TELEBIRR_RECEIPT_REF_REGEX.test(value)) {
      return value;
    }
  }

  return null;
}

export function inferTransactionLink({
  bankId,
  reference,
}: InferTransactionLinkProps): string | null {
  const normalizedRef = normalizeReference(reference);
  if (!normalizedRef || bankId == null) {
    return null;
  }

  switch (bankId) {
    case 1:
      return `https://apps.cbe.come.et:100/?id=${encodeURIComponent(normalizedRef)}`;
    case 5:
      return `https://share.zemenbank.com/rt/${encodeURIComponent(normalizedRef)}/pdf`;
    case 6: {
      const receiptReference = normalizedRef.replace(/[.,;:]+$/, "");
      if (!TELEBIRR_RECEIPT_REF_REGEX.test(receiptReference)) {
        return null;
      }
      return `https://transactioninfo.ethiotelecom.et/receipt/${encodeURIComponent(receiptReference)}`;
    }
    default:
      return null;
  }
}

export function extractTransactionLinkFromMessage({
  messageBody,
  pattern,
  reference,
}: ExtractTransactionLinkProps): string | null {
  const normalizedRef = normalizeReference(reference)?.toLowerCase();

  const rawMatches = messageBody.match(URL_PATTERN) ?? [];
  const urls: string[] = [];

  for (const raw of rawMatches) {
    const normalized = normalizeHttpUrl(raw);
    if (normalized) {
      urls.push(normalized);
    }
  }

  if (urls.length > 0) {
    if (normalizedRef) {
      for (const url of urls) {
        if (url.toLowerCase().includes(normalizedRef)) {
          return url;
        }
      }
    }

    if (urls.length === 1 || looksLikeReceiptMessage(messageBody, pattern)) {
      return urls[urls.length - 1] ?? null;
    }
  }

  return inferTransactionLink({
    bankId: pattern.bankId,
    reference,
  });
}

export function resolveReferenceLink(transaction: Transaction): string | null {
  const persistedLink = normalizeHttpUrl(transaction.transaction_link);
  if (persistedLink) {
    return persistedLink;
  }

  return inferTransactionLink({
    bankId: transaction.bank_id,
    reference: displayReference(transaction),
  });
}
