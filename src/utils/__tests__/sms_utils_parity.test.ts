import { createBank } from "../../models/bank";
import {
  createTransaction,
  manualOwnerAssignment,
  selectedCategoryIds,
} from "../../models/transaction";
import { findBestBankForSenderAddress } from "../bank_sender_matcher";
import { extractTransactionDetails, clearPatternRegexCacheForTests } from "../pattern_parser";
import {
  listDiagnostics,
  resetDiagnosticsForTests,
} from "../device_diagnostics";
import {
  canonicalSmsReference,
  scopeSmsReference,
} from "../sms_transaction_source";
import { buildExactAmountAndBalanceDeduplicationPlans } from "../transaction_duplicate_detector";
import {
  extractReferenceFromLink,
  inferTransactionLink,
  normalizeHttpUrl,
} from "../transaction_link_utils";

describe("SMS Utils Canonical Parity", () => {
  it("findBestBankForSenderAddress uses canonical Bank.sender_ids and returns null on miss", () => {
    const cbe = createBank({
      id: 1,
      code: "CBE",
      name: "Commercial Bank Of Ethiopia",
      short_name: "CBE",
      sender_ids: ["CBE"],
      mask_pattern: 3,
      uniform_masking: true,
    });
    const telebirr = createBank({
      id: 6,
      code: "TELEBIRR",
      name: "Telebirr",
      short_name: "Telebirr",
      sender_ids: ["127", "Telebirr"],
      sim_based: true,
    });

    expect(findBestBankForSenderAddress("CBE", [cbe, telebirr])?.id).toBe(1);
    expect(findBestBankForSenderAddress("Telebirr", [cbe, telebirr])?.id).toBe(
      6,
    );
    expect(findBestBankForSenderAddress("127", [cbe, telebirr])?.id).toBe(6);
    expect(findBestBankForSenderAddress("RandomSpam", [cbe, telebirr])).toBeNull();
  });

  it("extractTransactionDetails honors explicit banks and receivedAt for time and no-ref fallback", async () => {
    const receivedAt = new Date("2026-11-20T08:15:30.000Z");
    const cbe = createBank({
      id: 1,
      code: "CBE",
      name: "Commercial Bank Of Ethiopia",
      short_name: "CBE",
      sender_ids: ["CBE"],
      mask_pattern: 3,
      uniform_masking: true,
    });

    const parsed = await extractTransactionDetails(
      "Dear Customer, your Account 1****4623 has been debited with ETB 500.00. Your Current Balance is ETB 10,000.00.",
      "CBE",
      receivedAt,
      [
        {
          bankId: 1,
          senderId: "CBE",
          regex:
            "Account\\s+(?<account>[\\d*]+)\\s+has\\s+been\\s+debited\\s+with\\s+ETB\\s*(?<amount>[\\d,.]+)\\.\\s+Your\\s+Current\\s+Balance\\s+is\\s+ETB\\s*(?<balance>[\\d,.]+)",
          type: "DEBIT",
          description: "CBE ATM withdrawal",
          refRequired: false,
          hasAccount: true,
        },
      ],
      { banks: [cbe] },
    );

    expect(parsed).not.toBeNull();
    expect(parsed!.accountNumber).toBe("623");
    expect(parsed!.time).toBe(receivedAt.toISOString());
    expect(parsed!.reference).toBe(`1_${receivedAt.toISOString()}`);
  });

  it("merges category_ids via selectedCategoryIds and preserves manual ownership in duplicate detector", () => {
    const businessId = "11111111-1111-4111-8111-111111111111";
    const txOld = createTransaction({
      business_id: businessId,
      source_fingerprint: "fp-1",
      bank_id: 4,
      type: "DEBIT",
      amount: 2000,
      current_balance: 21244.48,
      account_number: "211",
      reference: "REF-OLD",
      category_id: "cat-1",
      category_ids: ["cat-1", "cat-2"],
      owner_account_number: "2940****211",
      owner_assignment_source: manualOwnerAssignment,
      transaction_at: "2026-11-20T10:00:00.000Z",
    });

    const txNew = createTransaction({
      business_id: businessId,
      source_fingerprint: "fp-2",
      bank_id: 4,
      type: "DEBIT",
      amount: 2000,
      current_balance: 21244.48,
      account_number: "211",
      reference: "REF-NEW",
      receiver: "Feysel Sied Ibrahim tele birr",
      service_charge: 5,
      vat: 0.75,
      category_id: "cat-3",
      category_ids: ["cat-3"],
      transaction_at: "2026-11-20T10:05:00.000Z",
    });

    const plans = buildExactAmountAndBalanceDeduplicationPlans({
      bankId: 4,
      type: "DEBIT",
      transactions: [txOld, txNew],
    });

    expect(plans).toHaveLength(1);
    expect(plans[0]!.keeper.reference).toBe("REF-OLD");
    expect(plans[0]!.mergedKeeper.owner_account_number).toBe("2940****211");
    expect(plans[0]!.mergedKeeper.owner_assignment_source).toBe(
      manualOwnerAssignment,
    );
    expect(plans[0]!.mergedKeeper.receiver).toBe("Feysel Sied Ibrahim tele birr");
    expect(selectedCategoryIds(plans[0]!.mergedKeeper)).toEqual([
      "cat-1",
      "cat-2",
      "cat-3",
    ]);
  });

  it("scopes Telebirr references with __totals_tb_leg_ marker and extracts link references", () => {
    const scopedDebit = scopeSmsReference({
      bankId: 6,
      reference: "TB12345",
      transactionType: "DEBIT",
      hasIdentity: true,
    });
    const scopedCredit = scopeSmsReference({
      bankId: 6,
      reference: "TB12345",
      transactionType: "CREDIT",
      hasIdentity: true,
    });

    expect(scopedDebit).toBe("TB12345__totals_tb_leg_debit");
    expect(scopedCredit).toBe("TB12345__totals_tb_leg_credit");
    expect(canonicalSmsReference({ bankId: 6, storedReference: scopedDebit })).toBe(
      "TB12345",
    );
    expect(
      extractReferenceFromLink(
        "https://receipts.dashenbanksc.com/receipt/C12LTWI2620800WH",
      ),
    ).toBe("C12LTWI2620800WH");
    expect(
      inferTransactionLink({ bankId: 6, reference: "TB12345" }),
    ).toBe("https://transactioninfo.ethiotelecom.et/receipt/TB12345");
  });

  it("caches compiled pattern regexes, logs PATTERN_REGEX_ERROR once per bad pattern, and continues matching", async () => {
    clearPatternRegexCacheForTests();
    resetDiagnosticsForTests();

    const cbe = createBank({
      id: 1,
      code: "CBE",
      name: "Commercial Bank Of Ethiopia",
      short_name: "CBE",
      sender_ids: ["CBE"],
      mask_pattern: 3,
      uniform_masking: true,
    });

    const patterns = [
      {
        bankId: 1,
        senderId: "CBE",
        regex: "(?<amount>[unclosed",
        type: "DEBIT" as const,
        description: "Broken regex pattern",
        refRequired: false,
        hasAccount: false,
      },
      {
        bankId: 1,
        senderId: "CBE",
        regex: "debited with ETB (?<amount>[\\d,.]+)",
        type: "DEBIT" as const,
        description: "Valid fallback pattern",
        refRequired: false,
        hasAccount: false,
      },
    ];

    const receivedAt = new Date("2026-11-20T09:00:00.000Z");
    const first = await extractTransactionDetails(
      "Your account was debited with ETB 250.00",
      "CBE",
      receivedAt,
      patterns,
      { banks: [cbe] },
    );
    const second = await extractTransactionDetails(
      "Your account was debited with ETB 350.00",
      "CBE",
      receivedAt,
      patterns,
      { banks: [cbe] },
    );

    expect(first?.amount).toBe(250);
    expect(second?.amount).toBe(350);

    const compileErrors = listDiagnostics().filter(
      (entry) => entry.code === "PATTERN_REGEX_ERROR",
    );
    expect(compileErrors).toHaveLength(1);
    expect(compileErrors[0]?.context).toEqual({
      bankId: 1,
      description: "Broken regex pattern",
    });
  });

  it("normalizes http/https URLs without relying on URL.canParse", () => {
    expect(normalizeHttpUrl(" https://receipts.cbe.et/tx/123). ")).toBe(
      "https://receipts.cbe.et/tx/123",
    );
    expect(normalizeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeHttpUrl("not a valid url")).toBeNull();
    expect(normalizeHttpUrl(null)).toBeNull();
  });
});
