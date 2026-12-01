import { batch } from "@legendapp/state";
import { generateUuidV4 } from "../models/_id";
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
    typeof item.id === "number" &&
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
    generateUuidV4();

  const entry: FailedParseEntry = {
    ...base,
    client_id: resolvedClientId,
  };

  failedParseProvider$.byId[resolvedClientId].set(entry);
  return entry;
}

export function deleteFailedParse(clientIdOrId: string | number): void {
  if (typeof clientIdOrId === "string") {
    const key = clientIdOrId.trim();
    if (!key) return;
    if (failedParseProvider$.byId.peek()[key]) {
      failedParseProvider$.byId[key].delete();
      return;
    }
  }

  const numericId =
    typeof clientIdOrId === "number" ? clientIdOrId : Number(clientIdOrId);
  if (!Number.isFinite(numericId)) return;

  for (const [key, entry] of Object.entries(
    failedParseProvider$.byId.peek(),
  )) {
    if (entry.id === numericId) {
      failedParseProvider$.byId[key].delete();
    }
  }
}

export function deleteFailedParsesByIds(
  ids: readonly (string | number)[],
): void {
  if (ids.length === 0) return;

  const stringKeys = new Set<string>();
  const numericIds = new Set<number>();

  for (const id of ids) {
    if (typeof id === "string") {
      const trimmed = id.trim();
      if (trimmed) stringKeys.add(trimmed);
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed)) numericIds.add(parsed);
    } else if (Number.isFinite(id)) {
      numericIds.add(id);
    }
  }

  batch(() => {
    const entries = failedParseProvider$.byId.peek();
    for (const [key, entry] of Object.entries(entries)) {
      if (stringKeys.has(key) || numericIds.has(entry.id)) {
        failedParseProvider$.byId[key].delete();
      }
    }
  });
}

export function clearFailedParses(): void {
  failedParseProvider$.byId.set({});
}
