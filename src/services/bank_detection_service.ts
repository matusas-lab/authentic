import {
  type GetInboxSmsOptions,
  OrderBy,
  SmsColumn,
  type SmsMessage,
  type SmsReadErrorCode,
  Sort,
  classifySmsReadFailure,
  scanInboxSmsInBatches,
} from "../../modules/sms-reader";
import { CASH_CONSTANTS } from "../constants/cash_constants";
import type { Bank } from "../models/bank";
import { getAccounts } from "../repositories/account_repository";
import { getMmkvStorage } from "../repositories/mmkv_persistence";
import {
  canonicalAccountHolderName,
  suggestedAccountHolderNameFromSms,
} from "../utils/account_identity";
import { findBestBankForSenderAddress } from "../utils/bank_sender_matcher";
import { getBanks } from "./bank_config_service";
import { getPatterns } from "./sms_config_services";

const CACHE_STORAGE_ID = "bank-detection-storage";
const CACHE_KEY = "detected_banks_cache";
const CACHE_TIMESTAMP_KEY = "detected_banks_cache_timestamp";
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface DetectedBank {
  readonly bank: Bank;
  readonly senderAddress: string;
  readonly messageCount: number;
  readonly lastMessageDate: string | null;
  readonly accountHolderSuggestions: readonly string[];
}

export interface BankDetectionResult {
  readonly detectedBanks: DetectedBank[];
  readonly permissionDenied: boolean;
  readonly errorCode: SmsReadErrorCode | null;
  readonly errorMessage: string | null;
  readonly fromCache: boolean;
}

export interface BankDetectionPorts {
  readonly inboxReader?: (options: GetInboxSmsOptions) => Promise<SmsMessage[]>;
  readonly getBanks?: typeof getBanks;
  readonly getPatterns?: typeof getPatterns;
  readonly now?: () => number;
}

interface SerializedDetectedBank {
  bankId: number;
  senderAddress: string;
  messageCount: number;
  lastMessageDate: string | null;
  accountHolderSuggestions: string[];
}

function getDetectionStorage() {
  return getMmkvStorage(CACHE_STORAGE_ID);
}

export function clearDetectedBanksCache(): void {
  const storage = getDetectionStorage();
  storage.remove(CACHE_KEY);
  storage.remove(CACHE_TIMESTAMP_KEY);
}

export async function getSupportedBankIds(
  ports?: Pick<BankDetectionPorts, "getPatterns">,
): Promise<Set<number>> {
  try {
    const patterns = await (ports?.getPatterns ?? getPatterns)(false);
    const ids = new Set<number>();
    for (const pattern of patterns) {
      if (pattern.bankId !== CASH_CONSTANTS.BANK_ID) {
        ids.add(pattern.bankId);
      }
    }
    return ids;
  } catch {
    return new Set<number>();
  }
}

function isCacheFresh(nowMs: number): boolean {
  const rawTimestamp = getDetectionStorage().getString(CACHE_TIMESTAMP_KEY);
  if (!rawTimestamp) return false;
  const cachedMs = Date.parse(rawTimestamp);
  if (Number.isNaN(cachedMs)) return false;
  const age = nowMs - cachedMs;
  return age >= 0 && age <= CACHE_MAX_AGE_MS;
}

function readCachedDetectedBanks(
  banks: readonly Bank[],
): DetectedBank[] | null {
  const raw = getDetectionStorage().getString(CACHE_KEY);
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;

    const bankById = new Map(banks.map((bank) => [bank.id, bank]));
    const outcome: DetectedBank[] = [];

    for (const entry of parsed as Partial<SerializedDetectedBank>[]) {
      if (typeof entry.bankId !== "number") continue;
      const bank = bankById.get(entry.bankId);
      if (!bank) continue;
      outcome.push({
        bank,
        senderAddress: entry.senderAddress ?? "",
        messageCount:
          typeof entry.messageCount === "number" ? entry.messageCount : 0,
        lastMessageDate: entry.lastMessageDate ?? null,
        accountHolderSuggestions: Array.isArray(entry.accountHolderSuggestions)
          ? entry.accountHolderSuggestions
              .map((value) => String(value).trim())
              .filter((value) => value.length > 0)
          : [],
      });
    }

    return outcome.length > 0 ? outcome : null;
  } catch {
    clearDetectedBanksCache();
    return null;
  }
}

function writeCachedDetectedBanks(
  detected: readonly DetectedBank[],
  nowMs: number,
): void {
  const payload: SerializedDetectedBank[] = detected.map((item) => ({
    bankId: item.bank.id,
    senderAddress: item.senderAddress,
    messageCount: item.messageCount,
    lastMessageDate: item.lastMessageDate,
    accountHolderSuggestions: [...item.accountHolderSuggestions],
  }));

  const storage = getDetectionStorage();
  storage.set(CACHE_KEY, JSON.stringify(payload));
  storage.set(CACHE_TIMESTAMP_KEY, new Date(nowMs).toISOString());
}

