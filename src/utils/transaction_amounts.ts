/**
 * Transaction Amount Helpers
 * 1:1 Functional TypeScript parity with `app/lib/utils/transaction_amounts.dart`.
 */

import type { Transaction } from "../models/transaction";

function nonNegative(value: number | null | undefined): number {
  if (value == null || !Number.isFinite(value) || value <= 0) return 0;
  return value;
}

function principalAmount(transaction: Pick<Transaction, "amount">): number {
  const amount = Math.abs(transaction.amount);
  return Number.isFinite(amount) ? amount : 0;
}

export function transactionFeeAmount(
  transaction: Pick<Transaction, "service_charge" | "vat" | "disaster_recovery">,
): number {
  return (
    nonNegative(transaction.service_charge) +
    nonNegative(transaction.vat) +
    nonNegative(transaction.disaster_recovery)
  );
}

export function transactionDebitOutflow(
  transaction: Pick<
    Transaction,
    "type" | "amount" | "total_amount" | "service_charge" | "vat" | "disaster_recovery"
  >,
): number {
  if ((transaction.type ?? "").toUpperCase() !== "DEBIT") return 0;
  const totalAmount = nonNegative(transaction.total_amount);
  if (totalAmount > 0) return totalAmount;
  return principalAmount(transaction) + transactionFeeAmount(transaction);
}

export function transactionIncomeAmount(
  transaction: Pick<Transaction, "type" | "amount">,
  {
    isSelfTransfer,
    excludeFromIncome = false,
  }: { isSelfTransfer: boolean; excludeFromIncome?: boolean },
): number {
  if (
    (transaction.type ?? "").toUpperCase() !== "CREDIT" ||
    isSelfTransfer ||
    excludeFromIncome
  ) {
    return 0;
  }
  return principalAmount(transaction);
}

export function transactionExpenseAmount(
  transaction: Pick<
    Transaction,
    "type" | "amount" | "service_charge" | "vat" | "disaster_recovery"
  >,
  { isSelfTransfer }: { isSelfTransfer: boolean },
): number {
  if ((transaction.type ?? "").toUpperCase() !== "DEBIT") return 0;
  const principal = isSelfTransfer ? 0 : principalAmount(transaction);
  return principal + transactionFeeAmount(transaction);
}

export function transactionBalanceDelta(
  transaction: Pick<
    Transaction,
    "type" | "amount" | "total_amount" | "service_charge" | "vat" | "disaster_recovery"
  >,
): number {
  const txType = (transaction.type ?? "").toUpperCase();
  if (txType === "CREDIT") {
    return principalAmount(transaction);
  }
  if (txType === "DEBIT") {
    return -transactionDebitOutflow(transaction);
  }
  return 0;
}
