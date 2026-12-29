import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const testSqlPath = path.resolve(
  process.cwd(),
  "src/lib/supabase/tests/m4_rls_and_onboarding_test.sql",
);

if (!fs.existsSync(testSqlPath)) {
  console.error(`Missing RLS test file: ${testSqlPath}`);
  process.exit(1);
}

const sql = fs.readFileSync(testSqlPath, "utf8");
const dbUrl =
  process.env.SUPABASE_DB_URL ??
  "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

try {
  execFileSync(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["--no-install", "supabase", "db", "query", "--db-url", dbUrl, sql],
    { stdio: "inherit" },
  );
  console.log("M4 RLS & onboarding SQL verification passed.");
} catch (err) {
  console.error(
    "\nFailed to run SQL RLS verification against",
    dbUrl,
    "\nEnsure Docker + local Supabase are running (`npx supabase start --workdir src/lib/supabase && npx supabase db reset --workdir src/lib/supabase`).",
  );
  process.exit(err?.status ?? 1);
}
