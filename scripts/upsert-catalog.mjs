import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  upsertCatalogToSupabase,
  validateCatalogInputs,
} from "./lib/catalog-upsert.mjs";

function loadEnv() {
  const env = { ...process.env };
  const envPath = path.join(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return env;

  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed
      .slice(eq + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    if (!(key in env)) env[key] = val;
  }
  return env;
}

const args = new Set(process.argv.slice(2));
const dryRun = args.has("--dry-run");

const banksPath = path.join(process.cwd(), "assets", "banks.json");
const patternsPath = path.join(process.cwd(), "assets", "sms_patterns.json");

const banksJson = JSON.parse(fs.readFileSync(banksPath, "utf8"));
const smsPatternsJson = JSON.parse(fs.readFileSync(patternsPath, "utf8"));

// Always validate git catalogs first before reading credentials or calling Supabase
const validation = validateCatalogInputs(banksJson, smsPatternsJson);
if (validation.errors.length > 0) {
  console.error("Catalog validation failed:");
  for (const err of validation.errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

const env = loadEnv();
const url = env.SUPABASE_URL ?? env.EXPO_PUBLIC_SUPABASE_URL;
const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
const readKey = serviceRoleKey ?? env.EXPO_PUBLIC_SUPABASE_KEY;

if (!url || (!serviceRoleKey && !dryRun)) {
  console.error(
    "Missing SUPABASE_URL (or EXPO_PUBLIC_SUPABASE_URL) or SUPABASE_SERVICE_ROLE_KEY. Use --dry-run to preview without service-role credentials.",
  );
  process.exit(1);
}

if (!readKey) {
  console.error("Missing Supabase API key for --dry-run read.");
  process.exit(1);
}

const supabase = createClient(url, serviceRoleKey ?? readKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const summary = await upsertCatalogToSupabase({
  supabase,
  banksJson,
  smsPatternsJson,
  dryRun,
});

console.log(JSON.stringify(summary, null, 2));
