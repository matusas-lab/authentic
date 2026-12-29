/**
 * account_transaction_reparse_service.ts
 *
 * Functional TypeScript port of Totals' `AccountTransactionReparseService`
 * (`app/lib/services/account_transaction_reparse_service.dart`).
 *
 * Reprocesses stored `failed_parses` and historical inbox SMS batches,
 * reconciles duplicates within Totals' 2-minute (120,000 ms) source-anchored
 * window, guards ATM Cash Wallet counterparts against double creation, and
 * reconciles chronological running balances across reparsed transactions.
 */

import {
  OrderBy,
  SmsColumn,
  SmsFilter,
  type SmsMessage,
  Sort,
  classifySmsReadFailure,
  scanInboxSmsInBatches,
} from "../../modules/sms-reader";
import { CASH_CONSTANTS, buildAtmReference } from "../constants/cash_constants";
import type { Account } from "../models/account";
import {
  type AccountReparseFormValues,
  OTHER_TRANSACTIONS_KEY,
  resolveReparseStartDate,
} from "../models/account_reparse_form";
import type { Bank } from "../models/bank";
import type { SmsPattern } from "../models/sms_pattern";
import {
  type Transaction,
  automaticOwnerAssignment,
  copyTransactionWith,
  createTransaction,
  displayReference,
  hasManualOwnerAssignment,
} from "../models/transaction";
import type { FailedParseEntry } from "../providers/failed_parse_provider";
import {
  getAccountsForBank,
  saveAccount,
} from "../repositories/account_repository";
import {
  getActiveBusiness,
  initializeDefaultBusinessContext,
} from "../repositories/business_repository";
import {
  deleteFailedParse,
  deleteFailedParsesByIds,
  getAllFailedParses,
} from "../repositories/failed_parse_repository";
import {
  deleteTransactionsByReferences,
  getAllTransactions,
  getTransactionByReference,
  upsertTransaction,
} from "../repositories/transaction_repository";
import {
  canonicalAccountNumber,
  registeredAccountNumbersMatch,
  resolveSmsOwnershipWithSource,
} from "../utils/account_identity";
import { findBestBankForSenderAddress } from "../utils/bank_sender_matcher";
import { extractTransactionDetails } from "../utils/pattern_parser";
import {
  isTelebirrAirtimeReceipt,
  isTelebirrAtmAuthorization,
  telebirrAirtimeReceiptReference,
  telebirrAtmAuthorizationCode,
} from "../utils/sms_message_classifier";
import {
  canonicalSmsReference,
  createSmsTransactionSource,
  scopeSmsReference,
} from "../utils/sms_transaction_source";
import { getBanks } from "./bank_config_service";
import { syncCatalogs } from "./catalog_sync_service";
import { cleanSmsText, getPatterns } from "./sms_config_services";
import {
  ParseStatus,
  type SmsIngestionPorts,
  bankById,
  createCashTransactionForAtmWithdrawal,
  isAtmWithdrawal,
  looksLikeTransactionMessage,
  retryFailedParse,
  sanitizeAmount,
} from "./sms_service";

export const SOURCE_ANCHORED_DUPLICATE_WINDOW_MS = 120_000; // 2 minutes
const UNMATCHED_PARSED_MESSAGES_KEY = "__unmatched__";

export interface AccountTransactionReparseResult {
  unsupported: boolean;
  permissionDenied: boolean;
  errorMessage: string | null;
  scannedMessages: number;
  parsedMessages: number;
  matchedTransactions: number;
  updatedTransactions: number;
  importedTransactions: number;
  categorizedTransactions: number;
  addedReceiptLinks: number;
  removedDuplicateTransactions: number;
  repairedLegacyDirections: number;
  resolvedFailedParses: number;
  importedTransactionDetails: Transaction[];
  removedDuplicateTransactionDetails: Transaction[];
}

export interface ReparseFailedParsesResult {
  scannedFailedParses: number;
  resolvedFailedParses: number;
  importedTransactions: number;
  remainingFailedParses: number;
  importedTransactionDetails: Transaction[];
}

export interface ReparseAccountTransactionsParams {
  bankId: number;
  accountNumber: string;
  transactions?: readonly Transaction[];
  unmatchedOnly?: boolean;
  startDate?: Date | null;
  refreshExistingTransactions?: boolean;
  importMissedTransactions?: boolean;
  applyAutoCategorization?: boolean;
  reprocessFailedParses?: boolean;
  ports?: SmsIngestionPorts;
  onProgress?: (stage: string, progress: number) => Promise<void> | void;
}

interface ParsedSourceSmsTransaction {
  transaction: Transaction;
  sourceKey: string;
  referenceKey: string | null;
  messageDate: Date | null;
}

interface ParsedBankSmsMessage {
  message: SmsMessage;
  body: string;
  address: string;
  messageDate: Date | null;
  transaction: Transaction;
  sourceKey: string | null;
  referenceKey: string | null;
  ownerAccountNumber: string | null;
}

interface PreparedBankSmsScan {
  scannedMessages: number;
  parsedMessages: ParsedBankSmsMessage[];
  parsedMessagesByTarget: Map<string, ParsedBankSmsMessage[]>;
  obsoleteTelebirrCreditReferences: Set<string>;
  obsoleteTelebirrDebitReferences: Set<string>;
}

interface SourceDuplicateCleanupResult {
  updatedReferences: Set<string>;
  linkAddedReferences: Set<string>;
  removedDuplicateTransactions: number;
  removedDuplicateTransactionDetails: Transaction[];
}

function createEmptyReparseResult(
  overrides: Partial<AccountTransactionReparseResult> = {},
): AccountTransactionReparseResult {
  return {
    unsupported: false,
    permissionDenied: false,
    errorMessage: null,
    scannedMessages: 0,
    parsedMessages: 0,
    matchedTransactions: 0,
    updatedTransactions: 0,
    importedTransactions: 0,
    categorizedTransactions: 0,
    addedReceiptLinks: 0,
    removedDuplicateTransactions: 0,
    repairedLegacyDirections: 0,
    resolvedFailedParses: 0,
    importedTransactionDetails: [],
    removedDuplicateTransactionDetails: [],
    ...overrides,
  };
}

