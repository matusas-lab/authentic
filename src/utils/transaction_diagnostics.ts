import { accountList$ } from "../providers/account_provider";
import { activeBusiness$ } from "../providers/business_provider";
import { failedParseList$ } from "../providers/failed_parse_provider";
import { transactionList$ } from "../providers/transaction_provider";
import {
  accountsOverviewSummary$,
  bankSummaries$,
} from "../providers/transaction_selectors";
import { remoteSyncStatus$ } from "../repositories/supabase_remote_plugin";
import { getTransactionSourceSmsByReference } from "../repositories/transaction_source_sms_repository";
import { catalogSyncStatus$ } from "../providers/catalog_sync_provider";
import { formatDeviceDiagnosticReport } from "./device_diagnostics";
import { getBankShortLabel } from "./formatters";

/**
 * Safe non-PII ledger summary available in both debug and release builds
 * for on-device diagnostic export (no raw SMS bodies included).
 */
export function buildLedgerDiagnosticSummary(): string[] {
  const business = activeBusiness$.peek();
  const accounts = accountList$.peek();
  const transactions = transactionList$.peek();
  const failedParses = failedParseList$.peek();
  const overview = accountsOverviewSummary$.peek();
  const remoteSync = remoteSyncStatus$.peek();
  const catalogSync = catalogSyncStatus$.peek();

  return [
    `  Business: ${business?.id ?? "none"} (${business?.name ?? "unset"})`,
    `  Banks: ${overview.bankCount} | Accounts: ${accounts.length} | Transactions: ${transactions.length} | Failed Parsings: ${failedParses.length}`,
    `  Remote Sync: ${remoteSync.status}${remoteSync.lastError ? ` (${remoteSync.lastError})` : ""}`,
    `  Catalog Sync: ${catalogSync.status}${catalogSync.lastError ? ` (${catalogSync.lastError})` : ""}`,
  ];
}

export function buildFullDeviceDiagnosticReport(): string {
  return formatDeviceDiagnosticReport({
    ledgerSummaryLines: buildLedgerDiagnosticSummary(),
  });
}

export function logTransactionProviderDiagnostics(): void {
  if (!__DEV__) return;
  const accounts = accountList$.peek();
  const transactions = transactionList$.peek();
  const summaries = bankSummaries$.peek();
  const overview = accountsOverviewSummary$.peek();

  console.log(
    `debug: AccountsOverview banks=${overview.bankCount} accounts=${overview.accountCount} transactions=${overview.transactionCount} totalBalance=${overview.totalBalance.toFixed(2)}`,
  );

  for (const summary of summaries) {
    const bankLabel = getBankShortLabel(summary.bankId);
    const bankAccounts = accounts.filter((a) => a.bank_id === summary.bankId);
    const bankTxs = transactions.filter((tx) => tx.bank_id === summary.bankId);
    console.log(
      `debug: BankSummary[${bankLabel} (${summary.bankId})] accounts=${summary.accountCount} balance=${summary.totalBalance.toFixed(2)} tx=${bankTxs.length}`,
    );
    for (const acc of bankAccounts) {
      console.log(
        `debug: Account ${acc.account_number_masked} match_key=${acc.account_match_key} (${acc.account_holder_name}) stored_balance=${acc.balance}`,
      );
    }
    for (const tx of bankTxs) {
      console.log(
        `debug: Txn ${tx.reference ?? tx.id} (${tx.type ?? "?"} ${tx.amount}) balance_after=${tx.current_balance ?? "null"} time=${tx.transaction_at ?? tx.captured_at} parsed_account=${tx.account_number ?? "none"} matched_owner=${tx.owner_account_number ?? "unmatched"} account_id=${tx.account_id ?? "null"} source=${tx.owner_assignment_source ?? "none"}`,
      );
      const sourceSms = tx.reference
        ? getTransactionSourceSmsByReference(tx.reference)
        : null;
      if (sourceSms) {
        console.log(
          `debug: TxnSMS[${tx.reference}] sender=${sourceSms.sender_address ?? "unknown"} received_at=${sourceSms.received_at ?? "null"} body=${JSON.stringify(sourceSms.body)}`,
        );
      }
    }
  }
}
