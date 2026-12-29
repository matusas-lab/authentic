import { CASH_CONSTANTS } from "../constants/cash_constants";
import type { Account } from "../models/account";
import type { Bank } from "../models/bank";
import type { Category } from "../models/category";
import { type Transaction, selectedCategoryIds } from "../models/transaction";
import { findOwnedAccountTransferMatches } from "../services/owned_account_transfer_service";

export interface SelfTransferContext {
  readonly selfTransferLabelByReference?: Readonly<Record<string, string>>;
  readonly categoriesById?: Readonly<Record<string, Category>>;
}

/**
 * Builds `"from self"` / `"to self"` labels for paired ATM-to-Cash-Wallet
 * transactions (`cash_atm_<bankRef>`).
 *
 * Mirrors Totals' `TransactionProvider._buildCashTransferLabels`.
 */
export function buildCashTransferLabels(
  transactions: readonly Transaction[],
): Record<string, string> {
  const labels: Record<string, string> = {};
  const byReference = new Map<string, Transaction>();

  for (const tx of transactions) {
    if (tx.reference) {
      byReference.set(tx.reference, tx);
    }
  }

  for (const tx of transactions) {
    if (tx.bank_id !== CASH_CONSTANTS.BANK_ID) continue;
    const reference = tx.reference;
    if (!reference || !reference.startsWith(CASH_CONSTANTS.ATM_REFERENCE_PREFIX)) {
      continue;
    }
    const linkedReference = reference.substring(
      CASH_CONSTANTS.ATM_REFERENCE_PREFIX.length,
    );
    if (!byReference.has(linkedReference)) continue;

    labels[reference] = "from self";
    labels[linkedReference] = "to self";
  }

  return labels;
}

/**
 * Builds the reference -> `"to self" | "from self"` map for all detected
 * owned-account transfers and ATM cash pairs.
 *
 * Mirrors Totals' `TransactionProvider._rebuildSelfTransferLabels`.
 */
export function buildSelfTransferLabelByReference(params: {
  transactions: readonly Transaction[];
  banks: readonly Bank[];
  accounts: readonly Account[];
}): Record<string, string> {
  const labels: Record<string, string> = {};
  const matches = findOwnedAccountTransferMatches({
    transactions: params.transactions,
    banks: params.banks,
    accounts: params.accounts,
  });

  for (const match of matches) {
    if (match.debitTransaction.reference) {
      labels[match.debitTransaction.reference] = "to self";
    }
    if (match.creditTransaction.reference) {
      labels[match.creditTransaction.reference] = "from self";
    }
  }

  return {
    ...labels,
    ...buildCashTransferLabels(params.transactions),
  };
}

function isManualSelfCategory(
  transaction: Transaction,
  categoriesById?: Readonly<Record<string, Category>>,
): boolean {
  if (!categoriesById) return false;
  return selectedCategoryIds(transaction).some((id) => {
    const category = categoriesById[id];
    return category != null && category.name.trim().toLowerCase() === "self";
  });
}

/**
 * Returns `true` when `transaction` is a self-transfer via `INTERNAL_TRANSFER`
 * flow_type, detected owned-account/ATM pairing, or manual `"Self"` category.
 *
 * Mirrors Totals' `TransactionProvider._isSelfTransfer`.
 */
export function isSelfTransferTransaction(
  transaction: Transaction,
  context: SelfTransferContext = {},
): boolean {
  if (transaction.flow_type === "INTERNAL_TRANSFER") {
    return true;
  }
  const ref = transaction.reference?.trim();
  if (
    ref &&
    context.selfTransferLabelByReference &&
    Object.prototype.hasOwnProperty.call(
      context.selfTransferLabelByReference,
      ref,
    )
  ) {
    return true;
  }
  return isManualSelfCategory(transaction, context.categoriesById);
}

/**
 * Returns `"to self"` / `"from self"` for a self-transfer transaction, or `null`.
 *
 * Mirrors Totals' `TransactionProvider.getSelfTransferLabel`.
 */
export function getSelfTransferLabel(
  transaction: Transaction,
  context: SelfTransferContext = {},
): string | null {
  const ref = transaction.reference?.trim();
  if (ref && context.selfTransferLabelByReference) {
    const existing = context.selfTransferLabelByReference[ref];
    if (existing != null) return existing;
  }
  if (
    transaction.flow_type === "INTERNAL_TRANSFER" ||
    isManualSelfCategory(transaction, context.categoriesById)
  ) {
    return transaction.type === "CREDIT" ? "from self" : "to self";
  }
  return null;
}
