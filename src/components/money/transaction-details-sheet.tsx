import { observer } from "@legendapp/state/react";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { Pressable, Text as RNText } from "react-native";
import {
  Button,
  Card,
  Input,
  ScrollView,
  Separator,
  Sheet,
  Text,
  XStack,
  YStack, useTheme } from "tamagui";

import type { Transaction } from "@/models/transaction";
import { accountProvider$ } from "@/providers/account_provider";
import { calendarMode$ } from "@/providers/business_provider";
import { categoryProvider$ } from "@/providers/category_provider";
import { transactionProvider$ } from "@/providers/transaction_provider";
import { selfTransferLabelByReference$ } from "@/providers/transaction_selectors";
import { isSelfTransferTransaction } from "@/utils/self_transfer_utils";
import {
  deleteTransaction,
  updateTransactionNote,
} from "@/repositories/transaction_repository";
import { getTransactionSourceSmsByReference } from "@/repositories/transaction_source_sms_repository";
import {
  getEffectiveTransactionDate,
  getTransactionCounterparty,
  isCreditTransaction,
} from "@/utils/account_detail_selectors";
import { resolveActivityAccountLabel } from "@/utils/activity_selectors";
import { formatCalendarDateTime } from "@/utils/date_formatter";
import { EtbAmount } from "@/components/etb-currency-logo-white";
import { getBankShortLabel } from "@/utils/formatters";
import { transactionDebitOutflow } from "@/utils/transaction_amounts";

export interface TransactionDetailsSheetProps {
  readonly open: boolean;
  readonly transactionId: string | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onRequestCategorize: (transaction: Transaction) => void;
}

function DetailRow({
  label,
  value,
}: {
  readonly label: string;
  readonly value: React.ReactNode;
}) {
  return (
    <XStack py={10} items="center" justify="space-between" gap={12}>
      <Text color="placeholder-color" fontSize={13}>
        {label}
      </Text>
      {typeof value === "string" ? (
        <Text
          color="color"
          fontSize={13}
          fontWeight="600"
          flex={1}
          text="right"
        >
          {value}
        </Text>
      ) : (
        <XStack flex={1} justify="flex-end">
          {value}
        </XStack>
      )}
    </XStack>
  );
}

