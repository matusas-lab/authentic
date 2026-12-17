import { zodResolver } from "@hookform/resolvers/zod";
import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import { useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Pressable } from "react-native";
import {
  Button,
  Card,
  Checkbox,
  Input,
  ScrollView,
  Separator,
  Sheet,
  Text,
  XStack,
  YStack, useTheme } from "tamagui";

import { CASH_CONSTANTS } from "@/constants/cash_constants";
import type { Account } from "@/models/account";
import {
  type FilterTransactionsFormValues,
  filterTransactionsFormSchema,
  formatIsoDateString,
  parseIsoDateString,
} from "@/models/filter_transactions_form";
import type { Transaction } from "@/models/transaction";
import { accountList$, accountProvider$ } from "@/providers/account_provider";
import { calendarMode$ } from "@/providers/business_provider";
import { categoryProvider$ } from "@/providers/category_provider";
import { transactionList$ } from "@/providers/transaction_provider";
import { ensureDefaultCategories } from "@/repositories/category_repository";
import { deleteTransactionsByIds } from "@/repositories/transaction_repository";
import {
  type AccountDetailTypeFilter,
  UNCATEGORIZED_FILTER_ID,
  computeAccountTransactionsSnapshot,
  getEffectiveTransactionDate,
  getTransactionCounterparty,
} from "@/utils/account_detail_selectors";
import { formatTimeHHMM } from "@/utils/date_formatter";
import {
  formatCompactCurrencyDelta,
  formatCurrency,
  getBankShortLabel,
} from "@/utils/formatters";
import { transactionDebitOutflow } from "@/utils/transaction_amounts";
import { TransactionDetailsSheet } from "@/components/money/transaction-details-sheet";
import { CategorizeTransactionSheet } from "./categorize-transaction-sheet";

export interface AccountDetailPageProps {
  readonly accountId: string;
  readonly onBack: () => void;
}

