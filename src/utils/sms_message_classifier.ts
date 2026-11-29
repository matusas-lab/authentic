/**
 * src/utils/sms_message_classifier.ts
 *
 * Strict 1:1 functional TypeScript translation of Totals' sms_message_classifier.dart
 * Location: app/lib/utils/sms_message_classifier.dart
 *
 * Classifies SMS messages that look financial but are not ledger entries.
 */

const _telebirrAtmAuthorization =
  /\bATM\s+withdraw(?:al)?\s+secret\s+code\s+is\s+(\d{4,8})\b/i;

const _telebirrAirtimeReceiptPatterns: readonly RegExp[] = [
  /you\s+have\s+received\s+ETB\s+[\d,.]+\s+airtime\s+from\s+\S+[\s\S]*?transaction\s+number\s+is\s+([A-Z0-9@-]+)/i,
  /[\d,.]+\s+ብር[\s\S]*?ተሞልቶሎታል[\s\S]*?ቁጥርዎ\s+([A-Z0-9@-]+)/i,
];

/**
 * Telebirr sends this authorization notice before the ATM withdrawal is
 * completed. It contains an amount and code, but no money has moved yet.
 */
export function isTelebirrAtmAuthorization(messageBody: string): boolean {
  return _telebirrAtmAuthorization.test(messageBody);
}

export function telebirrAtmAuthorizationCode(
  messageBody: string,
): string | null {
  const match = _telebirrAtmAuthorization.exec(messageBody);
  return match ? (match[1] ?? null) : null;
}

/**
 * Bank reference carried by a non-ledger airtime acknowledgement.
 */
export function telebirrAirtimeReceiptReference(
  messageBody: string,
): string | null {
  for (const pattern of _telebirrAirtimeReceiptPatterns) {
    const match = pattern.exec(messageBody);
    const value = match ? match[1]?.trim() : null;
    if (value != null && value.length > 0) return value;
  }
  return null;
}

/**
 * Telebirr also sends the receiving phone an airtime acknowledgement.
 * Airtime was delivered, but the recipient's E-Money balance was not
 * credited, so treating this acknowledgement as income double-counts the
 * sender-side recharge (and invents income for third-party airtime gifts).
 */
export function isTelebirrAirtimeReceipt(messageBody: string): boolean {
  return telebirrAirtimeReceiptReference(messageBody) != null;
}
