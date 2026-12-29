import { createAccount } from "@/models/account";
import { addAccountFormSchema } from "@/models/account_form";
import { accountProvider$ } from "@/providers/account_provider";
import { transactionList$ } from "@/providers/transaction_provider";
import { clearAccounts, saveAccount } from "@/repositories/account_repository";
import { clearFailedParses } from "@/repositories/failed_parse_repository";
import { clearTransactions } from "@/repositories/transaction_repository";
import { clearTransactionSourceSms } from "@/repositories/transaction_source_sms_repository";
import { registerAccount } from "../account_registration_service";
import {
  clearDetectedBanksCache,
  detectUnregisteredBanks,
} from "../bank_detection_service";

describe("M2-02 Services: Bank Detection, Account Registration & Form Schema", () => {
  beforeEach(() => {
    clearTransactions();
    clearTransactionSourceSms();
    clearFailedParses();
    clearAccounts();
    clearDetectedBanksCache();
  });

  describe("addAccountFormSchema", () => {
    it("rejects blank accountNumber and accountHolderName", () => {
      const outcome = addAccountFormSchema.safeParse({
        bankId: 1,
        accountNumber: "   ",
        accountHolderName: "",
        syncPreviousSms: true,
      });

      expect(outcome.success).toBe(false);
      if (!outcome.success) {
        const paths = outcome.error.issues.map((i) => i.path[0]);
        expect(paths).toContain("accountNumber");
        expect(paths).toContain("accountHolderName");
      }
    });

    it("accepts valid form inputs and trims whitespace", () => {
      const outcome = addAccountFormSchema.safeParse({
        bankId: 1,
        accountNumber: " 1000181714623 ",
        accountHolderName: " Matusala Abrha ",
        syncPreviousSms: true,
      });

      expect(outcome.success).toBe(true);
      if (outcome.success) {
        expect(outcome.data.accountNumber).toBe("1000181714623");
        expect(outcome.data.accountHolderName).toBe("Matusala Abrha");
      }
    });
  });

  describe("detectUnregisteredBanks", () => {
    it("detects unconfigured supported banks from inbox SMS and extracts holder suggestions", async () => {
      // Register CBE (bankId 1) so it should be excluded from unregistered results
      saveAccount(
        createAccount({
          business_id: "00000000-0000-4000-8000-000000000001",
          branch_id: null,
          bank_id: 1,
          account_number_masked: "1***4623",
          account_match_key: "1000181714623",
          account_holder_name: "Matusala",
        }),
      );

      const fakeInboxReader = jest.fn(async () => [
        {
          id: "1",
          originatingAddress: "CBE",
          body: "Dear Matusala, your account 1***4623 has been credited.",
          timestamp: Date.now() - 1000,
        },
        {
          id: "2",
          originatingAddress: "DashenBank",
          body: "Dear Feysel, you have transferred ETB 2,000.00.",
          timestamp: Date.now() - 2000,
        },
        {
          id: "3",
          originatingAddress: "DashenBank",
          body: "Dear Feysel, your account 2940****211 was credited.",
          timestamp: Date.now() - 3000,
        },
        {
          id: "4",
          originatingAddress: "127",
          body: "Dear Matusala You have received ETB 450.00.",
          timestamp: Date.now() - 4000,
        },
      ]);

      const outcome = await detectUnregisteredBanks({
        forceRefresh: true,
        ports: { inboxReader: fakeInboxReader },
      });

      expect(outcome.permissionDenied).toBe(false);
      expect(outcome.errorMessage).toBeNull();
      const detected = outcome.detectedBanks;
      const bankIds = detected.map((d) => d.bank.id);
      expect(bankIds).not.toContain(1); // CBE already registered
      expect(bankIds).toContain(4); // Dashen
      expect(bankIds).toContain(6); // Telebirr

      const dashen = detected.find((d) => d.bank.id === 4)!;
      expect(dashen.messageCount).toBe(2);
      expect(dashen.accountHolderSuggestions).toContain("Feysel");
    });

    it("surfaces permissionDenied and errorMessage instead of masking inboxReader failures", async () => {
      const deniedResult = await detectUnregisteredBanks({
        forceRefresh: true,
        ports: {
          inboxReader: async () => {
            const err = new Error("READ_SMS permission not granted");
            (err as Error & { code?: string }).code =
              "ERR_SMS_PERMISSION_DENIED";
            throw err;
          },
        },
      });

      expect(deniedResult.detectedBanks).toEqual([]);
      expect(deniedResult.permissionDenied).toBe(true);
      expect(deniedResult.errorCode).toBe("PERMISSION_DENIED");
      expect(deniedResult.errorMessage).toContain("SMS permission");

      const queryErrResult = await detectUnregisteredBanks({
        forceRefresh: true,
        ports: {
          inboxReader: async () => {
            const err = new Error("SQLiteException: no such column: sub_id");
            (err as Error & { code?: string }).code = "ERR_SMS_QUERY_FAILED";
            throw err;
          },
        },
      });

      expect(queryErrResult.permissionDenied).toBe(false);
      expect(queryErrResult.errorCode).toBe("QUERY_FAILED");
      expect(queryErrResult.errorMessage).toContain("no such column: sub_id");
    });
  });

  describe("registerAccount", () => {
    it("persists a new account with default/SIM preferences, prevents duplicates, and syncs SMS history", async () => {
      const now = Date.now();
      const fakeInboxReader = jest.fn(async () => [
        {
          id: "101",
          originatingAddress: "CBE",
          body: "Dear Matusala Abrha Alemayoh You have received ETB 2,500.00 from account 1***8132 (Abubeker Demissise Shewanega) to your account 1***4623. Your current balance is ETB2,695.27. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxzIrFFkAajkLwkVD",
          timestamp: now - 5000,
          subscriptionId: 1,
        },
      ]);

      const first = await registerAccount({
        bankId: 1,
        accountNumber: "1000181714623",
        accountHolderName: "Matusala Abrha",
        isDefault: true,
        smsSubscriptionId: 1,
        syncPreviousSms: true,
        ports: { inboxReader: fakeInboxReader },
      });

      expect(first.status).toBe("created");
      expect(first.account).not.toBeNull();
      expect(first.account!.is_default).toBe(true);
      expect(first.account!.sms_subscription_id).toBe(1);

      if (first.syncPromise) {
        await first.syncPromise;
      }

      const stored = Object.values(accountProvider$.byId.peek()).filter(
        (a) => a.bank_id === 1,
      );
      expect(stored).toHaveLength(1);
      expect(transactionList$.get().length).toBeGreaterThanOrEqual(1);

      // Duplicate attempt
      const duplicate = await registerAccount({
        bankId: 1,
        accountNumber: "1000181714623",
        accountHolderName: "Matusala Abrha",
        syncPreviousSms: false,
      });
      expect(duplicate.status).toBe("duplicate");
      expect(duplicate.account).toBeNull();
    });
  });
});