export const AccountDetailPage = observer(function AccountDetailPage({
  accountId,
  onBack,
}: AccountDetailPageProps) {
  const theme = useTheme();
  const account: Account | undefined = accountProvider$.byId[accountId].get();
  const allAccounts = accountList$.get();
  const allTransactions = transactionList$.get();
  const categoriesById = categoryProvider$.byId.get();
  const calendarMode = calendarMode$.get();

  const [typeFilter, setTypeFilter] = useState<AccountDetailTypeFilter>("ALL");
  const [searchTerm, setSearchTerm] = useState("");
  const [appliedFilters, setAppliedFilters] = useState<{
    readonly categoryIds: string[];
    readonly startDate: Date | null;
    readonly endDate: Date | null;
  }>({
    categoryIds: [],
    startDate: null,
    endDate: null,
  });
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const {
    control: filterControl,
    handleSubmit: handleFilterSubmit,
    reset: resetFilterForm,
    setValue: setFilterValue,
    formState: { errors: filterErrors },
  } = useForm<FilterTransactionsFormValues>({
    resolver: zodResolver(filterTransactionsFormSchema),
    defaultValues: {
      typeFilter: "ALL",
      bankId: null,
      accountId: null,
      categoryIds: [],
      minAmountInput: "",
      maxAmountInput: "",
      startDateInput: "",
      endDateInput: "",
    },
  });

  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedTxIds, setSelectedTxIds] = useState<string[]>([]);
  const [detailsTransactionId, setDetailsTransactionId] = useState<
    string | null
  >(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [categorizeTarget, setCategorizeTarget] = useState<Transaction | null>(
    null,
  );

  const { categoryIds: selectedCategoryIds, startDate, endDate } =
    appliedFilters;

  const snapshot = useMemo(() => {
    if (!account) {
      return {
        transactions: [],
        totalIncome: 0,
        totalExpenses: 0,
        count: 0,
        dateGroups: [],
      };
    }
    return computeAccountTransactionsSnapshot(
      allTransactions,
      account,
      {
        typeFilter,
        searchTerm,
        categoryIds: selectedCategoryIds,
        startDate,
        endDate,
      },
      allAccounts,
      calendarMode,
    );
  }, [
    allTransactions,
    allAccounts,
    account,
    typeFilter,
    searchTerm,
    selectedCategoryIds,
    startDate,
    endDate,
    calendarMode,
  ]);

  const availableCategories = useMemo(() => {
    const existing = Object.values(categoriesById).filter((c) => c.is_active);
    if (existing.length > 0) {
      return existing.sort((a, b) => a.name.localeCompare(b.name));
    }
    if (!account) return [];
    return ensureDefaultCategories(account.business_id);
  }, [categoriesById, account]);

  if (!account) {
    return (
      <Card
        bg="surface"
        borderColor="borderColor"
        borderWidth={1}
        p={20}
        gap={12}
      >
        <Text color="color" fontSize={16} fontWeight="700">
          Account not found
        </Text>
        <Button bg="ctaLight" onPress={onBack} self="flex-start">
          <Text color="ctaLightText" fontWeight="700">
            Back
          </Text>
        </Button>
      </Card>
    );
  }

  const isCash = account.bank_id === CASH_CONSTANTS.BANK_ID;
  const headerTitle = isCash
    ? "Cash Wallet"
    : `${account.account_holder_name} • ${account.account_match_key || account.account_number_masked}`;

  const activeFilterCount =
    selectedCategoryIds.length + (startDate ? 1 : 0) + (endDate ? 1 : 0);

  const toggleTxSelection = (txId: string) => {
    setSelectedTxIds((prev) =>
      prev.includes(txId) ? prev.filter((id) => id !== txId) : [...prev, txId],
    );
  };

  const handleExitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedTxIds([]);
    setConfirmDeleteOpen(false);
  };

  const handleConfirmDeleteSelected = () => {
    if (selectedTxIds.length > 0) {
      deleteTransactionsByIds(selectedTxIds);
    }
    handleExitSelectionMode();
  };

  const applyDatePreset = (days: number | null) => {
    if (days === null) {
      setFilterValue("startDateInput", "", { shouldValidate: true });
      setFilterValue("endDateInput", "", { shouldValidate: true });
      return;
    }
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - days);
    setFilterValue("startDateInput", formatIsoDateString(start), {
      shouldValidate: true,
    });
    setFilterValue("endDateInput", formatIsoDateString(end), {
      shouldValidate: true,
    });
  };

  const openFilterSheet = () => {
    resetFilterForm({
      typeFilter,
      bankId: account.bank_id,
      accountId: account.id,
      categoryIds: appliedFilters.categoryIds,
      minAmountInput: "",
      maxAmountInput: "",
      startDateInput: formatIsoDateString(appliedFilters.startDate),
      endDateInput: formatIsoDateString(appliedFilters.endDate),
    });
    setFilterSheetOpen(true);
  };

  const handleApplyFilters = (values: FilterTransactionsFormValues) => {
    setAppliedFilters({
      categoryIds: values.categoryIds,
      startDate: parseIsoDateString(values.startDateInput),
      endDate: parseIsoDateString(values.endDateInput),
    });
    setFilterSheetOpen(false);
  };

  return (
    <YStack flex={1} gap={12}>
      <XStack items="center" justify="space-between" gap={8}>
        <XStack items="center" gap={10} flex={1}>
          <Button
            circular
            size="sm"
            bg="surface"
            borderColor="borderColor"
            borderWidth={1}
            accessibilityLabel="Back to Bank Detail"
            onPress={onBack}
          >
            <SymbolView
              name={{
                ios: "chevron.left",
                android: "arrow_back",
                web: "arrow_back",
              }}
              size={18}
              tintColor={theme.color.val}
            />
          </Button>
          <Text
            color="color"
            fontSize={16}
            fontWeight="700"
            numberOfLines={1}
            flex={1}
          >
            {headerTitle}
          </Text>
        </XStack>

        {selectionMode ? (
          <XStack items="center" gap={8}>
            <Button
              size="sm"
              bg="surface"
              borderColor="borderColor"
              borderWidth={1}
              onPress={handleExitSelectionMode}
            >
              <Text color="textSecondary" fontWeight="600">
                Cancel
              </Text>
            </Button>
            <Button
              size="sm"
              bg={
                selectedTxIds.length > 0
                  ? "expense"
                  : "surface"
              }
              disabled={selectedTxIds.length === 0}
              onPress={() => setConfirmDeleteOpen(true)}
            >
              <Text
                color={
                  selectedTxIds.length > 0
                    ? "expenseText"
                    : "textMuted"
                }
                fontWeight="700"
              >
                {`Delete (${selectedTxIds.length})`}
              </Text>
            </Button>
          </XStack>
        ) : (
          <Button
            size="sm"
            bg="surface"
            borderColor="borderColor"
            borderWidth={1}
            onPress={() => setSelectionMode(true)}
          >
            <Text color="color" fontWeight="600">
              Select
            </Text>
          </Button>
        )}
      </XStack>

      <XStack gap={8} items="center">
        <Input
          flex={1}
          bg="surface"
          borderColor="borderColor"
          borderWidth={1}
          color="color"
          placeholder="Search Transactions"
          placeholderTextColor="textSecondary"
          value={searchTerm}
          onChangeText={setSearchTerm}
        />
        <Button
          size="md"
          bg={
            activeFilterCount > 0
              ? "ctaLight"
              : "surface"
          }
          borderColor="borderColor"
          borderWidth={1}
          accessibilityLabel="Filter Transactions"
          onPress={openFilterSheet}
        >
          <SymbolView
            name={{
              ios: "line.3.horizontal.decrease.circle",
              android: "tune",
              web: "tune",
            }}
            size={18}
            tintColor={
              activeFilterCount > 0
                ? theme.ctaLightText.val
                : theme.color.val
            }
          />
        </Button>
      </XStack>

      <XStack gap={8}>
        {(
          [
            { key: "ALL", label: "All" },
            { key: "CREDIT", label: "Credits" },
            { key: "DEBIT", label: "Debits" },
          ] as const
        ).map((tab) => {
          const active = typeFilter === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setTypeFilter(tab.key)}
              style={{ flex: 1 }}
            >
              <YStack
                py={8}
                items="center"
                rounded={10}
                bg={active ? "ctaLight" : "surface"}
                borderColor="borderColor"
                borderWidth={1}
              >
                <Text
                  fontSize={13}
                  fontWeight={active ? "700" : "500"}
                  color={
                    active
                      ? "ctaLightText"
                      : "textSecondary"
                  }
                >
                  {tab.label}
                </Text>
              </YStack>
            </Pressable>
          );
        })}
      </XStack>

      <XStack justify="space-between" items="center" px={2}>
        <XStack gap={12} items="center">
          <Text color="expense" fontSize={12} fontWeight="600">
            {`Expenses -ETB ${formatCompactCurrencyDelta(snapshot.totalExpenses)}`}
          </Text>
          <Text color="income" fontSize={12} fontWeight="600">
            {`Income +ETB ${formatCompactCurrencyDelta(snapshot.totalIncome)}`}
          </Text>
        </XStack>
        <Text color="textSecondary" fontSize={12}>
          {`${snapshot.count} ${snapshot.count === 1 ? "transaction" : "transactions"}`}
        </Text>
      </XStack>

      <ScrollView flex={1} showsVerticalScrollIndicator={false}>
        <YStack gap={14} pb={24}>
          {snapshot.dateGroups.length === 0 ? (
            <Card
              bg="surface"
              borderColor="borderColor"
              borderWidth={1}
              p={20}
              items="center"
              gap={6}
            >
              <Text
                color="color"
                fontSize={15}
                fontWeight="600"
              >
                No matching transactions
              </Text>
              <Text color="textSecondary" fontSize={13}>
                Try adjusting your search or filter criteria.
              </Text>
            </Card>
          ) : (
            snapshot.dateGroups.map((group) => (
              <YStack key={group.dateKey} gap={8}>
                <Text
                  color="textSecondary"
                  fontSize={12}
                  fontWeight="700"
                >
                  {group.label}
                </Text>
                {group.items.map((tx) => {
                  const isCredit = (tx.type ?? "").toUpperCase() === "CREDIT";
                  const amountValue = isCredit
                    ? Math.abs(tx.amount)
                    : transactionDebitOutflow(tx);
                  const formattedAmount = `${isCredit ? "+" : "-"} ${formatCurrency(amountValue)}`;
                  const counterparty = getTransactionCounterparty(tx);
                  const txDate = getEffectiveTransactionDate(tx);
                  const category = tx.category_id
                    ? categoriesById[tx.category_id]
                    : undefined;
                  const isSelected = selectedTxIds.includes(tx.id);

                  return (
                    <Pressable
                      key={tx.id}
                      onPress={() =>
                        selectionMode
                          ? toggleTxSelection(tx.id)
                          : setDetailsTransactionId(tx.id)
                      }
                    >
                      <Card
                        bg="surface"
                        borderColor={
                          isSelected
                            ? "color"
                            : "borderColor"
                        }
                        borderWidth={1}
                        p={14}
                      >
                      <XStack justify="space-between" items="center" gap={10}>
                        {selectionMode ? (
                          <Checkbox
                            size="md"
                            checked={isSelected}
                            bg={
                              isSelected
                                ? "ctaLight"
                                : "transparent"
                            }
                            borderColor={
                              isSelected
                                ? "ctaLight"
                                : "textMuted"
                            }
                            borderWidth={1.5}
                            accessibilityLabel={`Select transaction ${tx.id}`}
                            onCheckedChange={() => toggleTxSelection(tx.id)}
                          >
                            <Checkbox.Indicator>
                              <Text
                                color="ctaLightText"
                                fontSize={13}
                                fontWeight="900"
                              >
                                ✓
                              </Text>
                            </Checkbox.Indicator>
                          </Checkbox>
                        ) : null}

                        <YStack flex={1} gap={6}>
                          <Text
                            color="textSecondary"
                            fontSize={12}
                            fontWeight="600"
                          >
                            {getBankShortLabel(tx.bank_id)}
                          </Text>
                          <Button
                            size="sm"
                            self="flex-start"
                            bg="transparent"
                            borderColor="borderColor"
                            borderWidth={1}
                            rounded={999}
                            px={10}
                            onPress={(e) => {
                              e.stopPropagation?.();
                              setCategorizeTarget(tx);
                            }}
                          >
                            <Text
                              color={
                                category
                                  ? "color"
                                  : "textSecondary"
                              }
                              fontSize={11}
                              fontWeight="600"
                            >
                              {category ? category.name : "Categorize"}
                            </Text>
                          </Button>
                        </YStack>

                        <YStack items="flex-end" gap={4}>
                          <Text
                            color={
                              isCredit
                                ? "income"
                                : "expense"
                            }
                            fontSize={15}
                            fontWeight="700"
                          >
                            {formattedAmount}
                          </Text>
                          <Text
                            color="color"
                            fontSize={13}
                            fontWeight="500"
                            numberOfLines={1}
                          >
                            {counterparty}
                          </Text>
                          <Text color="textMuted" fontSize={11}>
                            {formatTimeHHMM(txDate)}
                          </Text>
                        </YStack>
                      </XStack>
                    </Card>
                    </Pressable>
                  );
                })}
              </YStack>
            ))
          )}
        </YStack>
      </ScrollView>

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

      <Sheet
        modal
        open={filterSheetOpen}
        onOpenChange={setFilterSheetOpen}
        snapPointsMode="fit"
        dismissOnSnapToBottom
      >
        <Sheet.Overlay bg="sheetOverlay" />
        <Sheet.Handle bg="borderColor" />
        <Sheet.Container
          bg="sheetSurface"
          borderTopLeftRadius={20}
          borderTopRightRadius={20}
          borderColor="borderColor"
          borderWidth={1}
          p={20}
        >
          <Sheet.Background bg="sheetSurface" />
          <YStack gap={14}>
            <XStack justify="space-between" items="center">
              <Text
                color="color"
                fontSize={18}
                fontWeight="700"
              >
                Filter Account Transactions
              </Text>
              <Button
                size="sm"
                bg="transparent"
                onPress={() => {
                  resetFilterForm({
                    typeFilter,
                    bankId: account.bank_id,
                    accountId: account.id,
                    categoryIds: [],
                    minAmountInput: "",
                    maxAmountInput: "",
                    startDateInput: "",
                    endDateInput: "",
                  });
                  setAppliedFilters({
                    categoryIds: [],
                    startDate: null,
                    endDate: null,
                  });
                }}
              >
                <Text color="textSecondary" fontSize={13}>
                  Reset
                </Text>
              </Button>
            </XStack>

            <Separator borderColor="borderColor" />

            <YStack gap={8}>
              <Text
                color="textSecondary"
                fontSize={12}
                fontWeight="700"
              >
                DATE RANGE
              </Text>
              <XStack gap={8} flexWrap="wrap">
                {[
                  { label: "All Time", days: null },
                  { label: "Last 7 Days", days: 7 },
                  { label: "Last 30 Days", days: 30 },
                ].map((preset) => (
                  <Button
                    key={preset.label}
                    size="sm"
                    bg="surface"
                    borderColor="borderColor"
                    borderWidth={1}
                    onPress={() => applyDatePreset(preset.days)}
                  >
                    <Text color="color" fontSize={12}>
                      {preset.label}
                    </Text>
                  </Button>
                ))}
              </XStack>
              <XStack gap={8}>
                <Controller
                  control={filterControl}
                  name="startDateInput"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <Input
                      flex={1}
                      bg="surface"
                      borderColor={
                        filterErrors.startDateInput ? "expense" : "borderColor"
                      }
                      borderWidth={1}
                      color="color"
                      placeholder="Start YYYY-MM-DD"
                      placeholderTextColor="textSecondary"
                      value={value}
                      onChangeText={onChange}
                      onBlur={onBlur}
                      testID="account-filter-start-date"
                    />
                  )}
                />
                <Controller
                  control={filterControl}
                  name="endDateInput"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <Input
                      flex={1}
                      bg="surface"
                      borderColor={
                        filterErrors.endDateInput ? "expense" : "borderColor"
                      }
                      borderWidth={1}
                      color="color"
                      placeholder="End YYYY-MM-DD"
                      placeholderTextColor="textSecondary"
                      value={value}
                      onChangeText={onChange}
                      onBlur={onBlur}
                      testID="account-filter-end-date"
                    />
                  )}
                />
              </XStack>
              {filterErrors.startDateInput ? (
                <Text color="expense" fontSize={12}>
                  {filterErrors.startDateInput.message}
                </Text>
              ) : null}
              {filterErrors.endDateInput ? (
                <Text color="expense" fontSize={12}>
                  {filterErrors.endDateInput.message}
                </Text>
              ) : null}
            </YStack>

            <YStack gap={8}>
              <Text
                color="textSecondary"
                fontSize={12}
                fontWeight="700"
              >
                CATEGORIES
              </Text>
              <Controller
                control={filterControl}
                name="categoryIds"
                render={({ field: { onChange, value } }) => {
                  const toggleCategory = (catId: string) => {
                    onChange(
                      value.includes(catId)
                        ? value.filter((id) => id !== catId)
                        : [...value, catId],
                    );
                  };

                  return (
                    <XStack gap={8} flexWrap="wrap">
                      <Button
                        size="sm"
                        bg={
                          value.includes(UNCATEGORIZED_FILTER_ID)
                            ? "ctaLight"
                            : "surface"
                        }
                        borderColor="borderColor"
                        borderWidth={1}
                        onPress={() => toggleCategory(UNCATEGORIZED_FILTER_ID)}
                      >
                        <Text
                          color={
                            value.includes(UNCATEGORIZED_FILTER_ID)
                              ? "ctaLightText"
                              : "color"
                          }
                          fontSize={12}
                        >
                          Uncategorized
                        </Text>
                      </Button>
                      {availableCategories.map((cat) => {
                        const active = value.includes(cat.id);
                        return (
                          <Button
                            key={cat.id}
                            size="sm"
                            bg={active ? "ctaLight" : "surface"}
                            borderColor="borderColor"
                            borderWidth={1}
                            onPress={() => toggleCategory(cat.id)}
                          >
                            <Text
                              color={active ? "ctaLightText" : "color"}
                              fontSize={12}
                            >
                              {cat.name}
                            </Text>
                          </Button>
                        );
                      })}
                    </XStack>
                  );
                }}
              />
            </YStack>

            <Button
              bg="ctaLight"
              onPress={() => void handleFilterSubmit(handleApplyFilters)()}
              testID="account-filter-apply-button"
            >
              <Text color="ctaLightText" fontWeight="700">
                Apply Filters
              </Text>
            </Button>
          </YStack>
        </Sheet.Container>
      </Sheet>

      <Sheet
        modal
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        snapPointsMode="fit"
        dismissOnSnapToBottom
      >
        <Sheet.Overlay bg="sheetOverlay" />
        <Sheet.Handle bg="borderColor" />
        <Sheet.Container
          bg="sheetSurface"
          borderTopLeftRadius={20}
          borderTopRightRadius={20}
          borderColor="borderColor"
          borderWidth={1}
          p={20}
        >
          <Sheet.Background bg="sheetSurface" />
          <YStack gap={12}>
            <Text
              color="color"
              fontSize={18}
              fontWeight="700"
            >
              {`Delete ${selectedTxIds.length} ${selectedTxIds.length === 1 ? "transaction" : "transactions"}?`}
            </Text>
            <Text color="textSecondary" fontSize={13}>
              Selected transactions will be permanently removed from this
              device.
            </Text>
            <XStack gap={10}>
              <Button
                flex={1}
                bg="surface"
                borderColor="borderColor"
                borderWidth={1}
                onPress={() => setConfirmDeleteOpen(false)}
              >
                <Text color="textSecondary" fontWeight="600">
                  Cancel
                </Text>
              </Button>
              <Button
                flex={1}
                bg="expense"
                onPress={handleConfirmDeleteSelected}
              >
                <Text color="expenseText" fontWeight="700">
                  Confirm Delete
                </Text>
              </Button>
            </XStack>
          </YStack>
        </Sheet.Container>
      </Sheet>
    </YStack>
  );
});
