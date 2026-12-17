import { accountList$ } from "../providers/account_provider";
import { transactionList$ } from "../providers/transaction_provider";
import {
  accountsOverviewSummary$,
  bankSummaries$,
} from "../providers/transaction_selectors";
import { getTransactionSourceSmsByReference } from "../repositories/transaction_source_sms_repository";
import { getBankShortLabel } from "./formatters";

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
