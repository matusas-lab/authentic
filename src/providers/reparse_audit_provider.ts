import { observable } from "@legendapp/state";
import type { AccountTransactionReparseResult } from "../services/account_transaction_reparse_service";

export interface AccountReparseAuditSummary {
  readonly bankId: number;
  readonly selectionLabel: string;
  readonly selectionCount: number;
  readonly completedAt: string;
  readonly result: AccountTransactionReparseResult;
}

export const lastReparseResult$ =
  observable<AccountReparseAuditSummary | null>(null);

export function setLastReparseResult(
  summary: AccountReparseAuditSummary | null,
): void {
  lastReparseResult$.set(summary);
}
