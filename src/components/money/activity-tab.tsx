import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useState } from "react";
import { Pressable } from "react-native";
import {
  Button,
  Card,
  Input,
  ScrollView,
  Text,
  XStack,
  YStack, useTheme } from "tamagui";

import { CategorizeTransactionSheet } from "@/components/accounts/categorize-transaction-sheet";
import type { Transaction } from "@/models/transaction";
import { accountList$ } from "@/providers/account_provider";
import { calendarMode$ } from "@/providers/business_provider";
import { categoryList$, categoryProvider$ } from "@/providers/category_provider";
import { transactionList$ } from "@/providers/transaction_provider";
import { ensureDefaultCategories } from "@/repositories/category_repository";
import {
  getEffectiveTransactionDate,
  getTransactionCounterparty,
  isCreditTransaction,
} from "@/utils/account_detail_selectors";
import {
  ACTIVITY_PAGE_SIZE,
  type ActivityTransactionsFilter,
  computeActivityLedgerSnapshot,
  DEFAULT_ACTIVITY_FILTER,
} from "@/utils/activity_selectors";
import { formatTimeHHMM } from "@/utils/date_formatter";
import {
  formatCompactCurrencyDelta,
  formatCurrency,
  getBankShortLabel,
} from "@/utils/formatters";
import { transactionDebitOutflow } from "@/utils/transaction_amounts";
import { FilterTransactionsSheet } from "./filter-transactions-sheet";
import { TransactionDetailsSheet } from "./transaction-details-sheet";

