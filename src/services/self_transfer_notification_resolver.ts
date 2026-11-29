/**
 * Self-Transfer Notification Resolver
 *
 * Functional TypeScript 1:1 port of Totals' `app/lib/services/self_transfer_notification_resolver.dart`.
 */

import { CASH_CONSTANTS } from "../constants/cash_constants";
import type { Tables } from "../lib/supabase/database.types";
import type { Account } from "../models/account";
import type { Bank } from "../models/bank";
import { type Transaction, selectedCategoryIds } from "../models/transaction";
import { findOwnedAccountTransferMatches } from "./owned_account_transfer_service";

export type CategoryLike = Pick<Tables<"categories">, "id" | "name">;

function cashTransferPair(
  transaction: Transaction,
  transactions: readonly Transaction[],
): Transaction[] {
  const reference = transaction.reference?.trim() ?? "";
  if (!reference) return [];

  let linkedReference: string;
  if (transaction.bank_id === CASH_CONSTANTS.BANK_ID) {
    if (!reference.startsWith(CASH_CONSTANTS.ATM_REFERENCE_PREFIX)) {
      return [];
    }
    linkedReference = reference.substring(
      CASH_CONSTANTS.ATM_REFERENCE_PREFIX.length,
    );
  } else {
    linkedReference = `${CASH_CONSTANTS.ATM_REFERENCE_PREFIX}${reference}`;
  }

  const linkedTransaction = transactions.find((candidate) => {
    const isExpectedCashSide =
      transaction.bank_id === CASH_CONSTANTS.BANK_ID
        ? candidate.bank_id !== CASH_CONSTANTS.BANK_ID
        : candidate.bank_id === CASH_CONSTANTS.BANK_ID;
    return candidate.reference === linkedReference && isExpectedCashSide;
  });

  if (!linkedTransaction) return [];
  return [transaction, linkedTransaction];
}

/**
 * Finds transactions whose notifications should be withdrawn because they
 * represent movement between the user's own accounts.
 */
export function transactionsToSuppress({
  transaction,
  transactions,
  banks,
  accounts,
  categories,
}: {
  transaction: Transaction;
  transactions: readonly Transaction[];
  banks: readonly Bank[];
  accounts: readonly Account[];
  categories: readonly CategoryLike[];
}): Transaction[] {
  const reference = transaction.reference?.trim() ?? "";
  if (!reference) return [];

  const matches = findOwnedAccountTransferMatches({
    transactions,
    banks,
    accounts,
  });

  for (const match of matches) {
    if (
      match.debitTransaction.reference === reference ||
      match.creditTransaction.reference === reference
    ) {
      return [match.debitTransaction, match.creditTransaction];
    }
  }

  const cashPair = cashTransferPair(transaction, transactions);
  if (cashPair.length > 0) return cashPair;

  const selfCategoryIds = new Set<string>(
    categories
      .filter((category) => category.name.trim().toLowerCase() === "self")
      .map((category) => category.id),
  );
  if (
    selfCategoryIds.size > 0 &&
    selectedCategoryIds(transaction).some((id) => selfCategoryIds.has(id))
  ) {
    return [transaction];
  }

  return [];
}

