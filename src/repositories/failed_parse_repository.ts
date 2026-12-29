import { batch } from "@legendapp/state";
import {
  type CreateFailedParseParams,
  type FailedParse,
  createFailedParse,
} from "../models/failed_parse";
import {
  type FailedParseEntry,
  failedParseProvider$,
} from "../providers/failed_parse_provider";

function isFailedParseRecord(
  item: FailedParse | CreateFailedParseParams,
): item is FailedParse {
  return (
    typeof item.id === "string" &&
    item.id.length > 0 &&
    typeof item.received_at === "string" &&
    item.received_at.length > 0 &&
    "business_id" in item &&
    "source_device_id" in item &&
    "reason" in item &&
    "parser_version" in item
  );
}

export function getAllFailedParses(businessId?: string): FailedParseEntry[] {
  const all = Object.values(failedParseProvider$.byId.peek());
  const filtered = businessId
    ? all.filter((entry) => entry.business_id === businessId)
    : all;
  return filtered.sort((a, b) => b.received_at.localeCompare(a.received_at));
}

export function addFailedParse(
  item: FailedParse | CreateFailedParseParams,
  clientId?: string,
): FailedParseEntry {
  const base = isFailedParseRecord(item) ? item : createFailedParse(item);
  const resolvedClientId =
    clientId?.trim() ||
    ("client_id" in item && typeof item.client_id === "string"
      ? item.client_id.trim()
      : "") ||
    base.id;

  const entry: FailedParseEntry = {
    ...base,
    client_id: resolvedClientId,
  };

  failedParseProvider$.byId[resolvedClientId].set(entry);
  return entry;
}

export function deleteFailedParse(clientIdOrId: string): void {
  const key = clientIdOrId.trim();
  if (!key) return;

  if (failedParseProvider$.byId.peek()[key]) {
    failedParseProvider$.byId[key].delete();
    return;
  }

  for (const [entryKey, entry] of Object.entries(
    failedParseProvider$.byId.peek(),
  )) {
    if (entry.id === key) {
      failedParseProvider$.byId[entryKey].delete();
    }
  }
}

export function deleteFailedParsesByIds(ids: readonly string[]): void {
  if (ids.length === 0) return;

  const keys = new Set<string>();
  for (const id of ids) {
    const trimmed = id.trim();
    if (trimmed) keys.add(trimmed);
  }
  if (keys.size === 0) return;

  batch(() => {
    const entries = failedParseProvider$.byId.peek();
    for (const [key, entry] of Object.entries(entries)) {
      if (keys.has(key) || keys.has(entry.id)) {
        failedParseProvider$.byId[key].delete();
      }
    }
  });
}

export function clearFailedParses(): void {
  failedParseProvider$.byId.set({});
}