function formatOriginalSmsForDisplay(body: string): string {
  return body
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[^\S\n]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const TransactionDetailsSheet = observer(
  function TransactionDetailsSheet({
    open,
    transactionId,
    onOpenChange,
    onRequestCategorize,
  }: TransactionDetailsSheetProps) {
    const theme = useTheme();
    const transaction = transactionId
      ? transactionProvider$.byId[transactionId].get()
      : undefined;
    const accountsById = accountProvider$.byId.get();
    const categoriesById = categoryProvider$.byId.get();
    const calendarMode = calendarMode$.get();

    const [showOriginalSms, setShowOriginalSms] = useState(false);
    const [noteInput, setNoteInput] = useState("");
    const [noteSaved, setNoteSaved] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);

    useEffect(() => {
      if (open && transaction) {
        setShowOriginalSms(false);
        setNoteInput(transaction.note ?? "");
        setNoteSaved(false);
        setConfirmDelete(false);
      }
    }, [open, transaction]);

    if (!transaction) return null;

    const isCredit = isCreditTransaction(transaction);
    const isSelfTransfer = isSelfTransferTransaction(transaction, {
      selfTransferLabelByReference: selfTransferLabelByReference$.get(),
      categoriesById,
    });
    const displayAmount = isCredit
      ? Math.abs(transaction.amount)
      : transactionDebitOutflow(transaction);
    const amountColor = isCredit ? "green-500" : "red";

    const counterparty = getTransactionCounterparty(transaction);
    const reference = transaction.reference?.trim() || transaction.id;
    const bankLabel = getBankShortLabel(transaction.bank_id);
    const accountLabel = resolveActivityAccountLabel(transaction, accountsById);
    const formattedDate = formatCalendarDateTime(
      getEffectiveTransactionDate(transaction),
      calendarMode,
    );
    const category = transaction.category_id
      ? categoriesById[transaction.category_id]
      : undefined;
    const categoryLabel = isSelfTransfer
      ? "Self transfer"
      : (category?.name ?? "Uncategorized");

    const sourceSmsRecord = transaction.reference
      ? getTransactionSourceSmsByReference(transaction.reference)
      : null;

    const handleSaveReason = () => {
      updateTransactionNote({
        transactionId: transaction.id,
        note: noteInput,
      });
      setNoteSaved(true);
    };

    const handleDelete = () => {
      deleteTransaction(transaction.id);
      onOpenChange(false);
    };

    return (
      <Sheet
        modal
        open={open}
        onOpenChange={onOpenChange}
        snapPointsMode="percent"
        snapPoints={[85]}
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
        >
          <YStack flex={1} p={20} gap={12}>
            <XStack items="center" justify="space-between">
              <Text
                color="color"
                fontSize={18}
                fontWeight="700"
              >
                Transaction Details
              </Text>
              <Button
                size="sm"
                circular
                bg="background-hover"
                borderColor="border-color"
                borderWidth={1}
                accessibilityLabel="Close transaction details"
                onPress={() => onOpenChange(false)}
                icon={
                  <SymbolView
                    name={{ ios: "xmark", android: "close", web: "close" }}
                    size={16}
                    tintColor={theme["placeholder-color"]?.val}
                  />
                }
              />
            </XStack>

            <YStack items="center" gap={4} py={6}>
              <EtbAmount
                amount={displayAmount}
                prefix={isCredit ? "+ " : "- "}
                color={amountColor}
                fontSize={26}
                fontWeight="800"
                logoSize={22}
              />
              <Text color="placeholder-color" fontSize={14}>
                {counterparty}
              </Text>
            </YStack>

            <ScrollView flex={1} showsVerticalScrollIndicator={false}>
              <YStack gap={4} pb={16}>
                <DetailRow label="Reference" value={reference} />
                <Separator borderColor="border-color" />
                <DetailRow label="Bank" value={bankLabel} />
                <Separator borderColor="border-color" />
                <DetailRow label="Account" value={accountLabel} />
                <Separator borderColor="border-color" />
                <DetailRow label="Date & Time" value={formattedDate} />

                {transaction.current_balance !== null ? (
                  <>
                    <Separator borderColor="border-color" />
                    <DetailRow
                      label="Balance After"
                      value={
                        <EtbAmount
                          amount={transaction.current_balance}
                          color="color"
                          fontSize={13}
                          fontWeight="600"
                          logoSize={12}
                        />
                      }
                    />
                  </>
                ) : null}

                <Separator borderColor="border-color" />

                {/* View Original SMS (local-only transaction_source_sms) */}
                <Pressable onPress={() => setShowOriginalSms((prev) => !prev)}>
                  <XStack py={12} items="center" justify="space-between">
                    <Text
                      color="color"
                      fontSize={13}
                      fontWeight="600"
                    >
                      View Original SMS
                    </Text>
                    <SymbolView
                      name={
                        showOriginalSms
                          ? {
                              ios: "chevron.up",
                              android: "expand_less",
                              web: "expand_less",
                            }
                          : {
                              ios: "chevron.down",
                              android: "expand_more",
                              web: "expand_more",
                            }
                      }
                      size={14}
                      tintColor={theme["placeholder-color"]?.val}
                    />
                  </XStack>
                </Pressable>

                {showOriginalSms ? (
                  <Card
                    bg="background"
                    borderColor="border-color"
                    borderWidth={1}
                    p={12}
                    gap={6}
                    mb={6}
                  >
                    {sourceSmsRecord ? (
                      <>
                        <Text
                          color="placeholder-color"
                          fontSize={11}
                          fontWeight="600"
                        >
                          Sender: {sourceSmsRecord.sender_address ?? "Unknown"}
                        </Text>
                        <RNText
                          selectable
                          textBreakStrategy="simple"
                          style={{
                            color: theme.color?.val,
                            fontSize: 13,
                            lineHeight: 19,
                          }}
                        >
                          {formatOriginalSmsForDisplay(sourceSmsRecord.body)}
                        </RNText>
                      </>
                    ) : (
                      <Text color="placeholder-color" fontSize={13}>
                        Original SMS is not stored on this device for this
                        transaction.
                      </Text>
                    )}
                  </Card>
                ) : null}

                <Separator borderColor="border-color" />

                {/* Categories */}
                <Pressable
                  disabled={isSelfTransfer}
                  onPress={() => onRequestCategorize(transaction)}
                >
                  <XStack py={12} items="center" justify="space-between">
                    <Text color="placeholder-color" fontSize={13}>
                      Categories
                    </Text>
                    <XStack items="center" gap={6}>
                      <Text
                        color="color"
                        fontSize={13}
                        fontWeight="600"
                      >
                        {categoryLabel}
                      </Text>
                      {!isSelfTransfer ? (
                        <SymbolView
                          name={{
                            ios: "chevron.right",
                            android: "chevron_right",
                            web: "chevron_right",
                          }}
                          size={13}
                          tintColor={theme["placeholder-color"]?.val}
                        />
                      ) : null}
                    </XStack>
                  </XStack>
                </Pressable>

                <Separator borderColor="border-color" />

                {/* Reason / Note */}
                <YStack py={10} gap={8}>
                  <Text color="placeholder-color" fontSize={13}>
                    Reason
                  </Text>
                  <XStack gap={8} items="center">
                    <Input
                      flex={1}
                      value={noteInput}
                      onChangeText={(text) => {
                        setNoteInput(text);
                        setNoteSaved(false);
                      }}
                      placeholder="Add a reason or note"
                      placeholderTextColor={theme["placeholder-color"]?.val as never}
                      bg="background-hover"
                      borderColor="border-color"
                      color="color"
                    />
                    <Button
                      bg="background-hover"
                      borderColor="border-color"
                      borderWidth={1}
                      onPress={handleSaveReason}
                    >
                      <Text color="color" fontWeight="600">
                        {noteSaved ? "Saved" : "Save"}
                      </Text>
                    </Button>
                  </XStack>
                </YStack>

                <YStack mt={12} gap={8}>
                  {confirmDelete ? (
                    <XStack gap={10}>
                      <Button
                        flex={1}
                        bg="background-hover"
                        borderColor="border-color"
                        borderWidth={1}
                        onPress={() => setConfirmDelete(false)}
                      >
                        <Text
                          color="color"
                          fontWeight="700"
                        >
                          Cancel
                        </Text>
                      </Button>
                      <Button
                        flex={1}
                        bg="red"
                        onPress={handleDelete}
                      >
                        <Text color="white" fontWeight="700">
                          Confirm Delete
                        </Text>
                      </Button>
                    </XStack>
                  ) : (
                    <Button
                      bg="transparent"
                      borderColor="red"
                      borderWidth={1}
                      onPress={() => setConfirmDelete(true)}
                    >
                      <Text color="red" fontWeight="700">
                        Delete transaction
                      </Text>
                    </Button>
                  )}
                </YStack>
              </YStack>
            </ScrollView>
          </YStack>
        </Sheet.Container>
      </Sheet>
    );
  },
);
