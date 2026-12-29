import { looksLikeTransactionMessage } from "../sms_service";

interface TransactionMessageCase {
  label: string;
  body: string;
  expected: boolean;
}

/**
 * Add or edit entries here to test `looksLikeTransactionMessage` against your
 * own keywords and sample SMS bodies.
 *
 * Rule from Totals (`sms_service.ts`):
 *   requires at least one `transactionKeyword`
 *   AND (at least one `supportingKeyword` OR a monetary amount like `ETB 2,500.00`).
 */
const KEYWORD_AND_SMS_CASES: readonly TransactionMessageCase[] = [
  {
    label: "CBE credit with 'received' + account + balance + ETB",
    body: "Dear Matusala Abrha Alemayoh You have received ETB 2,500.00 from account 1***8132 (Petros Abrha Alemayoh) to your account 1***4623. Your current balance is ETB2,695.27. Thanks for Banking with CBE.",
    expected: true,
  },
  {
    label: "CBE credit with 'accepted' instead of 'received' (not in Totals transactionKeywords)",
    body: "Dear Matusala Abrha Alemayoh You have accepted ETB 2,500.00 from account 1***8132 (Petros Abrha Alemayoh) to your account 1***4623. Your current balance is ETB2,695.27. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxzIrFFkAajkLwhZC",
    expected: false,
  },
  {
    label: "Dashen debit with 'withrawed' (typo) instead of 'debited'/'withdrawal'",
    body: "Dear Customer, your account '5916****011' is withrawed with ETB 4,000.00 on 09/06/2026 at 08:46:30 PM. Your current balance is ETB 10,374.09.",
    expected: false,
  },
  {
    label: "Dashen debit with 'debited' + account + balance + ETB",
    body: "Dear Customer, your account '5916****011' is debited with ETB 4,000.00 on 09/06/2026. Your current balance is ETB 10,374.09.",
    expected: true,
  },
  {
    label: "Transaction keyword ('transferred') + monetary amount without 'balance'",
    body: "You have transferred 500 Birr.",
    expected: true,
  },
  {
    label: "Transaction keyword ('paid') without supporting keyword or monetary amount",
    body: "You paid your friend yesterday.",
    expected: false,
  },
  {
    label: "Supporting keywords ('account', 'balance') + ETB without any transactionKeyword",
    body: "Your account 1***4623 balance is ETB 1,000.00.",
    expected: false,
  },
  {
    label: "OTP / promotional message without transactionKeyword",
    body: "Your verification code is 482910. Never share this OTP with anyone.",
    expected: false,
  },
  {
    label: "Empty / whitespace body",
    body: "   ",
    expected: false,
  },
];

describe("looksLikeTransactionMessage", () => {
  it.each(KEYWORD_AND_SMS_CASES)(
    "$label -> $expected",
    ({ body, expected }) => {
      expect(looksLikeTransactionMessage(body)).toBe(expected);
    },
  );
});
