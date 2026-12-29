import { createAccount } from "../../models/account";
import { createBank } from "../../models/bank";
import { DEFAULT_PREAUTH_MAIN_BRANCH_ID } from "../../models/branch";
import { DEFAULT_PREAUTH_BUSINESS_ID } from "../../models/business";
import {
  automaticOwnerAssignment,
  createTransaction,
} from "../../models/transaction";
import {
  accountHolderNameFromGreeting,
  accountHolderNamesMatch,
  accountNumbersMatch,
  canonicalAccountHolderName,
  canonicalAccountNumber,
  classifyUnmatchedBankSms,
  hasUnmatchedSpecificAccountGreeting,
  registeredAccountNumbersMatch,
  resolveAccountOwnership,
  resolveSmsOwnership,
  resolveSmsOwnershipWithSource,
  resolveTransactionOwnership,
  suggestedAccountHolderNameFromSms,
  transactionBelongsToAccount,
} from "../account_identity";

describe("account_identity (Totals parity)", () => {
  const businessId = DEFAULT_PREAUTH_BUSINESS_ID;
  const branchId = DEFAULT_PREAUTH_MAIN_BRANCH_ID;

  const cbe = createBank({
    id: 1,
    code: "CBE",
    name: "Commercial Bank Of Ethiopia",
    short_name: "CBE",
    sender_ids: ["CBE"],
    mask_pattern: 3,
    uniform_masking: true,
    sim_based: false,
  });

  const dashen = createBank({
    id: 4,
    code: "DASHEN",
    name: "Dashen Bank",
    short_name: "Dashen",
    sender_ids: ["DashenBank"],
    mask_pattern: 3,
    uniform_masking: true,
    sim_based: false,
  });

  const telebirr = createBank({
    id: 6,
    code: "TELEBIRR",
    name: "Telebirr",
    short_name: "Telebirr",
    sender_ids: ["127", "Telebirr"],
    mask_pattern: 0,
    uniform_masking: false,
    sim_based: true,
  });

  it("canonicalizes Ethiopian phone numbers for sim_based banks and alphanumeric IDs for regular banks", () => {
    expect(canonicalAccountNumber(telebirr, "0911223344")).toBe("0911223344");
    expect(canonicalAccountNumber(telebirr, "911223344")).toBe("0911223344");
    expect(canonicalAccountNumber(telebirr, "711223344")).toBe("0711223344");
    expect(canonicalAccountNumber(telebirr, "251911223344")).toBe("0911223344");
    expect(canonicalAccountNumber(telebirr, "+251911223344")).toBe(
      "0911223344",
    );
    expect(canonicalAccountNumber(telebirr, "00251911223344")).toBe(
      "0911223344",
    );
    expect(canonicalAccountNumber(telebirr, "  +251 911-223-344 ")).toBe(
      "0911223344",
    );
    expect(canonicalAccountNumber(telebirr, "   ")).toBeNull();

    expect(canonicalAccountNumber(cbe, " 1000-1234-4623 ")).toBe(
      "100012344623",
    );
    expect(canonicalAccountNumber(cbe, "1****4623")).toBe("14623");
    expect(canonicalAccountNumber(cbe, null)).toBeNull();
  });

  it("canonicalizes and matches account holder names case-insensitively", () => {
    expect(canonicalAccountHolderName("  Matusala   Abrha  ")).toBe(
      "matusala abrha",
    );
    expect(canonicalAccountHolderName("  ")).toBeNull();
    expect(accountHolderNamesMatch("Matusala Abrha", "matusala  abrha")).toBe(
      true,
    );
    expect(accountHolderNamesMatch("Matusala", "Abebe")).toBe(false);
  });

  it("matches masked account numbers across wildcard formats and uniform suffix fallback", () => {
    expect(accountNumbersMatch(cbe, "1***4623", "1000123454623")).toBe(true);
    expect(accountNumbersMatch(cbe, "1****4623", "1***4623")).toBe(true);
    expect(accountNumbersMatch(dashen, "5107*****4011", "5107********1")).toBe(
      true,
    );
    expect(accountNumbersMatch(dashen, "2940****211", "29409999211")).toBe(
      true,
    );
    expect(accountNumbersMatch(cbe, "1***4623", "1***9999")).toBe(false);

    expect(accountNumbersMatch(telebirr, "+251911223344", "0911223344")).toBe(
      true,
    );
    expect(accountNumbersMatch(telebirr, "0911223344", "0922334455")).toBe(
      false,
    );

    // registeredAccountNumbersMatch does not fall back to suffix matching
    expect(
      registeredAccountNumbersMatch(cbe, "1000123454623", "1000999954623"),
    ).toBe(false);
    expect(
      registeredAccountNumbersMatch(telebirr, "+251911223344", "0911223344"),
    ).toBe(true);
  });

  it("extracts greeting owner names, suggestions, and detects unmatched specific greetings", () => {
    const accounts = [
      createAccount({
        business_id: businessId,
        branch_id: branchId,
        bank_id: 1,
        account_number_masked: "1***4623",
        account_match_key: "1000123454623",
        account_holder_name: "Matusala Abrha",
      }),
    ];

    expect(
      accountHolderNameFromGreeting(
        "Dear Matusala Abrha Alemayoh, you received ETB 500.",
        accounts,
      ),
    ).toBe("Matusala Abrha");
    expect(
      accountHolderNameFromGreeting(
        "Dear Matusala, you received ETB 500.",
        accounts,
      ),
    ).toBe("Matusala Abrha");
    expect(
      accountHolderNameFromGreeting(
        "Dear Valued Customer, you received ETB 500.",
        accounts,
      ),
    ).toBeNull();

    expect(
      suggestedAccountHolderNameFromSms(
        "Dear Feysel Sied, you have received ETB 200.",
      ),
    ).toBe("Feysel Sied");
    expect(
      suggestedAccountHolderNameFromSms(
        "Dear Customer, your account was credited.",
      ),
    ).toBeNull();

    expect(
      hasUnmatchedSpecificAccountGreeting(
        "Dear Kidist, you sent ETB 500 to Matusala.",
        accounts,
      ),
    ).toBe(true);
    expect(
      hasUnmatchedSpecificAccountGreeting(
        "Dear Customer, you sent ETB 500.",
        accounts,
      ),
    ).toBe(false);
  });

  it("resolves ownership with greeting > SIM > masked number > single default fallback and enforces vetoes", () => {
    const accPrimary = createAccount({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 1,
      account_number_masked: "1***4623",
      account_match_key: "1000123454623",
      account_holder_name: "Matusala Abrha",
      is_default: true,
      sms_subscription_id: 1,
    });
    const accSecondary = createAccount({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 1,
      account_number_masked: "1***9867",
      account_match_key: "1000999999867",
      account_holder_name: "Abebe Kebede",
      is_default: false,
      sms_subscription_id: 2,
    });

    // Unmatched specific greeting vetoes SIM/number/default fallback
    expect(
      resolveSmsOwnership({
        bank: cbe,
        accounts: [accPrimary, accSecondary],
        messageBody:
          "Dear Kidist, you have received ETB 100 to your account 1***4623.",
        parsedAccountNumber: "623",
        sourceSubscriptionId: 1,
      }),
    ).toBeNull();

    // Contextual "your account" overrides counterparty number and vetoes if unmatched
    const contextualMatch = resolveSmsOwnershipWithSource({
      bank: cbe,
      accounts: [accPrimary, accSecondary],
      messageBody:
        "Dear Customer, you received ETB 500 from account 1***4623 to your account 1***9867.",
      parsedAccountNumber: "623",
      sourceSubscriptionId: 1,
    });
    expect(contextualMatch?.account.id).toBe(accSecondary.id);
    expect(contextualMatch?.assignmentSource).toBe(automaticOwnerAssignment);

    expect(
      resolveSmsOwnership({
        bank: cbe,
        accounts: [accPrimary, accSecondary],
        messageBody:
          "Dear Customer, you received ETB 500 to your account 1***0000.",
        parsedAccountNumber: "623",
        sourceSubscriptionId: 1,
      }),
    ).toBeNull();

    // For sim_based banks, counterparty parsedAccountNumber is ignored; SIM subscription wins
    const tbAcc1 = createAccount({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 6,
      account_number_masked: "0911223344",
      account_match_key: "0911223344",
      account_holder_name: "Matusala",
      sms_subscription_id: 1,
      is_default: true,
    });
    const tbAcc2 = createAccount({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 6,
      account_number_masked: "0922334455",
      account_match_key: "0922334455",
      account_holder_name: "Store Wallet",
      sms_subscription_id: 2,
      is_default: false,
    });

    const tbSimMatch = resolveSmsOwnershipWithSource({
      bank: telebirr,
      accounts: [tbAcc1, tbAcc2],
      messageBody:
        "Dear Customer, you have received ETB 450.00 from Abebe (0911223344).",
      parsedAccountNumber: "0911223344",
      sourceSubscriptionId: 2,
    });
    expect(tbSimMatch?.account.id).toBe(tbAcc2.id);
    expect(tbSimMatch?.assignmentSource).toBe(automaticOwnerAssignment);

    // ADR 0007: Generic SMS with no number and no matching SIM does NOT silently fall back to is_default
    const defaultMatch = resolveSmsOwnershipWithSource({
      bank: cbe,
      accounts: [accPrimary, accSecondary],
      messageBody: "Dear Customer, your account has been credited ETB 200.",
      parsedAccountNumber: null,
      sourceSubscriptionId: null,
    });
    expect(defaultMatch).toBeNull();

    expect(
      classifyUnmatchedBankSms({
        bank: cbe,
        accounts: [accPrimary, accSecondary],
        messageBody: "Dear Customer, your account has been credited ETB 200.",
        parsedAccountNumber: null,
      }),
    ).toBe("missing_account_number");

    expect(
      classifyUnmatchedBankSms({
        bank: cbe,
        accounts: [accPrimary, accSecondary],
        messageBody:
          "Dear Carter Abrha Alemayoh You have received(Test) ETB 2,500.00 from account 1***8132 (Petros Abrha Alemayoh) to your account. Your current balance is ETB2,695.27. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxzIrFFkAajkLwhw23",
        parsedAccountNumber: null,
      }),
    ).toBe("missing_account_number");

    expect(
      classifyUnmatchedBankSms({
        bank: cbe,
        accounts: [accPrimary, accSecondary],
        messageBody:
          "Dear Customer, your Account 1****9999 has been credited ETB 200.",
        parsedAccountNumber: "1****9999",
      }),
    ).toBe("explicit_mismatch");
  });

  it("resolves transaction ownership via owner_account_number or SIM fallback", () => {
    const acc1 = createAccount({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 6,
      account_number_masked: "0911223344",
      account_match_key: "+251911223344",
      account_holder_name: "Matusala",
      sms_subscription_id: 1,
    });
    const acc2 = createAccount({
      business_id: businessId,
      branch_id: branchId,
      bank_id: 6,
      account_number_masked: "0922334455",
      account_match_key: "0922334455",
      account_holder_name: "Cashier",
      sms_subscription_id: 2,
    });

    const tx = createTransaction({
      business_id: businessId,
      bank_id: 6,
      amount: 100,
      source_fingerprint: "fp-tb-1",
      owner_account_number: "0911223344",
      account_number: "0922334455",
    });

    expect(
      resolveTransactionOwnership({
        transaction: tx,
        bank: telebirr,
        accounts: [acc1, acc2],
      })?.id,
    ).toBe(acc1.id);
    expect(
      transactionBelongsToAccount({
        transaction: tx,
        account: acc1,
        bank: telebirr,
        accounts: [acc1, acc2],
      }),
    ).toBe(true);
    expect(
      transactionBelongsToAccount({
        transaction: tx,
        account: acc2,
        bank: telebirr,
        accounts: [acc1, acc2],
      }),
    ).toBe(false);

    const txBySim = createTransaction({
      business_id: businessId,
      bank_id: 6,
      amount: 100,
      source_fingerprint: "fp-tb-2",
      source_subscription_id: 2,
    });
    expect(
      resolveAccountOwnership({
        bank: telebirr,
        accounts: [acc1, acc2],
        sourceSubscriptionId: txBySim.source_subscription_id,
      })?.id,
    ).toBe(acc2.id);
  });
});