export const ActivityTab = observer(function ActivityTab() {
  const theme = useTheme();
  const allTransactions = transactionList$.get();
  const allAccounts = accountList$.get();
  const categories = categoryList$.get();
  const categoriesById = categoryProvider$.byId.get();
  const calendarMode = calendarMode$.get();

  const [filter, setFilter] = useState<ActivityTransactionsFilter>(
    DEFAULT_ACTIVITY_FILTER,
  );
  const [page, setPage] = useState(1);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [detailsTransactionId, setDetailsTransactionId] = useState<
    string | null
  >(null);
  const [categorizeTarget, setCategorizeTarget] = useState<Transaction | null>(
    null,
  );

  useEffect(() => {
    const businessId =
      allAccounts[0]?.business_id ?? allTransactions[0]?.business_id;
    if (businessId && categories.length === 0) {
      ensureDefaultCategories(businessId);
    }
  }, [allAccounts, allTransactions, categories.length]);

  const availableBankIds = useMemo(() => {
    const ids = new Set<number>();
    for (const acc of allAccounts) {
      ids.add(acc.bank_id);
    }
    for (const tx of allTransactions) {
      if (tx.bank_id !== null) ids.add(tx.bank_id);
    }
    return Array.from(ids).sort((a, b) =>
      getBankShortLabel(a).localeCompare(getBankShortLabel(b)),
    );
  }, [allAccounts, allTransactions]);

  const snapshot = useMemo(
    () =>
      computeActivityLedgerSnapshot(
        allTransactions,
        allAccounts,
        filter,
        page,
        ACTIVITY_PAGE_SIZE,
        calendarMode,
      ),
    [allTransactions, allAccounts, filter, page, calendarMode],
  );

  const handleSearchChange = (text: string) => {
    setFilter((prev) => ({ ...prev, searchTerm: text }));
    setPage(1);
  };

  const handleApplyFilters = (nextFilter: ActivityTransactionsFilter) => {
    setFilter(nextFilter);
    setPage(1);
  };

  const pageNumbers = useMemo(() => {
    const pages: number[] = [];
    for (let i = 1; i <= snapshot.totalPages; i += 1) {
      pages.push(i);
    }
    return pages;
  }, [snapshot.totalPages]);

  return (
    <YStack flex={1} gap={12}>
      {/* Search + Filter bar */}
      <XStack gap={10} items="center">
        <Input
          flex={1}
          value={filter.searchTerm}
          onChangeText={handleSearchChange}
          placeholder="Search Transactions"
          placeholderTextColor={theme.textSecondary.val as never}
          bg="surface"
          borderColor="borderColor"
          color="color"
        />
        <Button
          bg={
            snapshot.activeFilterCount > 0
              ? "ctaLight"
              : "surface"
          }
          borderColor={
            snapshot.activeFilterCount > 0
              ? "ctaLight"
              : "borderColor"
          }
          borderWidth={1}
          accessibilityLabel="Open filter transactions"
          onPress={() => setFilterSheetOpen(true)}
          icon={
            <SymbolView
              name={{
                ios: "line.3.horizontal.decrease.circle",
                android: "tune",
                web: "tune",
              }}
              size={18}
              tintColor={
                snapshot.activeFilterCount > 0
                  ? theme.ctaLightText.val
                  : theme.color.val
              }
            />
          }
        >
          {snapshot.activeFilterCount > 0 ? (
            <Text color="ctaLightText" fontWeight="700">
              {snapshot.activeFilterCount}
            </Text>
          ) : null}
        </Button>
      </XStack>

      {/* Summary metrics bar */}
      <XStack items="center" justify="space-between" flexWrap="wrap" gap={8}>
        <XStack gap={12} items="center">
          <Text color="expense" fontSize={13} fontWeight="700">
            Expenses -ETB {formatCompactCurrencyDelta(snapshot.totalExpenses)}
          </Text>
          <Text color="income" fontSize={13} fontWeight="700">
            Income +ETB {formatCompactCurrencyDelta(snapshot.totalIncome)}
          </Text>
        </XStack>
        <Text color="textSecondary" fontSize={12}>
          {snapshot.count} {snapshot.count === 1 ? "transaction" : "transactions"}
        </Text>
      </XStack>

      {/* Paginated date-grouped ledger */}
      <ScrollView flex={1} showsVerticalScrollIndicator={false}>
        {snapshot.dateGroups.length === 0 ? (
          <Card
            bg="surface"
            borderColor="borderColor"
            borderWidth={1}
            p={20}
            gap={6}
            items="center"
          >
            <Text
              color="color"
              fontSize={16}
              fontWeight="700"
            >
              No transactions found
            </Text>
            <Text
              color="textSecondary"
              fontSize={13}
              text="center"
            >
              Try adjusting your search or filter criteria.
            </Text>
          </Card>
        ) : (
          <YStack gap={14} pb={12}>
            {snapshot.dateGroups.map((group) => (
              <YStack key={group.dateKey} gap={8}>
                <Text
                  color="textSecondary"
                  fontSize={12}
                  fontWeight="700"
                  letterSpacing={0.5}
                >
                  {group.label}
                </Text>
                {group.items.map((tx) => {
                  const isCredit = isCreditTransaction(tx);
                  const isSelfTransfer = tx.flow_type === "INTERNAL_TRANSFER";
                  const amountValue = isCredit
                    ? Math.abs(tx.amount)
                    : transactionDebitOutflow(tx);
                  const amountText = `${isCredit ? "+" : "-"} ${formatCurrency(amountValue)}`;
                  const amountColor = isCredit
                    ? "income"
                    : "expense";
                  const counterparty = getTransactionCounterparty(tx);
                  const txTime = formatTimeHHMM(
                    getEffectiveTransactionDate(tx),
                  );
                  const category = tx.category_id
                    ? categoriesById[tx.category_id]
                    : undefined;

                  return (
                    <Pressable
                      key={tx.id}
                      onPress={() => setDetailsTransactionId(tx.id)}
                    >
                      <Card
                        bg="surface"
                        borderColor="borderColor"
                        borderWidth={1}
                        p={14}
                        gap={6}
                      >
                        <XStack
                          items="center"
                          justify="space-between"
                          gap={10}
                        >
                          <YStack gap={6} flex={1}>
                            <Text
                              color="color"
                              fontSize={14}
                              fontWeight="700"
                            >
                              {getBankShortLabel(tx.bank_id)}
                            </Text>
                            {isSelfTransfer ? (
                              <XStack
                                self="flex-start"
                                px={10}
                                py={4}
                                rounded={999}
                                bg="background"
                                borderColor="borderColor"
                                borderWidth={1}
                              >
                                <Text
                                  color="textSecondary"
                                  fontSize={11}
                                  fontWeight="600"
                                >
                                  Self
                                </Text>
                              </XStack>
                            ) : (
                              <Button
                                size="sm"
                                self="flex-start"
                                bg="transparent"
                                borderColor="borderColor"
                                borderWidth={1}
                                rounded={999}
                                onPress={(e) => {
                                  e.stopPropagation?.();
                                  setCategorizeTarget(tx);
                                }}
                              >
                                <Text
                                  color="color"
                                  fontSize={11}
                                  fontWeight="600"
                                >
                                  {category ? category.name : "Categorize"}
                                </Text>
                              </Button>
                            )}
                          </YStack>

                          <YStack items="flex-end" gap={4} shrink={1}>
                            <Text
                              color={amountColor}
                              fontSize={14}
                              fontWeight="800"
                            >
                              {amountText}
                            </Text>
                            <Text
                              color="textSecondary"
                              fontSize={12}
                              numberOfLines={1}
                            >
                              {counterparty}
                            </Text>
                            {txTime ? (
                              <Text
                                color="textMuted"
                                fontSize={11}
                              >
                                {txTime}
                              </Text>
                            ) : null}
                          </YStack>
                        </XStack>
                      </Card>
                    </Pressable>
                  );
                })}
              </YStack>
            ))}
          </YStack>
        )}
      </ScrollView>

      {/* Pagination bar */}
      {snapshot.totalPages > 1 ? (
        <XStack
          items="center"
          justify="center"
          gap={6}
          pt={4}
          accessibilityLabel="Activity pagination"
        >
          <Button
            size="sm"
            bg="surface"
            borderColor="borderColor"
            borderWidth={1}
            disabled={snapshot.page <= 1}
            opacity={snapshot.page <= 1 ? 0.4 : 1}
            accessibilityLabel="Previous page"
            onPress={() => setPage((prev) => Math.max(1, prev - 1))}
          >
            <Text color="color" fontWeight="700">
              {"<"}
            </Text>
          </Button>

          {pageNumbers.map((pageNum) => {
            const active = pageNum === snapshot.page;
            return (
              <Button
                key={pageNum}
                size="sm"
                bg={active ? "ctaLight" : "surface"}
                borderColor={
                  active ? "ctaLight" : "borderColor"
                }
                borderWidth={1}
                accessibilityLabel={`Page ${pageNum}`}
                onPress={() => setPage(pageNum)}
              >
                <Text
                  color={
                    active
                      ? "ctaLightText"
                      : "color"
                  }
                  fontWeight="700"
                >
                  {pageNum}
                </Text>
              </Button>
            );
          })}

          <Button
            size="sm"
            bg="surface"
            borderColor="borderColor"
            borderWidth={1}
            disabled={snapshot.page >= snapshot.totalPages}
            opacity={snapshot.page >= snapshot.totalPages ? 0.4 : 1}
            accessibilityLabel="Next page"
            onPress={() =>
              setPage((prev) => Math.min(snapshot.totalPages, prev + 1))
            }
          >
            <Text color="color" fontWeight="700">
              {">"}
            </Text>
          </Button>
        </XStack>
      ) : null}

      {/* Sheets */}
      <FilterTransactionsSheet
        open={filterSheetOpen}
        filter={filter}
        bankIds={availableBankIds}
        accounts={allAccounts}
        categories={categories}
        onOpenChange={setFilterSheetOpen}
        onApply={handleApplyFilters}
      />

      <TransactionDetailsSheet
        open={detailsTransactionId !== null}
        transactionId={detailsTransactionId}
        onOpenChange={(open) => {
          if (!open) setDetailsTransactionId(null);
        }}
        onRequestCategorize={(tx) => setCategorizeTarget(tx)}
      />

      <CategorizeTransactionSheet
        open={categorizeTarget !== null}
        transaction={categorizeTarget}
        onOpenChange={(open) => {
          if (!open) setCategorizeTarget(null);
        }}
      />
    </YStack>
  );
});
