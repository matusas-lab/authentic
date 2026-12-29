import { batch } from "@legendapp/state";
import { resolveTransactionCounterparty } from "../models/auto_category_rule";
import {
  type Transaction,
  normalizeCategoryIds,
  resolvePrimaryCategoryId,
} from "../models/transaction";
import { setAutoCategorizationEnabled } from "../providers/auto_category_rule_provider";
import {
  findMatchingAutoCategoryRules,
  replaceAutoCategoryRules,
} from "../repositories/auto_category_rule_repository";
import { setTransactionCategory } from "../repositories/transaction_repository";

export interface CategorizeTransactionWithRulesParams {
  transaction: Pick<
    Transaction,
    "id" | "business_id" | "type" | "receiver" | "creditor"
  >;
  categoryIds: readonly string[];
  primaryCategoryId: string | null;
  rememberRules: boolean;
  rememberedCategoryIds?: readonly string[];
}

export interface CategorizeTransactionWithRulesResult {
  updatedTransaction: Transaction | null;
  primaryCategoryId: string | null;
  categoryIds: string[];
}

/**
 * Atomically categorizes a transaction and updates any matching
 * `AutoCategoryRule` entries in a single Legend-State `batch()`.
 */
export function categorizeTransactionWithRules(
  params: CategorizeTransactionWithRulesParams,
): CategorizeTransactionWithRulesResult {
  const normalizedIds =
    normalizeCategoryIds({
      ids: params.categoryIds,
      primaryCategoryId: params.primaryCategoryId,
    }) ?? [];
  const resolvedPrimaryId = resolvePrimaryCategoryId({
    categoryId: params.primaryCategoryId,
    categoryIds: normalizedIds,
  });

  const { counterparty, flow } = resolveTransactionCounterparty(
    params.transaction,
  );
  const effectiveRememberedIds =
    normalizeCategoryIds({
      ids: params.rememberedCategoryIds ?? normalizedIds,
      primaryCategoryId: resolvedPrimaryId,
    }) ?? [];

  let updatedTransaction: Transaction | null = null;

  batch(() => {
    updatedTransaction = setTransactionCategory({
      transactionId: params.transaction.id,
      categoryId: resolvedPrimaryId,
      categoryIds: normalizedIds,
    });

    if (!counterparty) {
      return;
    }

    if (params.rememberRules && effectiveRememberedIds.length > 0) {
      replaceAutoCategoryRules({
        business_id: params.transaction.business_id,
        counterparty,
        flow,
        categoryIds: effectiveRememberedIds,
        primaryCategoryId: resolvedPrimaryId,
      });
      setAutoCategorizationEnabled(true);
      return;
    }

    const existing = findMatchingAutoCategoryRules({
      business_id: params.transaction.business_id,
      counterparty,
      flow,
    });
    if (existing.length > 0) {
      replaceAutoCategoryRules({
        business_id: params.transaction.business_id,
        counterparty,
        flow,
        categoryIds: [],
      });
    }
  });

  return {
    updatedTransaction,
    primaryCategoryId: resolvedPrimaryId,
    categoryIds: normalizedIds,
  };
}
