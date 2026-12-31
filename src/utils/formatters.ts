import { CASH_CONSTANTS } from "@/constants/cash_constants";
import { getAllBanks } from "@/data/all_banks_from_assets";

const BANK_SHORT_LABEL_BY_ID = new Map<number, string>([
  ...getAllBanks().map(
    (bank) => [bank.id, bank.shortName || bank.name] as const,
  ),
  [CASH_CONSTANTS.BANK_ID, CASH_CONSTANTS.BANK_NAME],
]);

export function formatCurrencyAmount(amount: number): string {
  return amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatCurrency(amount: number): string {
  return `ETB ${formatCurrencyAmount(amount)}`;
}

export function formatCompactCurrencyDelta(amount: number): string {
  const abs = Math.abs(Number.isFinite(amount) ? amount : 0);
  if (abs === 0) return "0";
  if (abs >= 1_000_000) {
    return `${(abs / 1_000_000).toFixed(1).replace(/\.0$/, "")} M`;
  }
  if (abs >= 1_000) {
    return `${(abs / 1_000).toFixed(1).replace(/\.0$/, "")} K`;
  }
  return abs % 1 === 0 ? `${abs}` : abs.toFixed(2);
}

export function getBankShortLabel(bankId: number | null | undefined): string {
  if (bankId == null) return "Unknown Bank";
  return BANK_SHORT_LABEL_BY_ID.get(bankId) ?? `Bank ${bankId}`;
}
