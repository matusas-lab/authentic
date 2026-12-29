import crypto from "node:crypto";
import {
  bundledBankEntrySchema,
  smsPatternSchema as smsPatternEntrySchema,
  validateBundledBanks,
  validateBundledSmsPatterns,
} from "../../src/models/catalog_schemas.mjs";

export { bundledBankEntrySchema, smsPatternEntrySchema };

export const CASH_WALLET_BANK_ID = 100;
const CHUNK_SIZE = 100;

function md5Hex(value) {
  return crypto.createHash("md5").update(value).digest("hex");
}

export function smsPatternNaturalKey(bankId, senderId, regex) {
  return `${bankId}|${senderId}|${md5Hex(regex)}`;
}

export function validateCatalogInputs(banksJson, smsPatternsJson) {
  const bankResult = validateBundledBanks(banksJson);
  const patternResult = validateBundledSmsPatterns(smsPatternsJson);

  return {
    banks: bankResult.entries,
    patterns: patternResult.patterns,
    errors: [...bankResult.errors, ...patternResult.errors],
  };
}

export function buildBankUpsertPlan(
  gitBanks,
  existingRemoteBanks,
  nowIso = new Date().toISOString(),
) {
  const gitBankIds = new Set(gitBanks.map((b) => b.id));

  const upsertRows = gitBanks.map((entry) => ({
    id: entry.id,
    code: entry.shortName.trim().toUpperCase().replace(/\s+/g, "_"),
    name: entry.name.trim(),
    short_name: entry.shortName.trim(),
    sender_ids: JSON.stringify(entry.codes),
    logo_url: entry.image,
    mask_pattern: entry.maskPattern,
    uniform_masking: entry.uniformMasking,
    sim_based: entry.simBased,
    colors: JSON.stringify(entry.colors),
    is_active: true,
    updated_at: nowIso,
  }));

  const deactivateIds = (existingRemoteBanks ?? [])
    .filter(
      (row) =>
        row.id !== CASH_WALLET_BANK_ID &&
        !gitBankIds.has(row.id) &&
        row.is_active !== false,
    )
    .map((row) => row.id);

  return { upsertRows, deactivateIds };
}

export function buildSmsPatternUpsertPlan(
  gitPatterns,
  existingRemotePatterns,
  nowIso = new Date().toISOString(),
) {
  const existingByKey = new Map();
  for (const row of existingRemotePatterns ?? []) {
    const key = smsPatternNaturalKey(row.bank_id, row.sender_id, row.regex);
    existingByKey.set(key, row);
  }

  const gitKeys = new Set();
  const updateRows = [];
  const insertRows = [];

  for (const entry of gitPatterns) {
    const key = smsPatternNaturalKey(entry.bankId, entry.senderId, entry.regex);
    gitKeys.add(key);
    const existing = existingByKey.get(key);
    const baseRow = {
      bank_id: entry.bankId,
      sender_id: entry.senderId,
      regex: entry.regex,
      type: entry.type,
      description: entry.description ?? "",
      ref_required: entry.refRequired ?? null,
      has_account: entry.hasAccount ?? null,
      has_fees: entry.hasFees ?? null,
      mapping: entry.mapping ?? null,
      is_active: true,
      updated_at: nowIso,
    };

    if (existing) {
      updateRows.push({ id: existing.id, ...baseRow });
    } else {
      insertRows.push(baseRow);
    }
  }

  const deactivateIds = (existingRemotePatterns ?? [])
    .filter((row) => {
      const key = smsPatternNaturalKey(row.bank_id, row.sender_id, row.regex);
      return !gitKeys.has(key) && row.is_active !== false;
    })
    .map((row) => row.id);

  return { updateRows, insertRows, deactivateIds };
}

async function runInChunks(items, fn) {
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const chunk = items.slice(i, i + CHUNK_SIZE);
    await fn(chunk);
  }
}

export async function upsertCatalogToSupabase({
  supabase,
  banksJson,
  smsPatternsJson,
  dryRun = false,
  nowIso = new Date().toISOString(),
}) {
  const { banks, patterns, errors } = validateCatalogInputs(
    banksJson,
    smsPatternsJson,
  );
  if (errors.length > 0) {
    throw new Error(`Catalog validation failed:\n${errors.join("\n")}`);
  }

  const { data: existingBanks, error: banksFetchError } = await supabase
    .from("banks")
    .select("id, is_active");
  if (banksFetchError) {
    throw new Error(`Failed to fetch remote banks: ${banksFetchError.message}`);
  }

  const { data: existingPatterns, error: patternsFetchError } = await supabase
    .from("sms_patterns")
    .select("id, bank_id, sender_id, regex, is_active");
  if (patternsFetchError) {
    throw new Error(
      `Failed to fetch remote sms_patterns: ${patternsFetchError.message}`,
    );
  }

  const bankPlan = buildBankUpsertPlan(banks, existingBanks ?? [], nowIso);
  const patternPlan = buildSmsPatternUpsertPlan(
    patterns,
    existingPatterns ?? [],
    nowIso,
  );

  if (!dryRun) {
    await runInChunks(bankPlan.upsertRows, async (chunk) => {
      const { error } = await supabase
        .from("banks")
        .upsert(chunk, { onConflict: "id" });
      if (error) throw new Error(`Failed to upsert banks: ${error.message}`);
    });

    await runInChunks(bankPlan.deactivateIds, async (chunk) => {
      const { error } = await supabase
        .from("banks")
        .update({ is_active: false, updated_at: nowIso })
        .in("id", chunk);
      if (error) {
        throw new Error(`Failed to soft-deactivate banks: ${error.message}`);
      }
    });

    await runInChunks(patternPlan.updateRows, async (chunk) => {
      const { error } = await supabase
        .from("sms_patterns")
        .upsert(chunk, { onConflict: "id" });
      if (error) {
        throw new Error(`Failed to update sms_patterns: ${error.message}`);
      }
    });

    await runInChunks(patternPlan.insertRows, async (chunk) => {
      const { error } = await supabase.from("sms_patterns").insert(chunk);
      if (error) {
        throw new Error(`Failed to insert sms_patterns: ${error.message}`);
      }
    });

    await runInChunks(patternPlan.deactivateIds, async (chunk) => {
      const { error } = await supabase
        .from("sms_patterns")
        .update({ is_active: false, updated_at: nowIso })
        .in("id", chunk);
      if (error) {
        throw new Error(
          `Failed to soft-deactivate sms_patterns: ${error.message}`,
        );
      }
    });
  }

  return {
    dryRun,
    timestamp: nowIso,
    banks: {
      upserted: bankPlan.upsertRows.length,
      deactivated: bankPlan.deactivateIds.length,
      cashWalletPreserved: true,
    },
    smsPatterns: {
      updated: patternPlan.updateRows.length,
      inserted: patternPlan.insertRows.length,
      deactivated: patternPlan.deactivateIds.length,
    },
  };
}
