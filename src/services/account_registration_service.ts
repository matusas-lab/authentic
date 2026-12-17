import { type Account, createAccount } from "../models/account";
import { formatMaskedAccountNumber } from "../models/account_form";
import type { Bank } from "../models/bank";
import {
  accountExists,
  bindSmsSubscription,
  saveAccount,
  setDefaultAccount,
} from "../repositories/account_repository";
import {
  getActiveBranch,
  getActiveBusiness,
  initializeDefaultBusinessContext,
} from "../repositories/business_repository";
import {
  type AccountTransactionReparseResult,
  reparseAccountTransactions,
} from "./account_transaction_reparse_service";
import { getBanks } from "./bank_config_service";
import { clearDetectedBanksCache } from "./bank_detection_service";
import type { SmsIngestionPorts } from "./sms_service";

export interface RegisterAccountParams {
  readonly bankId: number;
  readonly accountNumber: string;
  readonly accountHolderName: string;
  readonly isDefault?: boolean;
  readonly smsSubscriptionId?: number | null;
  readonly syncPreviousSms?: boolean;
  readonly ports?: SmsIngestionPorts;
}

export interface RegisterAccountResult {
  readonly status: "created" | "duplicate";
  readonly account: Account | null;
  readonly syncPromise?: Promise<AccountTransactionReparseResult>;
}

export async function registerAccount(
  params: RegisterAccountParams,
): Promise<RegisterAccountResult> {
  const trimmedNumber = params.accountNumber.trim();
  const trimmedHolder = params.accountHolderName.trim();
  const banks = await (params.ports?.config?.getBanks ?? getBanks)({
    allowRemoteFetch: false,
  });

  if (accountExists(trimmedNumber, params.bankId, banks)) {
    return { status: "duplicate", account: null };
  }

  const ctx =
    getActiveBusiness() && getActiveBranch()
      ? { business: getActiveBusiness()!, branch: getActiveBranch()! }
      : initializeDefaultBusinessContext();

  const bank = banks.find((b: Bank) => b.id === params.bankId) ?? null;
  const maskedNumber = formatMaskedAccountNumber(trimmedNumber, bank);

  const saved = saveAccount(
    createAccount({
      business_id: ctx.business.id,
      branch_id: ctx.branch.id,
      bank_id: params.bankId,
      account_number_masked: maskedNumber,
      account_match_key: trimmedNumber,
      account_holder_name: trimmedHolder,
      balance: 0,
      settled_balance: 0,
      pending_credit: 0,
      is_default: params.isDefault ?? false,
      sms_subscription_id: params.smsSubscriptionId ?? null,
    }),
  );

  if (params.isDefault === true && !saved.is_default) {
    setDefaultAccount({
      accountId: saved.id,
      bankId: saved.bank_id,
      businessId: saved.business_id,
      branchId: saved.branch_id,
    });
  }

  if (
    params.smsSubscriptionId != null &&
    saved.sms_subscription_id !== params.smsSubscriptionId
  ) {
    bindSmsSubscription({
      accountId: saved.id,
      bankId: saved.bank_id,
      subscriptionId: params.smsSubscriptionId,
      businessId: saved.business_id,
      branchId: saved.branch_id,
    });
  }

  clearDetectedBanksCache();

  const shouldSync = params.syncPreviousSms ?? true;
  if (!shouldSync) {
    return { status: "created", account: saved };
  }

  const syncPromise = reparseAccountTransactions({
    bankId: saved.bank_id,
    accountNumber: saved.account_number_masked,
    refreshExistingTransactions: true,
    importMissedTransactions: true,
    applyAutoCategorization: true,
    ports: params.ports,
  });

  return {
    status: "created",
    account: saved,
    syncPromise,
  };
}
