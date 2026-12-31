import { observer } from "@legendapp/state/react";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { Pressable } from "react-native";
import {
  Button,
  Card,
  ScrollView,
  Sheet,
  Text,
  XStack,
  YStack,
  useTheme,
} from "tamagui";

import { CashTransactionSheet } from "@/components/home/cash-transaction-sheet";
import { TotalBalanceCard } from "@/components/total-balance-card";
import { CASH_CONSTANTS } from "@/constants/cash_constants";
import type { Account } from "@/models/account";
import {
  type AccountReparseFormValues,
  OTHER_TRANSACTIONS_KEY,
} from "@/models/account_reparse_form";
import { setLastReparseResult } from "@/providers/reparse_audit_provider";
import {
  bankDetailByBankId$,
  bankSummaries$,
} from "@/providers/transaction_selectors";
import { executeAccountReparseSelection } from "@/services/account_transaction_reparse_service";
import { clearCashWallet } from "@/services/cash_wallet_service";
import type { SmsIngestionPorts } from "@/services/sms_service";
import { EtbAmount } from "@/components/etb-currency-logo-white";
import { getBankShortLabel } from "@/utils/formatters";
import { logTransactionProviderDiagnostics } from "@/utils/transaction_diagnostics";
import { AccountActionsSheet } from "./account-actions-sheet";
import { AccountReparseSheet } from "./account-reparse-sheet";
import { BankLogoAvatar } from "./bank-logo-avatar";
import { SetCashAmountSheet } from "./set-cash-amount-sheet";

export interface BankDetailViewProps {
  readonly bankId: number;
  readonly showBalance: boolean;
  readonly onToggleBalance: () => void;
  readonly onSelectBank: (bankId: number) => void;
  readonly onBackToOverview: () => void;
  readonly onAddAccountForBank?: (bankId: number) => void;
  readonly onOpenAccountTransactions?: (account: Account) => void;
  readonly onOpenAccountReparse?: (account: Account) => void;
  readonly onOpenBankReparse?: (bankId: number) => void;
  readonly ports?: SmsIngestionPorts;
}