function normalizeText(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

function parseNumericBalance(
  value: number | string | null | undefined,
): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const cleaned = value.replace(/[^0-9.-]/g, "");
    if (!cleaned) return null;
    const parsed = Number.parseFloat(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parsedMessagesTargetKey(bank: Bank, accountNumber: string): string {
  const canonical = canonicalAccountNumber(bank, accountNumber);
  return `account:${canonical ?? accountNumber.trim()}`;
}

function logicalLegKey(tx: Transaction): string | null {
  const ref = canonicalSmsReference({
    bankId: tx.bank_id,
    storedReference: tx.reference,
  });
  if (!ref) return null;
  const type = (tx.type ?? "").trim().toUpperCase();
  return `${tx.bank_id}|${type}|${ref}`;
}

function sourceKeyFromTransaction(tx: Transaction): string | null {
  const fp = normalizeText(tx.source_fingerprint);
  if (fp) return `fp:${fp}`;
  const msgId = normalizeText(tx.source_message_id);
  if (msgId) return `msg:${msgId}`;
  return null;
}

function sameTransactionType(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  return (a ?? "").trim().toUpperCase() === (b ?? "").trim().toUpperCase();
}

function sameParsedBalance(
  a: number | null | undefined,
  b: number | null | undefined,
): boolean {
  const numA = parseNumericBalance(a);
  const numB = parseNumericBalance(b);
  if (numA === null || numB === null) return false;
  return Math.abs(numA - numB) <= 0.01;
}

function transactionIsNearParsedSmsDate(
  tx: Transaction,
  messageDate: Date | null,
): boolean {
  if (!messageDate) return false;
  const txTime = Date.parse(tx.captured_at);
  if (!Number.isFinite(txTime)) return false;
  return (
    Math.abs(txTime - messageDate.getTime()) <=
    SOURCE_ANCHORED_DUPLICATE_WINDOW_MS
  );
}

function transactionFallsInReparseRange(
  tx: Transaction,
  startDate: Date | null | undefined,
): boolean {
  if (!startDate) return true;
  const txTime = Date.parse(tx.captured_at);
  if (!Number.isFinite(txTime)) return false;
  return txTime >= startDate.getTime();
}

function legacySourceLookupKey(
  tx: Transaction,
  amountOffset = 0,
  balanceOffset = 0,
): string | null {
  const balance = parseNumericBalance(tx.current_balance);
  if (balance === null) return null;
  const normalizedType = (tx.type ?? "").trim().toUpperCase();
  const amountUnits = Math.round(tx.amount * 10000) + amountOffset;
  const balanceUnits = Math.round(balance * 10000) + balanceOffset;
  return `${tx.bank_id}|${normalizedType}|${amountUnits}|${balanceUnits}`;
}

function transactionBelongsToAccount(
  tx: Transaction,
  bank: Bank,
  accountNumber: string,
  bankAccounts: readonly Account[],
): boolean {
  if (tx.bank_id !== bank.id) return false;
  const candidateAccount =
    normalizeText(tx.owner_account_number) ?? normalizeText(tx.account_number);
  if (!candidateAccount) return false;
  return registeredAccountNumbersMatch(bank, accountNumber, candidateAccount);
}

function transactionIsUnmatchedForBank(
  tx: Transaction,
  bank: Bank,
  bankAccounts: readonly Account[],
): boolean {
  if (tx.bank_id !== bank.id) return false;
  const owner = normalizeText(tx.owner_account_number);
  if (!owner) return true;
  return !bankAccounts.some((acc) =>
    registeredAccountNumbersMatch(bank, acc.account_number_masked, owner),
  );
}

function transactionCanBeReconciledToTargetAccount(
  tx: Transaction,
  bank: Bank,
  accountNumber: string,
  bankAccounts: readonly Account[],
): boolean {
  if (tx.bank_id !== bank.id) return false;
  if (transactionBelongsToAccount(tx, bank, accountNumber, bankAccounts)) {
    return true;
  }
  const owner = normalizeText(tx.owner_account_number);
  if (owner) return false;
  const parsedAccount = normalizeText(tx.account_number);
  if (!parsedAccount) return true;
  return registeredAccountNumbersMatch(bank, accountNumber, parsedAccount);
}

function sameSourceMessageId(tx: Transaction, parsed: Transaction): boolean {
  if (tx.source_type !== "sms" || parsed.source_type !== "sms") {
    return false;
  }
  const txMsgId = normalizeText(tx.source_message_id);
  const parsedMsgId = normalizeText(parsed.source_message_id);
  const txFp = normalizeText(tx.source_fingerprint);
  const parsedFp = normalizeText(parsed.source_fingerprint);
  if (txFp && parsedFp && txFp !== parsedFp) {
    return false;
  }
  return txMsgId !== null && txMsgId === parsedMsgId;
}

function transactionMatchesParsedSmsSource(
  tx: Transaction,
  parsed: ParsedSourceSmsTransaction,
  params: {
    bank: Bank;
    accountNumber: string;
    bankAccounts: readonly Account[];
    unmatchedOnly: boolean;
  },
): boolean {
  const txSourceKey = sourceKeyFromTransaction(tx);
  if (txSourceKey && txSourceKey === parsed.sourceKey) {
    return true;
  }
  if (sameSourceMessageId(tx, parsed.transaction)) {
    return true;
  }
  const txRefKey = logicalLegKey(tx);
  if (parsed.referenceKey && txRefKey === parsed.referenceKey) {
    return true;
  }
  if (tx.bank_id !== parsed.transaction.bank_id) return false;
  if (!sameTransactionType(tx.type, parsed.transaction.type)) return false;
  if (Math.abs(tx.amount - parsed.transaction.amount) > 0.0001) return false;
  if (
    !sameParsedBalance(tx.current_balance, parsed.transaction.current_balance)
  ) {
    return false;
  }

  if (params.unmatchedOnly) {
    if (!transactionIsUnmatchedForBank(tx, params.bank, params.bankAccounts)) {
      return false;
    }
  } else if (
    !transactionCanBeReconciledToTargetAccount(
      tx,
      params.bank,
      params.accountNumber,
      params.bankAccounts,
    )
  ) {
    return false;
  }

  return transactionIsNearParsedSmsDate(tx, parsed.messageDate);
}

function transactionDetailScore(tx: Transaction): number {
  let score = 0;
  if (normalizeText(tx.reference)) score += 10;
  if (tx.current_balance != null) score += 20;
  if (normalizeText(tx.creditor)) score += 5;
  if (normalizeText(tx.transaction_link)) score += 5;
  if (normalizeText(tx.category_id)) score += 15;
  if (normalizeText(tx.source_fingerprint)) score += 10;
  if (normalizeText(tx.source_message_id)) score += 10;
  if (normalizeText(tx.owner_account_number)) score += 10;
  return score;
}

function sourceKeeperScore(
  tx: Transaction,
  parsed: ParsedSourceSmsTransaction,
): number {
  let score = transactionDetailScore(tx);
  const ref = tx.reference ?? "";
  if (hasManualOwnerAssignment(tx)) score += 10000;
  if (logicalLegKey(tx) === parsed.referenceKey) score += 1000;
  if (sourceKeyFromTransaction(tx) === parsed.sourceKey) score += 500;
  if (normalizeText(tx.owner_account_number)) score += 200;
  if (ref.trim() !== displayReference(tx)) score += 100;
  // Prefer official references over synthetic timestamps/FALLBACK refs
  if (!ref.startsWith("FALLBACK_") && !ref.startsWith("SYNTH_")) {
    score += 300;
  }
  return score;
}

function selectSourceBackedKeeper(
  transactions: readonly Transaction[],
  parsed: ParsedSourceSmsTransaction,
): Transaction {
  let keeper = transactions[0];
  for (let i = 1; i < transactions.length; i += 1) {
    const candidate = transactions[i];
    if (
      sourceKeeperScore(candidate, parsed) > sourceKeeperScore(keeper, parsed)
    ) {
      keeper = candidate;
    }
  }
  return keeper;
}

function mergeParsedFields(
  existing: Transaction,
  reparsed: Transaction,
): Transaction | null {
  const preserveManualOwner = hasManualOwnerAssignment(existing);
  const nextCreditor = normalizeText(reparsed.creditor) ?? existing.creditor;
  const nextReceiver = normalizeText(reparsed.receiver) ?? existing.receiver;
  const nextAccountNumber =
    normalizeText(reparsed.account_number) ?? existing.account_number;
  const nextBalance = reparsed.current_balance ?? existing.current_balance;
  const nextLink =
    normalizeText(existing.transaction_link) ??
    normalizeText(reparsed.transaction_link);
  const nextSourceType = existing.source_type ?? reparsed.source_type;
  const nextSourceMessageId =
    existing.source_message_id ?? reparsed.source_message_id;
  const nextSourceFingerprint =
    existing.source_fingerprint ?? reparsed.source_fingerprint;
  const nextOwnerAccountNumber = preserveManualOwner
    ? existing.owner_account_number
    : (normalizeText(reparsed.owner_account_number) ??
      existing.owner_account_number);
  const nextOwnerAssignmentSource = preserveManualOwner
    ? existing.owner_assignment_source
    : (reparsed.owner_assignment_source ?? existing.owner_assignment_source);

  const changed =
    nextCreditor !== existing.creditor ||
    nextReceiver !== existing.receiver ||
    nextAccountNumber !== existing.account_number ||
    nextBalance !== existing.current_balance ||
    nextLink !== existing.transaction_link ||
    nextSourceType !== existing.source_type ||
    nextSourceMessageId !== existing.source_message_id ||
    nextSourceFingerprint !== existing.source_fingerprint ||
    nextOwnerAccountNumber !== existing.owner_account_number ||
    nextOwnerAssignmentSource !== existing.owner_assignment_source;

  if (!changed) return null;

  return copyTransactionWith(existing, {
    creditor: nextCreditor,
    receiver: nextReceiver,
    account_number: nextAccountNumber,
    current_balance: nextBalance,
    transaction_link: nextLink,
    source_type: nextSourceType,
    source_message_id: nextSourceMessageId,
    source_fingerprint: nextSourceFingerprint,
    owner_account_number: nextOwnerAccountNumber,
    owner_assignment_source: nextOwnerAssignmentSource,
  });
}

function mergeSourceBackedTransactions(params: {
  keeper: Transaction;
  matches: readonly Transaction[];
  parsed: Transaction;
}): Transaction {
  let merged = mergeParsedFields(params.keeper, params.parsed) ?? params.keeper;

  for (const candidate of params.matches) {
    if (candidate.id === params.keeper.id) continue;
    if (!merged.category_id && candidate.category_id) {
      merged = copyTransactionWith(merged, {
        category_id: candidate.category_id,
        category_ids: candidate.category_ids,
      });
    }
    if (!merged.transaction_link && candidate.transaction_link) {
      merged = copyTransactionWith(merged, {
        transaction_link: candidate.transaction_link,
      });
    }
    if (
      !hasManualOwnerAssignment(merged) &&
      hasManualOwnerAssignment(candidate)
    ) {
      merged = copyTransactionWith(merged, {
        owner_account_number: candidate.owner_account_number,
        owner_assignment_source: candidate.owner_assignment_source,
      });
    }
  }

  return merged;
}

async function scanBankMessagesOnce(params: {
  bank: Bank;
  banks: readonly Bank[];
  relevantPatterns: readonly SmsPattern[];
  bankAccounts: readonly Account[];
  businessId: string;
  startDate?: Date | null;
  ports?: SmsIngestionPorts;
  onProgress?: (stage: string, progress: number) => Promise<void> | void;
}): Promise<PreparedBankSmsScan> {
  await params.onProgress?.("Fetching bank messages...", 0.08);
  const sinceTimestamp = params.startDate?.getTime();
  const filter =
    sinceTimestamp != null
      ? SmsFilter.where(SmsColumn.DATE).greaterThanOrEqualTo(
          sinceTimestamp.toString(),
        )
      : undefined;

  let scannedMessages = 0;
  const parsedMessages: ParsedBankSmsMessage[] = [];
  const parsedMessagesByTarget = new Map<string, ParsedBankSmsMessage[]>();
  const obsoleteTelebirrCreditReferences = new Set<string>();
  const obsoleteTelebirrDebitReferences = new Set<string>();

  await scanInboxSmsInBatches({
    columns: [
      SmsColumn.ID,
      SmsColumn.ADDRESS,
      SmsColumn.BODY,
      SmsColumn.DATE,
      SmsColumn.DATE_SENT,
      SmsColumn.SUBSCRIPTION_ID,
    ],
    ...(filter ? { filter } : {}),
    sortOrder: [new OrderBy(SmsColumn.DATE, Sort.DESC)],
    batchSize: 50,
    collectResults: false,
    ...(params.ports?.inboxReader ? { reader: params.ports.inboxReader } : {}),
    onBatch: async (batch, batchIndex) => {
      const bankBatch = batch.filter(
        (msg) =>
          findBestBankForSenderAddress(msg.originatingAddress, [
            params.bank,
          ]) !== null &&
          (sinceTimestamp == null || (msg.timestamp ?? 0) >= sinceTimestamp),
      );
      if (bankBatch.length === 0) return;

      const stageProgress = Math.min(0.68, 0.12 + batchIndex * 0.08);
      await params.onProgress?.("Scanning bank messages...", stageProgress);

      for (const message of bankBatch) {
        const body = message.body;
        const address = message.originatingAddress;
        if (!body || !address) continue;
        const msgIndex = scannedMessages;
        scannedMessages += 1;

        if (params.bank.id === 6 && isTelebirrAtmAuthorization(body)) {
          const code = telebirrAtmAuthorizationCode(body);
          if (code) {
            obsoleteTelebirrDebitReferences.add(
              canonicalSmsReference({ bankId: 6, storedReference: code }),
            );
          }
          continue;
        }

        if (params.bank.id === 6 && isTelebirrAirtimeReceipt(body)) {
          const ref = telebirrAirtimeReceiptReference(body);
          if (ref) {
            obsoleteTelebirrCreditReferences.add(
              canonicalSmsReference({ bankId: 6, storedReference: ref }),
            );
          }
          continue;
        }

        const messageDate =
          typeof message.timestamp === "number" &&
          Number.isFinite(message.timestamp)
            ? new Date(message.timestamp)
            : null;
        const cleanedBody = (
          params.ports?.config?.cleanSmsText ?? cleanSmsText
        )(body);

        const details = await extractTransactionDetails(
          cleanedBody,
          address,
          messageDate,
          params.relevantPatterns,
          { banks: params.banks },
        );
        if (!details) {
          if (__DEV__ && looksLikeTransactionMessage(body)) {
            console.log(
              `debug: ReparseFailedParse sender=${address} bankId=${params.bank.id} reason="No matching pattern found" body=${JSON.stringify(body)}`,
            );
          }
          continue;
        }

        const parsedBankId =
          typeof details.bankId === "number" ? details.bankId : params.bank.id;
        const source = createSmsTransactionSource(
          {
            ...(message.id != null ? { id: message.id } : {}),
            originatingAddress: address,
            body,
            ...(message.timestamp != null
              ? { timestamp: message.timestamp }
              : {}),
          },
          parsedBankId,
        );
        const scopedRef = scopeSmsReference({
          bankId: parsedBankId,
          reference: details.reference,
          transactionType: details.type,
        });
        const ownership = resolveSmsOwnershipWithSource({
          bank: params.bank,
          accounts: params.bankAccounts,
          messageBody: body,
          parsedAccountNumber: details.accountNumber,
          sourceSubscriptionId: message.subscriptionId,
        });

        const ownerAccountNumber =
          ownership?.account.account_number_masked ?? null;
        const parsedBalance = parseNumericBalance(details.currentBalance);
        if (__DEV__) {
          console.log(
            `debug: ReparseResult bankId=${parsedBankId} ref=${scopedRef} type=${details.type ?? "?"} amount=${details.amount ?? "null"} balance=${parsedBalance ?? "null"} parsed_account=${details.accountNumber ?? "none"} matched_owner=${ownerAccountNumber ?? "unmatched"}`,
          );
        }
        const tx = createTransaction({
          business_id: params.businessId,
          account_id: ownership?.account.id ?? null,
          bank_id: parsedBankId,
          reference: scopedRef || `REPARSE_${Date.now()}_${msgIndex}`,
          amount: details.amount ?? 0,
          type: details.type,
          creditor: details.creditor ?? details.receiver ?? null,
          receiver: details.receiver ?? null,
          account_number: details.accountNumber ?? null,
          owner_account_number: ownerAccountNumber,
          owner_assignment_source: ownership ? automaticOwnerAssignment : null,
          current_balance: parsedBalance,
          service_charge: details.serviceCharge ?? null,
          vat: details.vat ?? null,
          disaster_recovery: details.disasterRecovery ?? null,
          total_amount: details.totalAmount ?? null,
          transaction_link: details.transactionLink ?? null,
          source_type: source.sourceType,
          source_message_id: source.sourceMessageId ?? null,
          source_fingerprint:
            source.sourceFingerprint ??
            `reparse-fp-${params.bank.id}-${msgIndex}`,
          source_subscription_id:
            message.subscriptionId != null && message.subscriptionId >= 0
              ? message.subscriptionId
              : null,
          captured_at: (messageDate ?? new Date()).toISOString(),
        });

        const parsedEntry: ParsedBankSmsMessage = {
          message,
          body,
          address,
          messageDate,
          transaction: tx,
          sourceKey: sourceKeyFromTransaction(tx),
          referenceKey: logicalLegKey(tx),
          ownerAccountNumber,
        };
        parsedMessages.push(parsedEntry);

        if (parsedBankId === params.bank.id) {
          const targetKey = ownerAccountNumber
            ? parsedMessagesTargetKey(params.bank, ownerAccountNumber)
            : UNMATCHED_PARSED_MESSAGES_KEY;
          const list = parsedMessagesByTarget.get(targetKey) ?? [];
          list.push(parsedEntry);
          parsedMessagesByTarget.set(targetKey, list);
        }
      }
    },
  });

  if (scannedMessages === 0) {
    await params.onProgress?.("No bank messages found.", 0.7);
  }

  return {
    scannedMessages,
    parsedMessages,
    parsedMessagesByTarget,
    obsoleteTelebirrCreditReferences,
    obsoleteTelebirrDebitReferences,
  };
}

function resolveSourceBackedDuplicatesForAccount(params: {
  bank: Bank;
  accountNumber: string;
  bankAccounts: readonly Account[];
  parsedSmsTransactions: readonly ParsedSourceSmsTransaction[];
  businessId: string;
  startDate?: Date | null;
  unmatchedOnly: boolean;
}): SourceDuplicateCleanupResult {
  if (params.parsedSmsTransactions.length === 0) {
    return {
      updatedReferences: new Set(),
      linkAddedReferences: new Set(),
      removedDuplicateTransactions: 0,
      removedDuplicateTransactionDetails: [],
    };
  }

  const parsedBySourceKey = new Map<string, ParsedSourceSmsTransaction>();
  for (const parsed of params.parsedSmsTransactions) {
    if (!parsedBySourceKey.has(parsed.sourceKey)) {
      parsedBySourceKey.set(parsed.sourceKey, parsed);
    }
  }

  const parsedByMessageId = new Map<string, ParsedSourceSmsTransaction[]>();
  const parsedByReferenceKey = new Map<string, ParsedSourceSmsTransaction[]>();
  const parsedByLegacyFields = new Map<string, ParsedSourceSmsTransaction[]>();

  for (const parsed of parsedBySourceKey.values()) {
    const msgId = normalizeText(parsed.transaction.source_message_id);
    if (msgId) {
      const arr = parsedByMessageId.get(msgId) ?? [];
      arr.push(parsed);
      parsedByMessageId.set(msgId, arr);
    }
    if (parsed.referenceKey) {
      const arr = parsedByReferenceKey.get(parsed.referenceKey) ?? [];
      arr.push(parsed);
      parsedByReferenceKey.set(parsed.referenceKey, arr);
    }
    const legacyKey = legacySourceLookupKey(parsed.transaction);
    if (legacyKey) {
      const arr = parsedByLegacyFields.get(legacyKey) ?? [];
      arr.push(parsed);
      parsedByLegacyFields.set(legacyKey, arr);
    }
  }

  const candidateTransactions = getAllTransactions(params.businessId)
    .filter((tx) =>
      params.unmatchedOnly
        ? transactionIsUnmatchedForBank(tx, params.bank, params.bankAccounts)
        : transactionCanBeReconciledToTargetAccount(
            tx,
            params.bank,
            params.accountNumber,
            params.bankAccounts,
          ),
    )
    .filter((tx) => transactionFallsInReparseRange(tx, params.startDate));

  if (candidateTransactions.length === 0) {
    return {
      updatedReferences: new Set(),
      linkAddedReferences: new Set(),
      removedDuplicateTransactions: 0,
      removedDuplicateTransactionDetails: [],
    };
  }

  const matchesBySourceKey = new Map<string, Transaction[]>();

  for (const tx of candidateTransactions) {
    let matches: ParsedSourceSmsTransaction[] = [];
    const txSourceKey = sourceKeyFromTransaction(tx);
    const direct = txSourceKey ? parsedBySourceKey.get(txSourceKey) : undefined;
    if (direct) {
      matches = [direct];
    } else {
      const msgId = normalizeText(tx.source_message_id);
      if (msgId) {
        matches = (parsedByMessageId.get(msgId) ?? []).filter((parsed) =>
          sameSourceMessageId(tx, parsed.transaction),
        );
      }
    }

    if (matches.length === 0) {
      const refKey = logicalLegKey(tx);
      if (refKey) {
        matches = [...(parsedByReferenceKey.get(refKey) ?? [])];
      }
    }

    if (matches.length === 0) {
      const legacyCandidates = new Map<string, ParsedSourceSmsTransaction>();
      for (let amountOffset = -1; amountOffset <= 1; amountOffset += 1) {
        for (let balanceOffset = -1; balanceOffset <= 1; balanceOffset += 1) {
          const legacyKey = legacySourceLookupKey(
            tx,
            amountOffset,
            balanceOffset,
          );
          if (!legacyKey) continue;
          for (const parsed of parsedByLegacyFields.get(legacyKey) ?? []) {
            legacyCandidates.set(parsed.sourceKey, parsed);
          }
        }
      }
      for (const parsed of legacyCandidates.values()) {
        if (
          transactionMatchesParsedSmsSource(tx, parsed, {
            bank: params.bank,
            accountNumber: params.accountNumber,
            bankAccounts: params.bankAccounts,
            unmatchedOnly: params.unmatchedOnly,
          })
        ) {
          matches.push(parsed);
        }
      }
    }

    if (matches.length !== 1) continue;
    const key = matches[0].sourceKey;
    const group = matchesBySourceKey.get(key) ?? [];
    group.push(tx);
    matchesBySourceKey.set(key, group);
  }

  const updatedReferences = new Set<string>();
  const linkAddedReferences = new Set<string>();
  const removedDuplicateTransactionDetails: Transaction[] = [];
  let removedDuplicateTransactions = 0;

  for (const [sourceKey, rawMatches] of matchesBySourceKey.entries()) {
    const parsed = parsedBySourceKey.get(sourceKey);
    if (!parsed || rawMatches.length === 0) continue;

    // Deduplicate identical references first
    const byRef = new Map<string, Transaction>();
    for (const tx of rawMatches) {
      const refKey = tx.reference ?? tx.id;
      const existing = byRef.get(refKey);
      if (
        !existing ||
        transactionDetailScore(tx) > transactionDetailScore(existing)
      ) {
        byRef.set(refKey, tx);
      }
    }
    const matches = Array.from(byRef.values());
    if (matches.length === 0) continue;

    const keeper = selectSourceBackedKeeper(matches, parsed);
    const mergedKeeper = mergeSourceBackedTransactions({
      keeper,
      matches,
      parsed: parsed.transaction,
    });

    const duplicateTransactions = matches.filter(
      (tx) => (tx.reference ?? tx.id) !== (keeper.reference ?? keeper.id),
    );
    const duplicateReferences = duplicateTransactions
      .map((tx) => tx.reference)
      .filter(
        (ref): ref is string => typeof ref === "string" && ref.length > 0,
      );

    if (mergedKeeper !== keeper) {
      upsertTransaction(mergedKeeper);
      updatedReferences.add(mergedKeeper.reference ?? mergedKeeper.id);
      if (
        !normalizeText(keeper.transaction_link) &&
        normalizeText(mergedKeeper.transaction_link)
      ) {
        linkAddedReferences.add(mergedKeeper.reference ?? mergedKeeper.id);
      }
    }

    if (duplicateReferences.length > 0) {
      const deletedCount = deleteTransactionsByReferences(
        duplicateReferences,
        params.businessId,
      );
      removedDuplicateTransactions += deletedCount;
      removedDuplicateTransactionDetails.push(...duplicateTransactions);
    }
  }

  return {
    updatedReferences,
    linkAddedReferences,
    removedDuplicateTransactions,
    removedDuplicateTransactionDetails,
  };
}

function reconcileChronologicalAccountBalances(params: {
  bank: Bank;
  accountNumber: string;
  bankAccounts: readonly Account[];
  businessId: string;
}): number {
  const accountTxs = getAllTransactions(params.businessId)
    .filter((tx) =>
      transactionBelongsToAccount(
        tx,
        params.bank,
        params.accountNumber,
        params.bankAccounts,
      ),
    )
    .sort((a, b) => a.captured_at.localeCompare(b.captured_at));

  if (accountTxs.length === 0) return 0;

  let runningBalance: number | null = null;
  let updatedCount = 0;
  let latestTx: Transaction | null = null;

  for (const tx of accountTxs) {
    const explicitBalance = parseNumericBalance(tx.current_balance);
    if (explicitBalance !== null) {
      runningBalance = explicitBalance;
      latestTx = tx;
    } else if (runningBalance !== null) {
      const signedDelta =
        (tx.type ?? "").trim().toUpperCase() === "CREDIT"
          ? tx.amount
          : -(tx.total_amount ?? tx.amount);
      runningBalance = Math.round((runningBalance + signedDelta) * 100) / 100;
      const updatedTx = copyTransactionWith(tx, {
        current_balance: runningBalance,
      });
      upsertTransaction(updatedTx);
      updatedCount += 1;
      latestTx = updatedTx;
    }
  }

  if (runningBalance !== null && latestTx) {
    const targetAccount = params.bankAccounts.find((acc) =>
      registeredAccountNumbersMatch(
        params.bank,
        params.accountNumber,
        acc.account_number_masked,
      ),
    );
    if (targetAccount) {
      const existingUpdatedAt = targetAccount.balance_updated_at
        ? Date.parse(targetAccount.balance_updated_at)
        : 0;
      const latestTime = Date.parse(latestTx.captured_at);
      if (
        targetAccount.balance !== runningBalance ||
        (Number.isFinite(latestTime) && latestTime >= existingUpdatedAt)
      ) {
        saveAccount({
          ...targetAccount,
          balance: runningBalance,
          settled_balance: runningBalance,
          balance_updated_at: latestTx.captured_at,
          updated_at: new Date().toISOString(),
        });
      }
    }
  }

  return updatedCount;
}

export interface RetrySingleFailedParseResult {
  resolved: boolean;
  status: (typeof ParseStatus)[keyof typeof ParseStatus];
  reason: string | null;
  transaction: Transaction | null;
}

export async function retrySingleFailedParse(
  entry: FailedParseEntry,
  options?: {
    skipAutoCategorization?: boolean;
    ports?: SmsIngestionPorts;
  },
): Promise<RetrySingleFailedParseResult> {
  const parsedDate = Date.parse(entry.received_at);
  const messageDate = Number.isFinite(parsedDate) ? new Date(parsedDate) : null;

  const outcome = await retryFailedParse(entry.body, entry.sender, {
    messageDate,
    skipAutoCategorization: options?.skipAutoCategorization ?? false,
    ports: options?.ports,
  });

  const resolved =
    outcome.status === ParseStatus.success ||
    outcome.status === ParseStatus.duplicate;

  if (resolved) {
    deleteFailedParse(entry.client_id);
  }

  return {
    resolved,
    status: outcome.status,
    reason: outcome.reason ?? null,
    transaction: outcome.transaction ?? null,
  };
}

export async function reparseFailedParses(options?: {
  bankId?: number;
  businessId?: string;
  skipAutoCategorization?: boolean;
  ports?: SmsIngestionPorts;
}): Promise<ReparseFailedParsesResult> {
  if (!options?.ports?.config?.getPatterns) {
    await syncCatalogs({ timeoutMs: 5_000 }).catch(() => {});
  }
  const businessId = options?.businessId ?? getActiveBusiness()?.id;
  const banks = await (options?.ports?.config?.getBanks ?? getBanks)({
    allowRemoteFetch: false,
  });
  const targetBank =
    options?.bankId != null ? bankById(banks, options.bankId) : null;

  const failedEntries = getAllFailedParses(businessId).filter((entry) => {
    if (!targetBank) return true;
    return findBestBankForSenderAddress(entry.sender, [targetBank]) !== null;
  });

  const resolvedClientIds: string[] = [];
  const importedTransactionDetails: Transaction[] = [];

  for (const entry of failedEntries) {
    const parsedDate = Date.parse(entry.received_at);
    const messageDate = Number.isFinite(parsedDate)
      ? new Date(parsedDate)
      : null;

    const outcome = await retryFailedParse(entry.body, entry.sender, {
      messageDate,
      skipAutoCategorization: options?.skipAutoCategorization ?? false,
      ports: options?.ports,
    });

    if (
      outcome.status === ParseStatus.success ||
      outcome.status === ParseStatus.duplicate
    ) {
      resolvedClientIds.push(entry.client_id);
      if (outcome.status === ParseStatus.success && outcome.transaction) {
        importedTransactionDetails.push(outcome.transaction);
      }
    }
  }

  deleteFailedParsesByIds(resolvedClientIds);

  return {
    scannedFailedParses: failedEntries.length,
    resolvedFailedParses: resolvedClientIds.length,
    importedTransactions: importedTransactionDetails.length,
    remainingFailedParses: getAllFailedParses(businessId).length,
    importedTransactionDetails,
  };
}

export async function reparseAccountTransactions(
  params: ReparseAccountTransactionsParams,
): Promise<AccountTransactionReparseResult> {
  if (params.bankId === CASH_CONSTANTS.BANK_ID) {
    return createEmptyReparseResult({
      unsupported: true,
      errorMessage: "Cash transactions do not have source SMS receipts.",
    });
  }

  const refreshExistingTransactions =
    params.refreshExistingTransactions ?? true;
  const importMissedTransactions = params.importMissedTransactions ?? true;
  const applyAutoCategorization = params.applyAutoCategorization ?? true;
  const reprocessFailed = params.reprocessFailedParses ?? true;
  const unmatchedOnly = params.unmatchedOnly ?? false;

  if (!refreshExistingTransactions && !importMissedTransactions) {
    return createEmptyReparseResult({
      errorMessage: "Choose at least one reparse action.",
    });
  }

  const businessId =
    getActiveBusiness()?.id ?? initializeDefaultBusinessContext().business.id;
  const banks = await (params.ports?.config?.getBanks ?? getBanks)({
    allowRemoteFetch: false,
  });
  const bank = bankById(banks, params.bankId);
  if (!bank) {
    return createEmptyReparseResult({
      errorMessage: `Bank ${params.bankId} not found.`,
    });
  }
  const patterns = await (params.ports?.config?.getPatterns ?? getPatterns)(
    false,
  );
  const relevantPatterns = patterns.filter((p) => p.bankId === params.bankId);

  if (relevantPatterns.length === 0) {
    return createEmptyReparseResult({
      errorMessage: "No parsing patterns are configured for this bank.",
    });
  }

  const bankAccounts = getAccountsForBank(params.bankId);

  let resolvedFailedParses = 0;
  const importedTransactionDetails: Transaction[] = [];
  const importedReferences = new Set<string>();

  try {
    if (reprocessFailed) {
      const failedResult = await reparseFailedParses({
        bankId: params.bankId,
        businessId,
        skipAutoCategorization: !applyAutoCategorization,
        ports: params.ports,
      });
      resolvedFailedParses = failedResult.resolvedFailedParses;
      for (const tx of failedResult.importedTransactionDetails) {
        const key = logicalLegKey(tx);
        if (key) importedReferences.add(key);
        importedTransactionDetails.push(tx);
      }
    }

    const scan = await scanBankMessagesOnce({
      bank,
      banks,
      relevantPatterns,
      bankAccounts,
      businessId,
      startDate: params.startDate,
      ports: params.ports,
      onProgress: params.onProgress,
    });

    const targetKey = unmatchedOnly
      ? UNMATCHED_PARSED_MESSAGES_KEY
      : parsedMessagesTargetKey(bank, params.accountNumber);
    const parsedBankMessages = scan.parsedMessagesByTarget.get(targetKey) ?? [];

    const existingByReference = new Map<string, Transaction>();
    for (const tx of getAllTransactions(businessId)) {
      if (tx.bank_id !== bank.id) continue;
      const key = logicalLegKey(tx);
      if (key) existingByReference.set(key, tx);
    }

    const matchedReferences = new Set<string>();
    const updatedReferences = new Set<string>();
    const categorizedReferences = new Set<string>();
    const linkAddedReferences = new Set<string>();
    const parsedSourceSmsTransactions: ParsedSourceSmsTransaction[] = [];

    for (const parsedEntry of parsedBankMessages) {
      const reparsed = parsedEntry.transaction;
      const refKey = parsedEntry.referenceKey;
      if (parsedEntry.sourceKey) {
        parsedSourceSmsTransactions.push({
          transaction: reparsed,
          sourceKey: parsedEntry.sourceKey,
          referenceKey: refKey,
          messageDate: parsedEntry.messageDate,
        });
      }

      const existing = refKey ? existingByReference.get(refKey) : undefined;
      if (existing && refKey) {
        matchedReferences.add(refKey);
        if (refreshExistingTransactions) {
          const updated = mergeParsedFields(existing, reparsed);
          if (updated) {
            upsertTransaction(updated);
            existingByReference.set(refKey, updated);
            if (!importedReferences.has(refKey)) {
              updatedReferences.add(refKey);
            }
            if (
              !normalizeText(existing.transaction_link) &&
              normalizeText(updated.transaction_link)
            ) {
              linkAddedReferences.add(refKey);
            }
          }
        }
        // Guard ATM Cash Wallet counterpart against double creation
        if (
          existing.reference &&
          isAtmWithdrawal(
            { type: existing.type ?? "", patternDescription: "" },
            parsedEntry.body,
          )
        ) {
          const cashRef = buildAtmReference(existing.reference);
          if (!getTransactionByReference(cashRef, businessId)) {
            await createCashTransactionForAtmWithdrawal(
              existing,
              getAllTransactions(businessId),
              params.ports,
            );
          }
        }
        continue;
      }

      if (!importMissedTransactions) continue;

      // Skip if already imported via source_message_id or source_fingerprint
      const alreadyImported = Array.from(existingByReference.values()).some(
        (tx) =>
          (reparsed.source_message_id &&
            tx.source_message_id === reparsed.source_message_id) ||
          (reparsed.source_fingerprint &&
            tx.source_fingerprint === reparsed.source_fingerprint),
      );
      if (alreadyImported) continue;

      const importResult = await retryFailedParse(
        parsedEntry.body,
        parsedEntry.address,
        {
          messageDate: parsedEntry.messageDate,
          sourceMessageId: parsedEntry.message.id,
          sourceSubscriptionId: parsedEntry.message.subscriptionId,
          skipDashenExpenseDuplicates: true,
          skipAutoCategorization: !applyAutoCategorization,
          ports: params.ports,
        },
      );

      if (
        importResult.status === ParseStatus.success &&
        importResult.transaction
      ) {
        const imported = importResult.transaction;
        const importedRefKey = logicalLegKey(imported);
        if (importedRefKey) {
          existingByReference.set(importedRefKey, imported);
          importedReferences.add(importedRefKey);
          importedTransactionDetails.push(imported);
          if (imported.category_id) {
            categorizedReferences.add(importedRefKey);
          }
        }
      }
    }

    // Obsolete Telebirr ATM / airtime cleanup
    const obsoleteAtmCashRefs = new Set(
      Array.from(scan.obsoleteTelebirrDebitReferences).map(buildAtmReference),
    );
    const obsoleteTransactions = getAllTransactions(businessId).filter((tx) => {
      const txRef = tx.reference?.trim() ?? "";
      if (!txRef) return false;
      if (tx.bank_id === CASH_CONSTANTS.BANK_ID) {
        return obsoleteAtmCashRefs.has(txRef);
      }
      if (tx.bank_id !== bank.id) return false;
      const type = (tx.type ?? "").trim().toUpperCase();
      const ref = canonicalSmsReference({
        bankId: tx.bank_id,
        storedReference: txRef,
      });
      return (
        (type === "CREDIT" && scan.obsoleteTelebirrCreditReferences.has(ref)) ||
        (type === "DEBIT" && scan.obsoleteTelebirrDebitReferences.has(ref))
      );
    });

    if (obsoleteTransactions.length > 0) {
      deleteTransactionsByReferences(
        obsoleteTransactions
          .map((tx) => tx.reference)
          .filter(
            (ref): ref is string => typeof ref === "string" && ref.length > 0,
          ),
        businessId,
      );
    }

    const cleanup = resolveSourceBackedDuplicatesForAccount({
      bank,
      accountNumber: params.accountNumber,
      bankAccounts,
      parsedSmsTransactions: parsedSourceSmsTransactions,
      businessId,
      startDate: params.startDate,
      unmatchedOnly,
    });

    for (const ref of cleanup.updatedReferences) updatedReferences.add(ref);
    for (const ref of cleanup.linkAddedReferences) linkAddedReferences.add(ref);

    if (!unmatchedOnly) {
      const balanceUpdated = reconcileChronologicalAccountBalances({
        bank,
        accountNumber: params.accountNumber,
        bankAccounts: getAccountsForBank(params.bankId),
        businessId,
      });
      if (balanceUpdated > 0) {
        // Balance updates are reflected in updatedTransactions count
        for (let i = 0; i < balanceUpdated; i += 1) {
          updatedReferences.add(`__balance_reconciled_${i}`);
        }
      }
    }

    await params.onProgress?.("Finishing reparse...", 1.0);

    return createEmptyReparseResult({
      scannedMessages: scan.scannedMessages,
      parsedMessages: scan.parsedMessages.length,
      matchedTransactions: matchedReferences.size,
      updatedTransactions: updatedReferences.size,
      importedTransactions: importedReferences.size,
      categorizedTransactions: categorizedReferences.size,
      addedReceiptLinks: linkAddedReferences.size,
      removedDuplicateTransactions:
        cleanup.removedDuplicateTransactions + obsoleteTransactions.length,
      resolvedFailedParses,
      importedTransactionDetails,
      removedDuplicateTransactionDetails: [
        ...cleanup.removedDuplicateTransactionDetails,
        ...obsoleteTransactions,
      ],
    });
  } catch (err) {
    const classified = classifySmsReadFailure(err);
    if (process.env.JEST_WORKER_ID === undefined) {
      console.warn(
        `[reparse] account_reparse_failed bankId=${params.bankId} code=${classified.code} message=${classified.message}`,
      );
    }
    return createEmptyReparseResult({
      permissionDenied: classified.permissionDenied,
      errorMessage: classified.message,
      resolvedFailedParses,
      importedTransactions: importedTransactionDetails.length,
      importedTransactionDetails,
    });
  }
}

export interface ResolvedReparseTarget {
  readonly accountNumber: string;
  readonly unmatchedOnly: boolean;
  readonly label: string;
}

export function resolveAccountReparseTargets(
  selectedAccountKeys: readonly string[],
  accounts: readonly Account[],
): ResolvedReparseTarget[] {
  const accountById = new Map(accounts.map((acc) => [acc.id, acc] as const));
  const targets: ResolvedReparseTarget[] = [];

  for (const key of selectedAccountKeys) {
    if (key === OTHER_TRANSACTIONS_KEY) {
      const fallback = accounts[0];
      targets.push({
        accountNumber:
          fallback?.account_match_key || fallback?.account_number_masked || "",
        unmatchedOnly: true,
        label: "Other transactions",
      });
    } else {
      const acc = accountById.get(key);
      if (acc) {
        targets.push({
          accountNumber: acc.account_number_masked || acc.account_match_key,
          unmatchedOnly: false,
          label: acc.account_holder_name,
        });
      }
    }
  }

  return targets;
}

export interface AccountReparseSelectionExecutionResult {
  readonly bankId: number;
  readonly selectionLabel: string;
  readonly selectionCount: number;
  readonly completedAt: string;
  readonly outcome: AccountTransactionReparseResult;
}

export async function executeAccountReparseSelection(params: {
  bankId: number;
  accounts: readonly Account[];
  values: AccountReparseFormValues;
  ports?: ReparseAccountTransactionsParams["ports"];
  onProgress?: (stage: string, progress: number) => void;
}): Promise<AccountReparseSelectionExecutionResult | null> {
  const targets = resolveAccountReparseTargets(
    params.values.selectedAccountKeys,
    params.accounts,
  );
  if (targets.length === 0) return null;

  const startDate = resolveReparseStartDate(
    params.values.startDatePreset,
    params.values.customStartDate,
  );

  const aggregated = createEmptyReparseResult();

  for (const target of targets) {
    const res = await reparseAccountTransactions({
      bankId: params.bankId,
      accountNumber: target.accountNumber,
      unmatchedOnly: target.unmatchedOnly,
      startDate,
      refreshExistingTransactions: params.values.refreshExistingTransactions,
      importMissedTransactions: params.values.importMissedTransactions,
      applyAutoCategorization: params.values.applyAutoCategorization,
      ports: params.ports,
      onProgress: params.onProgress,
    });
    aggregated.unsupported ||= res.unsupported;
    aggregated.permissionDenied ||= res.permissionDenied;
    if (res.errorMessage && !aggregated.errorMessage) {
      aggregated.errorMessage = res.errorMessage;
    } else if (res.permissionDenied && !aggregated.errorMessage) {
      aggregated.errorMessage =
        "SMS permission is required to reparse bank messages.";
    }
    aggregated.scannedMessages += res.scannedMessages;
    aggregated.parsedMessages += res.parsedMessages;
    aggregated.matchedTransactions += res.matchedTransactions;
    aggregated.updatedTransactions += res.updatedTransactions;
    aggregated.importedTransactions += res.importedTransactions;
    aggregated.categorizedTransactions += res.categorizedTransactions;
    aggregated.addedReceiptLinks += res.addedReceiptLinks;
    aggregated.removedDuplicateTransactions += res.removedDuplicateTransactions;
    aggregated.repairedLegacyDirections += res.repairedLegacyDirections;
    aggregated.resolvedFailedParses += res.resolvedFailedParses;
    aggregated.importedTransactionDetails.push(
      ...res.importedTransactionDetails,
    );
    aggregated.removedDuplicateTransactionDetails.push(
      ...res.removedDuplicateTransactionDetails,
    );
  }

  return {
    bankId: params.bankId,
    selectionLabel: targets.map((t) => t.label).join(", "),
    selectionCount: targets.length,
    completedAt: new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    }),
    outcome: aggregated,
  };
}

export { sanitizeAmount };
