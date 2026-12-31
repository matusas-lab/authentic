import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useState } from "react";
import { FlatList, Pressable } from "react-native";
import {
  Button,
  Card,
  Input,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

import { CategorizeTransactionSheet } from "@/components/accounts/categorize-transaction-sheet";
import type { Transaction } from "@/models/transaction";
import { accountList$ } from "@/providers/account_provider";
import { calendarMode$ } from "@/providers/business_provider";
import { categoryList$, categoryProvider$ } from "@/providers/category_provider";
import { transactionList$ } from "@/providers/transaction_provider";
import { ensureDefaultCategories } from "@/repositories/category_repository";
import {
  type LedgerListRow,
  flattenDateGroupsForList,
  getEffectiveTransactionDate,
  getTransactionCounterparty,
  isCreditTransaction,
} from "@/utils/account_detail_selectors";
import {
  ACTIVITY_PAGE_SIZE,
  type ActivityTransactionsFilter,
  DEFAULT_ACTIVITY_FILTER,
  buildVisiblePageNumbers,
  computeActivityLedgerSnapshot,
} from "@/utils/activity_selectors";
import { formatTimeHHMM } from "@/utils/date_formatter";
import { EtbAmount } from "@/components/etb-currency-logo-white";
import { getBankShortLabel } from "@/utils/formatters";
import { selfTransferLabelByReference$ } from "@/providers/transaction_selectors";
import { isSelfTransferTransaction } from "@/utils/self_transfer_utils";
import { transactionDebitOutflow } from "@/utils/transaction_amounts";
import { FilterTransactionsSheet } from "./filter-transactions-sheet";
import { TransactionDetailsSheet } from "./transaction-details-sheet";

export const ActivityTab = observer(function ActivityTab() {
  const theme = useTheme();
  const allTransactions = transactionList$.get();
  const allAccounts = accountList$.get();
  const selfTransferLabelByReference = selfTransferLabelByReference$.get();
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
        { selfTransferLabelByReference, categoriesById },
      ),
    [
      allTransactions,
      allAccounts,
      filter,
      page,
      calendarMode,
      selfTransferLabelByReference,
      categoriesById,
    ],
  );

  const ledgerRows = useMemo(
    () => flattenDateGroupsForList(snapshot.dateGroups),
    [snapshot.dateGroups],
  );

  const handleSearchChange = (text: string) => {
    setFilter((prev) => ({ ...prev, searchTerm: text }));
    setPage(1);
  };

  const handleApplyFilters = (nextFilter: ActivityTransactionsFilter) => {
    setFilter(nextFilter);
    setPage(1);
  };

  const pageTokens = useMemo(
    () => buildVisiblePageNumbers(snapshot.page, snapshot.totalPages),
    [snapshot.page, snapshot.totalPages],
  );

  return (
    <YStack flex={1} gap={12}>
      {/* Search + Filter bar */}
      <XStack gap={10} items="center">
        <Input
          flex={1}
          value={filter.searchTerm}
          onChangeText={handleSearchChange}
          placeholder="Search Transactions"
          placeholderTextColor={theme["placeholder-color"]?.val as never}
          bg="background-hover"
          borderColor="border-color"
          color="color"
        />
        <Button
          bg={
            snapshot.activeFilterCount > 0
              ? "accent-background"
              : "background-hover"
          }
          borderColor={
            snapshot.activeFilterCount > 0
              ? "accent-background"
              : "border-color"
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
                  ? theme["accent-color"]?.val
                  : theme.color?.val
              }
            />
          }
        >
          {snapshot.activeFilterCount > 0 ? (
            <Text color="accent-color" fontWeight="700">
              {snapshot.activeFilterCount}
            </Text>
          ) : null}
        </Button>
      </XStack>

      {/* Summary metrics bar */}
      <XStack items="center" justify="space-between" flexWrap="wrap" gap={8}>
        <XStack gap={12} items="center">
          <EtbAmount
            amount={snapshot.totalExpenses}
            prefix="Expenses -"
            compact
            color="red"
            fontSize={13}
            fontWeight="700"
            logoSize={12}
          />
          <EtbAmount
            amount={snapshot.totalIncome}
            prefix="Income +"
            compact
            color="green-500"
            fontSize={13}
            fontWeight="700"
            logoSize={12}
          />
        </XStack>
        <Text color="placeholder-color" fontSize={12}>
          {snapshot.count} {snapshot.count === 1 ? "transaction" : "transactions"}
        </Text>
      </XStack>

      {/* Windowed date-grouped ledger */}
      <FlatList<LedgerListRow>
        style={{ flex: 1 }}
        data={ledgerRows}
        keyExtractor={(row) => row.key}
        showsVerticalScrollIndicator={false}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={5}
        removeClippedSubviews
        contentContainerStyle={{ gap: 8, paddingBottom: 12 }}
        ListEmptyComponent={
          <Card
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
            p={20}
            gap={6}
            items="center"
          >
            <Text color="color" fontSize={16} fontWeight="700">
              No transactions found
            </Text>
            <Text color="placeholder-color" fontSize={13} text="center">
              Try adjusting your search or filter criteria.
            </Text>
          </Card>
        }
        renderItem={({ item }) => {
          if (item.kind === "header") {
            return (
              <Text
                color="placeholder-color"
                fontSize={12}
                fontWeight="700"
                letterSpacing={0.5}
                pt={6}
              >
                {item.label}
              </Text>
            );
          }

          const tx = item.transaction;
          const isCredit = isCreditTransaction(tx);
          const isSelfTransfer = isSelfTransferTransaction(tx, {
            selfTransferLabelByReference,
            categoriesById,
          });
          const amountValue = isCredit
            ? Math.abs(tx.amount)
            : transactionDebitOutflow(tx);
          const amountColor = isCredit ? "green-500" : "red";
          const counterparty = getTransactionCounterparty(tx);
          const txTime = formatTimeHHMM(getEffectiveTransactionDate(tx));
          const category = tx.category_id
            ? categoriesById[tx.category_id]
            : undefined;

          return (
            <Pressable onPress={() => setDetailsTransactionId(tx.id)}>
              <Card
                bg="background-hover"
                borderColor="border-color"
                borderWidth={1}
                p={14}
                gap={6}
              >
                <XStack items="center" justify="space-between" gap={10}>
                  <YStack gap={6} flex={1}>
                    <Text color="color" fontSize={14} fontWeight="700">
                      {getBankShortLabel(tx.bank_id)}
                    </Text>
                    {isSelfTransfer ? (
                      <XStack
                        self="flex-start"
                        px={10}
                        py={4}
                        rounded={999}
                        bg="background"
                        borderColor="border-color"
                        borderWidth={1}
                      >
                        <Text color="placeholder-color" fontSize={11} fontWeight="600">
                          Self
                        </Text>
                      </XStack>
                    ) : (
                      <Button
                        size="sm"
                        self="flex-start"
                        bg="transparent"
                        borderColor="border-color"
                        borderWidth={1}
                        rounded={999}
                        onPress={(e) => {
                          e.stopPropagation?.();
                          setCategorizeTarget(tx);
                        }}
                      >
                        <Text color="color" fontSize={11} fontWeight="600">
                          {category ? category.name : "Categorize"}
                        </Text>
                      </Button>
                    )}
                  </YStack>

                  <YStack items="flex-end" gap={4} shrink={1}>
                    <EtbAmount
                      amount={amountValue}
                      prefix={isCredit ? "+ " : "- "}
                      color={amountColor}
                      fontSize={14}
                      fontWeight="800"
                      logoSize={13}
                    />
                    <Text
                      color="placeholder-color"
                      fontSize={12}
                      numberOfLines={1}
                    >
                      {counterparty}
                    </Text>
                    {txTime ? (
                      <Text color="placeholder-color" fontSize={11}>
                        {txTime}
                      </Text>
                    ) : null}
                  </YStack>
                </XStack>
              </Card>
            </Pressable>
          );
        }}
      />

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
            bg="background-hover"
            borderColor="border-color"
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

          {pageTokens.map((token, idx) => {
            if (token === "ellipsis") {
              return (
                <Text
                  key={`ellipsis-${idx}`}
                  color="placeholder-color"
                  fontSize={12}
                  px={4}
                >
                  ...
                </Text>
              );
            }
            const active = token === snapshot.page;
            return (
              <Button
                key={token}
                size="sm"
                bg={active ? "accent-background" : "background-hover"}
                borderColor={active ? "accent-background" : "border-color"}
                borderWidth={1}
                accessibilityLabel={`Page ${token}`}
                onPress={() => setPage(token)}
              >
                <Text
                  color={active ? "accent-color" : "color"}
                  fontWeight="700"
                >
                  {token}
                </Text>
              </Button>
            );
          })}

          <Button
            size="sm"
            bg="background-hover"
            borderColor="border-color"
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