export const BankDetailView = observer(function BankDetailView({
  bankId,
  showBalance,
  onToggleBalance,
  onSelectBank,
  onBackToOverview,
  onAddAccountForBank,
  onOpenAccountTransactions,
  onOpenAccountReparse,
  onOpenBankReparse,
  ports,
}: BankDetailViewProps) {
  const theme = useTheme();
  const summaries = bankSummaries$.get();
  const detailMap = bankDetailByBankId$.get();
  const snapshot = detailMap[bankId];

  const [cashSheetMode, setCashSheetMode] = useState<"DEBIT" | "CREDIT" | null>(
    null,
  );
  const [setAmountOpen, setSetAmountOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [actionsAccount, setActionsAccount] = useState<Account | null>(null);
  const [reparseSheetOpen, setReparseSheetOpen] = useState(false);
  const [reparseInitialKeys, setReparseInitialKeys] = useState<string[]>([]);
  const [reparseProgress, setReparseProgress] = useState<{
    stage: string;
    progress: number;
  } | null>(null);
  const [reparseError, setReparseError] = useState<string | null>(null);

  useEffect(() => {
    if (!snapshot) {
      onBackToOverview();
    }
  }, [snapshot, onBackToOverview]);

  if (!snapshot) {
    return null;
  }

  const bankLabel = getBankShortLabel(bankId);
  const primaryHolderName =
    snapshot.accounts.find((d) => !d.isCash)?.account.account_holder_name ??
    null;

  const handleRunReparse = (targetAccount?: Account) => {
    if (targetAccount && onOpenAccountReparse) {
      onOpenAccountReparse(targetAccount);
      return;
    }
    if (!targetAccount && onOpenBankReparse) {
      onOpenBankReparse(bankId);
      return;
    }
    if (targetAccount) {
      setReparseInitialKeys([targetAccount.id]);
    } else {
      const accountKeys = snapshot.accounts.map((d) => d.account.id);
      if (
        snapshot.unmatchedTransactions.length > 0 ||
        accountKeys.length === 0
      ) {
        accountKeys.push(OTHER_TRANSACTIONS_KEY);
      }
      setReparseInitialKeys(accountKeys);
    }
    setReparseSheetOpen(true);
  };

  const handleExecuteReparse = async (values: AccountReparseFormValues) => {
    setReparseSheetOpen(false);
    setReparseError(null);
    setReparseProgress({ stage: "Starting reparse...", progress: 0 });
    try {
      const summary = await executeAccountReparseSelection({
        bankId,
        accounts: snapshot.accounts.map((d) => d.account),
        values,
        ports,
        onProgress: (stage, progress) => {
          setReparseProgress({ stage, progress });
        },
      });
      if (!summary) return;
      setLastReparseResult(summary);
      router.push("/reparse-result");
    } catch (error) {
      setReparseError(
        error instanceof Error
          ? error.message
          : "Failed to reparse account transactions.",
      );
    } finally {
      setReparseProgress(null);
      logTransactionProviderDiagnostics();
    }
  };

  return (
    <YStack flex={1} gap={14}>
      <ScrollView
        flex={1}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 28, gap: 14 }}
      >
        {/* Selected Bank Balance Card */}
        <TotalBalanceCard
          title={`${bankLabel.toUpperCase()} BALANCE`}
          totalBalance={snapshot.totalBalance}
          showBalance={showBalance}
          onToggleBalance={onToggleBalance}
          totalCredit={snapshot.totalCredit}
          totalDebit={snapshot.totalDebit}
        />

        {/* Horizontal Bank Switcher Strip (Circular Avatars) */}
        <Card
          bg="background-hover"
          borderColor="border-color"
          borderWidth={1}
          p={12}
          rounded={14}
        >
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <XStack gap={12} items="center">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="All Banks"
                onPress={onBackToOverview}
                hitSlop={8}
              >
                <XStack
                  bg="background"
                  borderColor="border-color"
                  borderWidth={1}
                  rounded={8}
                  px={8}
                  py={4}
                  items="center"
                  gap={4}
                >
                  {/* <SymbolView
                    name={{
                      ios: "chevron.left",
                      android: "chevron_left",
                      web: "chevron_left",
                    }}
                    tintColor={theme["placeholder-color"]?.val}
                    size={12}
                  /> */}
                  <Text
                    color="placeholder-color"
                    fontSize={11}
                    fontWeight="600"
                  >
                    All Banks
                  </Text>
                </XStack>
              </Pressable>

              {summaries.map((summary) => {
                const selected = summary.bankId === bankId;
                const label = getBankShortLabel(summary.bankId);
                return (
                  <Pressable
                    key={summary.bankId}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    accessibilityState={{ selected }}
                    onPress={() => onSelectBank(summary.bankId)}
                  >
                    <YStack
                      rounded={999}
                      borderWidth={2}
                      p={2}
                      borderColor={
                        selected ? "accent-background" : "transparent"
                      }
                    >
                      <BankLogoAvatar
                        bankId={summary.bankId}
                        size={38}
                        label={label}
                      />
                    </YStack>
                  </Pressable>
                );
              })}
            </XStack>
          </ScrollView>
        </Card>

        {/* Cash Wallet Quick Add Section (Totals parity) */}
        {snapshot.isCash ? (
          <YStack gap={10}>
            <Text color="placeholder-color" fontSize={13} fontWeight="600">
              Quick add
            </Text>
            <XStack gap={12}>
              <Button
                flex={1}
                bg="red"
                rounded={12}
                py={12}
                accessibilityLabel="Cash Wallet Expense"
                onPress={() => setCashSheetMode("DEBIT")}
              >
                <XStack items="center" gap={6}>
                  <SymbolView
                    name={{
                      ios: "minus.circle",
                      android: "remove_circle_outline",
                      web: "remove_circle_outline",
                    }}
                    size={16}
                    tintColor={theme.white.val}
                  />
                  <Text color="white" fontSize={14} fontWeight="700">
                    Expense
                  </Text>
                </XStack>
              </Button>
              <Button
                flex={1}
                bg="green-500"
                rounded={12}
                py={12}
                accessibilityLabel="Cash Wallet Income"
                onPress={() => setCashSheetMode("CREDIT")}
              >
                <XStack items="center" gap={6}>
                  <SymbolView
                    name={{
                      ios: "plus.circle",
                      android: "add_circle_outline",
                      web: "add_circle_outline",
                    }}
                    size={16}
                    tintColor={theme.white.val}
                  />
                  <Text color="white" fontSize={14} fontWeight="700">
                    Income
                  </Text>
                </XStack>
              </Button>
            </XStack>

            <XStack gap={12}>
              <Button
                flex={1}
                bg="transparent"
                borderColor="red"
                borderWidth={1}
                rounded={12}
                py={12}
                accessibilityLabel="Clear Wallet"
                onPress={() => setConfirmClearOpen(true)}
              >
                <XStack items="center" gap={6}>
                  <SymbolView
                    name={{
                      ios: "trash",
                      android: "cleaning_services",
                      web: "cleaning_services",
                    }}
                    size={15}
                    tintColor={theme.red?.val}
                  />
                  <Text color="red" fontSize={13} fontWeight="600">
                    Clear wallet
                  </Text>
                </XStack>
              </Button>
              <Button
                flex={1}
                bg="transparent"
                borderColor="border-color"
                borderWidth={1}
                rounded={12}
                py={12}
                accessibilityLabel="Set Amount"
                onPress={() => setSetAmountOpen(true)}
              >
                <XStack items="center" gap={6}>
                  <SymbolView
                    name={{
                      ios: "slider.horizontal.3",
                      android: "tune",
                      web: "tune",
                    }}
                    size={15}
                    tintColor={theme.color?.val}
                  />
                  <Text color="color" fontSize={13} fontWeight="600">
                    Set amount
                  </Text>
                </XStack>
              </Button>
            </XStack>
          </YStack>
        ) : null}

        {/* Registered Account Cards */}
        <YStack gap={12}>
          {snapshot.accounts.map((detail) => {
            const { account, displayedBalance, transactionCount, isCash } =
              detail;
            const accountLabel = isCash
              ? "Cash Wallet"
              : account.account_match_key || account.account_number_masked;
            const holderLabel = isCash
              ? "Personal funds"
              : account.account_holder_name;

            return (
              <Card
                key={account.id}
                bg="background-hover"
                borderColor="border-color"
                borderWidth={1}
                p={16}
                rounded={14}
                gap={14}
              >
                <XStack items="flex-start" gap={12}>
                  <BankLogoAvatar bankId={bankId} size={42} label={bankLabel} />

                  <YStack flex={1} gap={4}>
                    <XStack items="center" justify="space-between" gap={8}>
                      <Text
                        color="color"
                        fontSize={16}
                        fontWeight="700"
                        flex={1}
                      >
                        {accountLabel}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Account Actions ${account.account_number_masked}`}
                        hitSlop={8}
                        onPress={() => setActionsAccount(account)}
                      >
                        <SymbolView
                          name={{
                            ios: "ellipsis",
                            android: "more_vert",
                            web: "more_vert",
                          }}
                          tintColor={theme["placeholder-color"]?.val}
                          size={18}
                        />
                      </Pressable>
                    </XStack>

                    <Text
                      color="placeholder-color"
                      fontSize={12}
                      fontWeight="500"
                    >
                      {holderLabel}
                    </Text>

                    <XStack items="center" gap={6} flexWrap="wrap" pt={2}>
                      {account.is_default && !isCash ? (
                        <XStack
                          bg="background"
                          borderColor="border-color"
                          borderWidth={1}
                          px={8}
                          py={3}
                          rounded={12}
                          items="center"
                          gap={4}
                        >
                          <SymbolView
                            name={{
                              ios: "checkmark.circle",
                              android: "check_circle_outline",
                              web: "check_circle_outline",
                            }}
                            tintColor={theme["placeholder-color"]?.val}
                            size={12}
                          />
                          <Text
                            color="placeholder-color"
                            fontSize={11}
                            fontWeight="600"
                          >
                            Default
                          </Text>
                        </XStack>
                      ) : null}
                      {account.is_dormant ? (
                        <XStack
                          bg="background"
                          borderColor="border-color"
                          borderWidth={1}
                          px={8}
                          py={3}
                          rounded={12}
                        >
                          <Text
                            color="placeholder-color"
                            fontSize={11}
                            fontWeight="600"
                          >
                            Dormant
                          </Text>
                        </XStack>
                      ) : !account.include_in_totals ? (
                        <XStack
                          bg="background"
                          borderColor="border-color"
                          borderWidth={1}
                          px={8}
                          py={3}
                          rounded={12}
                        >
                          <Text
                            color="placeholder-color"
                            fontSize={11}
                            fontWeight="600"
                          >
                            Excluded
                          </Text>
                        </XStack>
                      ) : null}
                    </XStack>

                    <EtbAmount
                      amount={displayedBalance}
                      masked={!showBalance}
                      color="color"
                      fontSize={18}
                      fontWeight="800"
                      logoSize={16}
                    />
                  </YStack>
                </XStack>

                <XStack gap={24}>
                  <YStack gap={4}>
                    <Text
                      color="placeholder-color"
                      fontSize={10}
                      fontWeight="600"
                      letterSpacing={0.8}
                    >
                      TRANSACTIONS
                    </Text>
                    <Text color="color" fontSize={16} fontWeight="700">
                      {transactionCount}
                    </Text>
                  </YStack>

                  <YStack gap={4}>
                    <Text
                      color="placeholder-color"
                      fontSize={10}
                      fontWeight="600"
                      letterSpacing={0.8}
                    >
                      CREDIT & DEBIT
                    </Text>
                    <XStack gap={8} items="center">
                      <EtbAmount
                        amount={detail.totalCredit}
                        prefix="+"
                        masked={!showBalance}
                        color="green-500"
                        fontSize={13}
                        fontWeight="700"
                        logoSize={12}
                      />
                      <Text color="placeholder-color" fontSize={13}>
                        |
                      </Text>
                      <EtbAmount
                        amount={detail.totalDebit}
                        prefix="-"
                        masked={!showBalance}
                        color="red"
                        fontSize={13}
                        fontWeight="700"
                        logoSize={12}
                      />
                    </XStack>
                  </YStack>
                </XStack>
              </Card>
            );
          })}
        </YStack>

        {/* Unmatched / Other Transactions Card */}
        {!snapshot.isCash && snapshot.unmatchedTransactions.length > 0 ? (
          <Card
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
            p={16}
            rounded={14}
            gap={14}
          >
            <XStack items="center" gap={12}>
              <YStack
                w={42}
                h={42}
                rounded={999}
                bg="background"
                borderColor="border-color"
                borderWidth={1}
                items="center"
                justify="center"
              >
                <SymbolView
                  name={{
                    ios: "questionmark.circle",
                    android: "help_outline",
                    web: "help_outline",
                  }}
                  tintColor={theme["placeholder-color"]?.val}
                  size={20}
                />
              </YStack>
              <YStack flex={1} gap={2}>
                <Text color="color" fontSize={16} fontWeight="700">
                  Other transactions
                </Text>
                <Text color="placeholder-color" fontSize={12}>
                  Not assigned to {primaryHolderName ?? bankLabel}
                </Text>
              </YStack>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add matching account"
                hitSlop={8}
                onPress={() => onAddAccountForBank?.(bankId)}
              >
                <SymbolView
                  name={{
                    ios: "plus",
                    android: "add",
                    web: "add",
                  }}
                  tintColor={theme["placeholder-color"]?.val}
                  size={20}
                />
              </Pressable>
            </XStack>

            <XStack gap={24}>
              <YStack gap={4}>
                <Text
                  color="placeholder-color"
                  fontSize={10}
                  fontWeight="600"
                  letterSpacing={0.8}
                >
                  TRANSACTIONS
                </Text>
                <Text color="color" fontSize={16} fontWeight="700">
                  {snapshot.unmatchedTransactions.length}
                </Text>
              </YStack>

              <YStack gap={4}>
                <Text
                  color="placeholder-color"
                  fontSize={10}
                  fontWeight="600"
                  letterSpacing={0.8}
                >
                  INCOME & EXPENSE
                </Text>
                <XStack gap={8} items="center">
                  <EtbAmount
                    amount={snapshot.unmatchedCredit}
                    prefix="+"
                    masked={!showBalance}
                    color="green-500"
                    fontSize={13}
                    fontWeight="700"
                    logoSize={12}
                  />
                  <Text color="placeholder-color" fontSize={13}>
                    |
                  </Text>
                  <EtbAmount
                    amount={snapshot.unmatchedDebit}
                    prefix="-"
                    masked={!showBalance}
                    color="red"
                    fontSize={13}
                    fontWeight="700"
                    logoSize={12}
                  />
                </XStack>
              </YStack>
            </XStack>

            <Text color="placeholder-color" fontSize={12}>
              Add the matching account and Authentic will move these
              automatically.
            </Text>
          </Card>
        ) : null}

        {/* Live Reparse Progress Bar */}
        {reparseError ? (
          <Card
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
            p={12}
            rounded={12}
            testID="bank-detail-reparse-error"
          >
            <Text color="orange" fontSize={12} fontWeight="600">
              {reparseError}
            </Text>
          </Card>
        ) : null}

        {reparseProgress ? (
          <Card
            bg="background-hover"
            borderColor="border-color"
            borderWidth={1}
            p={12}
            rounded={12}
            gap={8}
          >
            <XStack justify="space-between" items="center">
              <Text color="placeholder-color" fontSize={12}>
                {reparseProgress.stage}
              </Text>
              <Text color="color" fontSize={12} fontWeight="700">
                {Math.round(reparseProgress.progress * 100)}%
              </Text>
            </XStack>
            <YStack h={6} rounded={999} bg="background" overflow="hidden">
              <YStack
                h={6}
                bg="accent-background"
                w={`${Math.max(5, Math.min(100, Math.round(reparseProgress.progress * 100)))}%`}
              />
            </YStack>
          </Card>
        ) : null}

        {/* Reparse Accounts Button */}
        {!snapshot.isCash ? (
          <Button
            h={48}
            rounded={12}
            bg="transparent"
            borderColor="border-color"
            borderWidth={1}
            accessibilityLabel="Reparse accounts"
            disabled={reparseProgress !== null}
            onPress={() => void handleRunReparse()}
          >
            <XStack items="center" gap={8}>
              <SymbolView
                name={{
                  ios: "arrow.clockwise",
                  android: "refresh",
                  web: "refresh",
                }}
                tintColor={theme.color?.val}
                size={16}
              />
              <Text color="color" fontSize={14} fontWeight="600">
                Reparse accounts
              </Text>
            </XStack>
          </Button>
        ) : null}
      </ScrollView>

      {/* Cash Wallet Expense / Income Sheet */}
      {cashSheetMode !== null ? (
        <CashTransactionSheet
          open
          mode={cashSheetMode}
          initialBankId={bankId}
          onOpenChange={(isOpen) => {
            if (!isOpen) setCashSheetMode(null);
          }}
        />
      ) : null}

      {/* Set Cash Amount Sheet */}
      {bankId === CASH_CONSTANTS.BANK_ID ? (
        <SetCashAmountSheet
          open={setAmountOpen}
          currentBalance={snapshot.totalBalance}
          onOpenChange={setSetAmountOpen}
        />
      ) : null}

      {/* Clear Cash Wallet Confirmation Sheet */}
      {confirmClearOpen ? (
        <Sheet
          modal
          open
          onOpenChange={setConfirmClearOpen}
          snapPointsMode="fit"
          dismissOnSnapToBottom
        >
          <Sheet.Overlay bg="background" />
          <Sheet.Handle bg="border-color" />
          <Sheet.Container
            bg="background-hover"
            borderTopLeftRadius={20}
            borderTopRightRadius={20}
            borderColor="border-color"
            borderWidth={1}
            p={20}
          >
            <Sheet.Background bg="background-hover" />
            <YStack gap={14}>
              <Text color="color" fontSize={18} fontWeight="700">
                Clear Cash Wallet
              </Text>
              <Text color="placeholder-color" fontSize={13}>
                This will set your cash wallet balance to zero.
              </Text>
              <XStack gap={10}>
                <Button
                  flex={1}
                  bg="background-hover"
                  borderColor="border-color"
                  borderWidth={1}
                  onPress={() => setConfirmClearOpen(false)}
                >
                  <Text color="placeholder-color" fontWeight="600">
                    Cancel
                  </Text>
                </Button>
                <Button
                  flex={1}
                  accessibilityLabel="Confirm Clear Wallet"
                  bg="red"
                  onPress={() => {
                    clearCashWallet();
                    setConfirmClearOpen(false);
                  }}
                >
                  <Text color="white" fontWeight="700">
                    Clear
                  </Text>
                </Button>
              </XStack>
            </YStack>
          </Sheet.Container>
        </Sheet>
      ) : null}

      {/* Account Actions Sheet */}
      <AccountActionsSheet
        open={actionsAccount !== null}
        account={actionsAccount}
        bankAccountCount={snapshot.accounts.length}
        onOpenChange={(isOpen) => {
          if (!isOpen) setActionsAccount(null);
        }}
        onViewTransactions={onOpenAccountTransactions}
        onReparseAccount={(acc) => handleRunReparse(acc)}
      />

      {/* Reparse Accounts Sheet */}
      {reparseSheetOpen ? (
        <AccountReparseSheet
          open={reparseSheetOpen}
          bankId={bankId}
          accounts={snapshot.accounts.map((d) => d.account)}
          unmatchedCount={snapshot.unmatchedTransactions.length}
          initialSelectedKeys={reparseInitialKeys}
          onOpenChange={setReparseSheetOpen}
          onSubmitReparse={(values) => {
            void handleExecuteReparse(values);
          }}
        />
      ) : null}
    </YStack>
  );
});
