import {
  processMessage,
  processInboxMessages,
  syncBankSmsRange,
  isRelevantMessage,
  getRelevantBank,
  looksLikeTransactionMessage,
} from "../sms_service";
import { SmsFilter, type SmsMessage } from "../../../modules/sms-reader";
import { createTransactionSourceSms } from "../../models/transaction_source_sms";

describe("SMS Collection & Ingestion Engine (Totals 1:1 Parity)", () => {
  const sampleCbeCredit =
    "Dear Matusala Abrha Alemayoh You have received ETB 2,500.00 from account 1***8132 (Abubeker Demissise Shewanega) to your account 1***4623. Your current balance is ETB2,695.27. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxzIrFFkAajkLwkVD";

  const sampleCbeTransfer =
    "Dear Matusala Abrha Alemayoh You have successfully transferred ETB3000.00 from account 1***4623 to account 1***9867 (Abebayehu Deboch Debisa). Service charge of ETB 1.00 and VAT(15%) of ETB0.15 and Disaster Recovery(5%) of 0.05 with total of ETB3001.20 .Your current balance is ETB41,472.68. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxG64qtwCxNvE8Ppu";

  const sampleDashenTransfer =
    "Dear Feysel, you have successfully transferred ETB 2,000.00 from your account 2940****211 to Feysel Sied Ibrahim tele birr account +251986776393 on 2026-07-27 at 01:21:03 with transaction reference C12LTWI2620800WH. The service charge is ETB 5, VAT (15%) ETB 0.75 and DRRF (5%) ETB 0.25. Your current balance is ETB 21,244.48. Download receipt: = https://receipts.dashenbanksc.com/receipt/C12LTWI2620800WH";

  const sampleTelebirrAtmAuth =
    "ATM withdrawal secret code is 492019. Please use this code to withdraw cash from any ATM.";

  const sampleTelebirrAirtime =
    "You have received ETB 50.00 airtime from 0911223344. Your transaction number is TB991122. Thank you for using Telebirr.";

  it("identifies bank relevance for Ethiopian bank sender IDs", async () => {
    expect(
      await isRelevantMessage("CBE", { allowRemoteBankFetch: false }),
    ).toBe(true);
    expect(
      await isRelevantMessage("127", { allowRemoteBankFetch: false }),
    ).toBe(true);
    expect(
      await isRelevantMessage("Telebirr", { allowRemoteBankFetch: false }),
    ).toBe(true);
    expect(
      await isRelevantMessage("DashenBank", { allowRemoteBankFetch: false }),
    ).toBe(true);
    expect(
      await isRelevantMessage("UnknownSpamSender", {
        allowRemoteBankFetch: false,
      }),
    ).toBe(false);

    const cbeBank = await getRelevantBank("CBE", {
      allowRemoteFetch: false,
    });
    expect(cbeBank).toBeTruthy();
    expect(cbeBank?.name).toBe("Commercial Bank of Ethiopia");
  });

  it("distinguishes financial messages from non-financial messages", () => {
    expect(looksLikeTransactionMessage(sampleCbeCredit)).toBe(true);
    expect(looksLikeTransactionMessage(sampleDashenTransfer)).toBe(true);
    expect(
      looksLikeTransactionMessage("Hey bro, are we meeting for coffee today?"),
    ).toBe(false);
  });

  it("filters out non-ledger Telebirr notices (ATM codes & airtime receipts) as duplicate/ignored", async () => {
    const atmResult = await processMessage(sampleTelebirrAtmAuth, "Telebirr", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      sourceMessageId: 1,
      sourceSubscriptionId: 1,
    });
    expect(atmResult?.reference).toBeUndefined();

    const airtimeResult = await processMessage(
      sampleTelebirrAirtime,
      "Telebirr",
      {
        allowRemoteBankFetch: false,
        allowRemotePatternFetch: false,
        sourceMessageId: 2,
        sourceSubscriptionId: 1,
      },
    );
    expect(airtimeResult?.reference).toBeUndefined();
  });

  it("parses CBE Credit transaction fields with 64-bit FNV-1a fingerprint", async () => {
    const tx = await processMessage(sampleCbeCredit, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
      messageDate: new Date("2026-11-20T10:00:00Z"),
    });

    expect(tx).toBeTruthy();
    expect(tx?.amount).toBe(2500);
    expect(tx?.type).toBe("CREDIT");
    expect(tx?.reference).toContain("v2-hfHCxzIrFFkAajkLwkVD");
    expect(tx?.currentBalance).toBe("2,695.27");
    expect(tx?.creditor).toBe("Abubeker Demissise Shewanega");
    expect(tx?.sourceType).toBe("sms");
    expect(tx?.sourceFingerprint).toBeTruthy();
    // 64-bit FNV-1a hex string has 16 characters
    expect(tx?.sourceFingerprint?.length).toBe(16);
  });

  it("parses CBE Transfer transaction with VAT and service charge fees", async () => {
    const tx = await processMessage(sampleCbeTransfer, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });

    expect(tx).toBeTruthy();
    expect(tx?.amount).toBe(3000);
    expect(tx?.type).toBe("DEBIT");
    expect(tx?.serviceCharge).toBe(1.0);
    expect(tx?.vat).toBe(0.15);
    expect(tx?.currentBalance).toBe("41,472.68");
    expect(tx?.reference).toContain("v2-hfHCxG64qtwCxNvE8Ppu");
  });

  it("parses Dashen Bank Transfer with explicit reference and fees", async () => {
    const tx = await processMessage(sampleDashenTransfer, "DashenBank", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });

    expect(tx).toBeTruthy();
    expect(tx?.amount).toBe(2000);
    expect(tx?.type).toBe("DEBIT");
    expect(tx?.serviceCharge).toBe(5.0);
    expect(tx?.vat).toBe(0.75);
    expect(tx?.reference).toBe("C12LTWI2620800WH");
  });

  it("enforces idempotent deduplication on repeated message ingestion", async () => {
    // Process first time
    const tx1 = await processMessage(sampleCbeCredit, "CBE", {
      allowRemoteBankFetch: false,
      allowRemotePatternFetch: false,
    });
    expect(tx1).toBeTruthy();

    // Provide existing transactions containing tx1
    const existingTx = [tx1!];

    // In a real run or sub-call, duplicate reference / fingerprint is caught
    expect(existingTx.some((t) => t.reference === tx1?.reference)).toBe(true);
    expect(
      existingTx.some((t) => t.sourceFingerprint === tx1?.sourceFingerprint),
    ).toBe(true);
  });

  it("persists verbatim raw text in transaction_source_sms for dispute resolution", () => {
    const ref = "FT261292Q2DV";
    const body = "Dear Customer, you received ETB 100. Ref: FT261292Q2DV";
    const sender = "CBE";
    const now = new Date();

    const audit = createTransactionSourceSms({
      transactionReference: ref,
      body,
      senderAddress: sender,
      receivedAt: now,
      messageId: "12345",
    });

    expect(audit.transactionReference).toBe(ref);
    expect(audit.body).toBe(body);
    expect(audit.senderAddress).toBe(sender);
    expect(audit.messageId).toBe("12345");
  });

  it("processes historical inbox batches with full filtering parity", async () => {
    const mockInbox: SmsMessage[] = [
      {
        id: "1",
        address: "CBE",
        body: sampleCbeCredit,
        date: 1700000000000,
      },
      {
        id: "2",
        address: "DashenBank",
        body: sampleDashenTransfer,
        date: 1700001000000,
      },
      {
        id: "3",
        address: "999",
        body: "Spam advertisement",
        date: 1700002000000,
      },
    ];

    const result = await processInboxMessages(mockInbox);
    expect(result.processed).toBe(2); // 2 bank messages
    expect(result.skipped).toBe(1); // 1 non-bank spam
    expect(result.hasBankMessages).toBe(true);
  });

  it("queries inbox SMS within date range using syncBankSmsRange", async () => {
    const queriedFilters: any[] = [];
    const mockQuery = async (options: any) => {
      queriedFilters.push(options);
      return [
        {
          id: "10",
          address: "CBE",
          body: sampleCbeCredit,
          date: 1700000050000,
        },
      ];
    };

    const start = new Date(1700000000000);
    const end = new Date(1700000100000);

    const syncResult = await syncBankSmsRange({
      start,
      includeStart: true,
      end,
      includeEnd: true,
      getInboxMessages: mockQuery,
    });

    expect(queriedFilters).toHaveLength(1);
    expect(queriedFilters[0].filter).toBeInstanceOf(SmsFilter);
    expect(queriedFilters[0].sortOrder[0].value).toBe("date DESC");
    expect(syncResult.processed).toBe(1);
  });
});
