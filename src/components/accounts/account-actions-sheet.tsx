import { useState } from "react";
import { Pressable } from "react-native";
import { Button, Separator, Sheet, Text, XStack, YStack } from "tamagui";

import { CASH_CONSTANTS } from "@/constants/cash_constants";
import type { Account } from "@/models/account";
import {
  deleteAccount,
  setDefaultAccount,
  updateAccountPreferences,
} from "@/repositories/account_repository";

export interface AccountActionsSheetProps {
  readonly open: boolean;
  readonly account: Account | null;
  readonly bankAccountCount: number;
  readonly onOpenChange: (open: boolean) => void;
  readonly onViewTransactions?: (account: Account) => void;
  readonly onReparseAccount?: (account: Account) => void;
}

export function AccountActionsSheet({
  open,
  account,
  bankAccountCount,
  onOpenChange,
  onViewTransactions,
  onReparseAccount,
}: AccountActionsSheetProps) {
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setConfirmingRemove(false);
    }
    onOpenChange(nextOpen);
  };

  if (!account) return null;

  const isCash = account.bank_id === CASH_CONSTANTS.BANK_ID;
  const accountLabel = isCash ? "Cash Wallet" : account.account_number_masked;
  const holderLabel = isCash ? "Personal funds" : account.account_holder_name;

  const handleToggleInclude = () => {
    if (account.is_dormant) return;
    updateAccountPreferences({
      accountId: account.id,
      bankId: account.bank_id,
      businessId: account.business_id,
      branchId: account.branch_id,
      includeInTotals: !account.include_in_totals,
    });
    onOpenChange(false);
  };

  const handleToggleDormant = () => {
    updateAccountPreferences({
      accountId: account.id,
      bankId: account.bank_id,
      businessId: account.business_id,
      branchId: account.branch_id,
      isDormant: !account.is_dormant,
    });
    onOpenChange(false);
  };

  const handleSetDefault = () => {
    if (account.is_default || bankAccountCount <= 1) return;
    setDefaultAccount({
      accountId: account.id,
      bankId: account.bank_id,
      businessId: account.business_id,
      branchId: account.branch_id,
    });
    onOpenChange(false);
  };

  const handleConfirmRemove = () => {
    deleteAccount({
      accountId: account.id,
      bankId: account.bank_id,
      businessId: account.business_id,
      branchId: account.branch_id,
    });
    setConfirmingRemove(false);
    onOpenChange(false);
  };

  return (
    <Sheet
      modal
      open={open}
      onOpenChange={handleOpenChange}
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
        <YStack gap={12}>
          <YStack gap={2}>
            <Text
              color="color"
              fontSize={18}
              fontWeight="700"
            >
              {accountLabel}
            </Text>
            <Text color="placeholder-color" fontSize={13}>
              {holderLabel}
            </Text>
          </YStack>

          <Separator borderColor="border-color" />

          {confirmingRemove ? (
            <YStack gap={12} py={4}>
              <Text
                color="color"
                fontSize={15}
                fontWeight="700"
              >
                Remove {account.account_number_masked}?
              </Text>
              <Text color="placeholder-color" fontSize={13}>
                This removes the account registration from this device. Existing
                transactions remain in your ledger.
              </Text>
              <XStack gap={10}>
                <Button
                  flex={1}
                  bg="background-hover"
                  borderColor="border-color"
                  borderWidth={1}
                  onPress={() => setConfirmingRemove(false)}
                >
                  <Text color="placeholder-color" fontWeight="600">
                    Cancel
                  </Text>
                </Button>
                <Button
                  flex={1}
                  accessibilityLabel="Confirm Remove Account"
                  bg="red"
                  onPress={handleConfirmRemove}
                >
                  <Text color="white" fontWeight="700">
                    Confirm Remove
                  </Text>
                </Button>
              </XStack>
            </YStack>
          ) : (
            <YStack gap={4}>
              <ActionRow
                label="View transactions"
                onPress={() => {
                  onOpenChange(false);
                  onViewTransactions?.(account);
                }}
              />

              {!isCash ? (
                <>
                  <ActionRow
                    label="Reparse transactions"
                    onPress={() => {
                      onOpenChange(false);
                      onReparseAccount?.(account);
                    }}
                  />
                  <ActionRow
                    label={
                      account.is_dormant
                        ? "Excluded while account is dormant"
                        : account.include_in_totals
                          ? "Exclude from total balance"
                          : "Include in total balance"
                    }
                    disabled={account.is_dormant}
                    onPress={handleToggleInclude}
                  />
                  <ActionRow
                    label={
                      account.is_dormant
                        ? "Mark account as active"
                        : "Mark account as dormant"
                    }
                    onPress={handleToggleDormant}
                  />
                  <ActionRow
                    label={
                      account.is_default || bankAccountCount <= 1
                        ? "Default account"
                        : "Set as default"
                    }
                    disabled={account.is_default || bankAccountCount <= 1}
                    onPress={handleSetDefault}
                  />
                  <Separator borderColor="border-color" my={4} />
                  <ActionRow
                    label="Remove Account"
                    tone="danger"
                    onPress={() => setConfirmingRemove(true)}
                  />
                </>
              ) : null}
            </YStack>
          )}
        </YStack>
      </Sheet.Container>
    </Sheet>
  );
}

function ActionRow({
  label,
  disabled = false,
  tone = "default",
  onPress,
}: {
  readonly label: string;
  readonly disabled?: boolean;
  readonly tone?: "default" | "danger";
  readonly onPress: () => void;
}) {
  const color = disabled
    ? "placeholder-color"
    : tone === "danger"
      ? "red"
      : "color";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ paddingVertical: 12, paddingHorizontal: 4 }}
    >
      <Text color={color} fontSize={15} fontWeight="600">
        {label}
      </Text>
    </Pressable>
  );
}