function filterUnregisteredSupported(
  detected: readonly DetectedBank[],
  registeredBankIds: ReadonlySet<number>,
  supportedBankIds: ReadonlySet<number>,
): DetectedBank[] {
  return detected
    .filter(
      (item) =>
        !registeredBankIds.has(item.bank.id) &&
        supportedBankIds.has(item.bank.id),
    )
    .sort((a, b) =>
      a.bank.short_name
        .toLowerCase()
        .localeCompare(b.bank.short_name.toLowerCase()),
    );
}

export async function detectUnregisteredBanks(options?: {
  forceRefresh?: boolean;
  ports?: BankDetectionPorts;
}): Promise<BankDetectionResult> {
  const nowMs = options?.ports?.now?.() ?? Date.now();
  const forceRefresh = options?.forceRefresh ?? false;

  const registeredAccounts = getAccounts({ ensureCash: false });
  const registeredBankIds = new Set(registeredAccounts.map((a) => a.bank_id));
  const supportedBankIds = await getSupportedBankIds(options?.ports);

  const banks = await (options?.ports?.getBanks ?? getBanks)({
    allowRemoteFetch: false,
  });

  if (!forceRefresh && isCacheFresh(nowMs)) {
    const cached = readCachedDetectedBanks(banks);
    if (cached != null) {
      return {
        detectedBanks: filterUnregisteredSupported(
          cached,
          registeredBankIds,
          supportedBankIds,
        ),
        permissionDenied: false,
        errorCode: null,
        errorMessage: null,
        fromCache: true,
      };
    }
  }

  try {
    const grouped = new Map<
      number,
      {
        bank: Bank;
        senderAddress: string;
        messageCount: number;
        lastMessageDate: string | null;
        suggestions: string[];
        seenSuggestionKeys: Set<string>;
      }
    >();

    await scanInboxSmsInBatches({
      columns: [SmsColumn.ADDRESS, SmsColumn.BODY, SmsColumn.DATE],
      sortOrder: [new OrderBy(SmsColumn.DATE, Sort.DESC)],
      batchSize: 50,
      collectResults: false,
      ...(options?.ports?.inboxReader
        ? { reader: options.ports.inboxReader }
        : {}),
      onBatch: (messages) => {
        for (const message of messages) {
          const address = message.originatingAddress?.trim();
          if (!address) continue;

          const matchedBank = findBestBankForSenderAddress(address, banks);
          if (!matchedBank || matchedBank.id === CASH_CONSTANTS.BANK_ID) {
            continue;
          }

          const suggestion = suggestedAccountHolderNameFromSms(
            message.body ?? "",
          );
          const suggestionKey = suggestion
            ? canonicalAccountHolderName(suggestion)
            : null;
          const msgIso =
            typeof message.timestamp === "number" && message.timestamp > 0
              ? new Date(message.timestamp).toISOString()
              : null;

          let entry = grouped.get(matchedBank.id);
          if (!entry) {
            entry = {
              bank: matchedBank,
              senderAddress: address,
              messageCount: 0,
              lastMessageDate: msgIso,
              suggestions: [],
              seenSuggestionKeys: new Set<string>(),
            };
            grouped.set(matchedBank.id, entry);
          }

          entry.messageCount += 1;
          if (
            suggestion &&
            suggestionKey &&
            !entry.seenSuggestionKeys.has(suggestionKey)
          ) {
            entry.seenSuggestionKeys.add(suggestionKey);
            entry.suggestions.push(suggestion);
          }
        }
      },
    });

    const allDetected: DetectedBank[] = Array.from(grouped.values())
      .map((entry) => ({
        bank: entry.bank,
        senderAddress: entry.senderAddress,
        messageCount: entry.messageCount,
        lastMessageDate: entry.lastMessageDate,
        accountHolderSuggestions: entry.suggestions,
      }))
      .sort((a, b) => b.messageCount - a.messageCount);

    if (allDetected.length > 0) {
      writeCachedDetectedBanks(allDetected, nowMs);
    }

    return {
      detectedBanks: filterUnregisteredSupported(
        allDetected,
        registeredBankIds,
        supportedBankIds,
      ),
      permissionDenied: false,
      errorCode: null,
      errorMessage: null,
      fromCache: false,
    };
  } catch (err) {
    const classified = classifySmsReadFailure(err);
    const cached = readCachedDetectedBanks(banks);
    return {
      detectedBanks:
        cached != null
          ? filterUnregisteredSupported(
              cached,
              registeredBankIds,
              supportedBankIds,
            )
          : [],
      permissionDenied: classified.permissionDenied,
      errorCode: classified.code,
      errorMessage: classified.message,
      fromCache: cached != null,
    };
  }
}
