import fs from "node:fs";
import path from "node:path";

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

const TABLES = [
  "businesses",
  "branches",
  "banks",
  "sms_patterns",
  "accounts",
  "categories",
  "auto_category_rules",
  "transactions",
  "failed_parses",
];

const env = loadEnv();
const url = env.EXPO_PUBLIC_SUPABASE_URL;
const key = env.EXPO_PUBLIC_SUPABASE_KEY;

if (!url || !key) {
  console.error(
    "Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_KEY in environment or .env.",
  );
  process.exit(1);
}

for (const table of TABLES) {
  const res = await fetch(`${url}/rest/v1/${table}?select=id&limit=1`, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Prefer: "count=exact",
    },
  });
  const range = res.headers.get("content-range") ?? "unknown";
  console.log(`${table.padEnd(22)} status=${res.status} count=${range}`);
}
