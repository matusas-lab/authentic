import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const errors = [];

// 1. ADR 0001: No src/store/ directory or *store* files in src/providers/
const storeDir = path.join(root, "src", "store");
if (fs.existsSync(storeDir)) {
  errors.push(
    "Forbidden directory `src/store/` exists (ADR 0001: state modules must live in `src/providers/`).",
  );
}

const providersDir = path.join(root, "src", "providers");
if (fs.existsSync(providersDir)) {
  for (const entry of fs.readdirSync(providersDir, { withFileTypes: true })) {
    if (entry.isFile() && /store/i.test(entry.name)) {
      errors.push(
        `Forbidden store-named file \`src/providers/${entry.name}\` (ADR 0001/0003: name providers after Totals entities, e.g. \`transaction_provider.ts\`).`,
      );
    }
  }
}

// 2. Unique sequential ADR numbers in docs/adr/
const adrDir = path.join(root, "docs", "adr");
if (fs.existsSync(adrDir)) {
  const seenPrefixes = new Map();
  for (const entry of fs.readdirSync(adrDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const match = /^(\d{4})-/.exec(entry.name);
    if (!match) {
      errors.push(
        `ADR \`docs/adr/${entry.name}\` must start with a 4-digit number prefix (e.g. \`0001-slug.md\`).`,
      );
      continue;
    }
    const prefix = match[1];
    if (seenPrefixes.has(prefix)) {
      errors.push(
        `Duplicate ADR number \`${prefix}\` in \`docs/adr/\`: \`${seenPrefixes.get(prefix)}\` and \`${entry.name}\`.`,
      );
    } else {
      seenPrefixes.set(prefix, entry.name);
    }
  }
}

// 3. Required native/module entrypoints
const requiredPaths = [
  "modules/sms-reader/index.ts",
  "modules/sms-reader/android/src/main/java/expo/modules/smsreader/SmsReaderModule.kt",
];
for (const rel of requiredPaths) {
  if (!fs.existsSync(path.join(root, rel))) {
    errors.push(`Missing required module file: \`${rel}\`.`);
  }
}

// 4. Totals parity: No inline financial .reduce() aggregations in UI screens/components
function walkTsFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__") continue;
      results.push(...walkTsFiles(fullPath));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

const uiDirs = [
  path.join(root, "src", "app"),
  path.join(root, "src", "components"),
];
const inlineAggregationRe = /\b(?:accounts|transactions|bankSummaries)\s*\.reduce\s*\(/;
const hardcodedColorPropRe =
  /(?:color|bg|backgroundColor|borderColor|tintColor|stroke|fill)\s*=\s*["'`](?:#[0-9a-fA-F]{3,8}|rgba?\s*\()/;
const tamaguiDollarPropRe =
  /\b(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|rounded|bg|color|borderColor|fontSize)\s*=\s*["'`]\$/;
const MAX_ROUTE_LINES = 150;

for (const dir of uiDirs) {
  for (const filePath of walkTsFiles(dir)) {
    const content = fs.readFileSync(filePath, "utf8");
    const relPath = path.relative(root, filePath).replace(/\\/g, "/");
    if (inlineAggregationRe.test(content)) {
      errors.push(
        `Inline financial aggregation in \`${relPath}\`: move balance/total calculations into shared \`computed()\` selectors in \`src/providers/\` (CODING_STANDARDS.md).`,
      );
    }
    if (hardcodedColorPropRe.test(content)) {
      errors.push(
        `Hardcoded color in \`${relPath}\`: use semantic Tamagui theme keys or \`useTheme()\` instead of hex/rgba literals.`,
      );
    }
    if (tamaguiDollarPropRe.test(content)) {
      errors.push(
        `Legacy \`$\`-prefixed Tamagui token in \`${relPath}\`: use bare token/theme names (tamagui/SKILL.md §2.2).`,
      );
    }
    if (
      relPath.startsWith("src/app/") &&
      relPath.endsWith(".tsx") &&
      !relPath.endsWith("/_layout.tsx") &&
      !relPath.endsWith("/+html.tsx")
    ) {
      const lineCount = content.split(/\r?\n/).length;
      if (lineCount > MAX_ROUTE_LINES) {
        errors.push(
          `Route file \`${relPath}\` is ${lineCount} lines (max ${MAX_ROUTE_LINES}): extract screen logic/UI into \`src/components/\` (CODING_STANDARDS.md §5).`,
        );
      }
    }
  }
}

// 5. Validate assets/sms_patterns.json structure and regex compilation
const patternsPath = path.join(root, "assets", "sms_patterns.json");
if (fs.existsSync(patternsPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(patternsPath, "utf8"));
    const patterns = Array.isArray(parsed) ? parsed : parsed.patterns;
    if (!Array.isArray(patterns)) {
      errors.push("`assets/sms_patterns.json` must be an array or contain a `patterns` array.");
    } else {
      patterns.forEach((entry, idx) => {
        if (
          typeof entry.bankId !== "number" ||
          typeof entry.senderId !== "string" ||
          typeof entry.regex !== "string" ||
          typeof entry.type !== "string"
        ) {
          errors.push(
            `Pattern #${idx} in \`assets/sms_patterns.json\` is missing required fields (\`bankId\`, \`senderId\`, \`regex\`, \`type\`).`,
          );
          return;
        }
        try {
          new RegExp(entry.regex, "i");
        } catch (err) {
          errors.push(
            `Invalid regex at pattern #${idx} (${entry.senderId}): ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      });
    }
  } catch (err) {
    errors.push(
      `Failed to parse \`assets/sms_patterns.json\`: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// 6. Prevent UI screens/components from coupling directly to Supabase client, remote sync, or unbatched multi-repo writes
for (const dir of uiDirs) {
  for (const filePath of walkTsFiles(dir)) {
    const content = fs.readFileSync(filePath, "utf8");
    const rel = path.relative(root, filePath).replace(/\\/g, "/");
    if (/from\s+["'](?:@\/|\.\.?\/)+lib\/supabase(?:\/client)?["']/.test(content)) {
      errors.push(
        `UI file \`${rel}\` must not import \`lib/supabase\` directly; call \`src/services/\` or \`src/repositories/\` instead.`,
      );
    }
    if (/supabase_remote_plugin/.test(content)) {
      errors.push(
        `UI file \`${rel}\` must not import \`supabase_remote_plugin\` directly.`,
      );
    }
    if (
      rel.startsWith("src/app/") &&
      /from\s+["'](?:@\/|\.\.?\/)+repositories\//.test(content)
    ) {
      errors.push(
        `Route file \`${rel}\` must not import \`src/repositories/\` directly; delegate to \`src/services/\` or \`src/components/\`.`,
      );
    }
    if (
      /replaceAutoCategoryRules/.test(content) &&
      /setTransactionCategory/.test(content)
    ) {
      errors.push(
        `UI file \`${rel}\` must use batched \`categorizeTransactionWithRules\` instead of combining \`replaceAutoCategoryRules\` and \`setTransactionCategory\`.`,
      );
    }
  }
}

// 7. Guard SQL migrations: valid timestamped filenames, no duplicate timestamps, and no `->` inside `COALESCE(..., '')`
const migrationsDir = path.join(root, "src", "lib", "supabase", "migrations");
if (fs.existsSync(migrationsDir)) {
  const seenTimestamps = new Map();
  for (const entry of fs.readdirSync(migrationsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".sql")) continue;
    const tsMatch = /^(\d{14})_[a-z0-9_]+\.sql$/.exec(entry.name);
    if (!tsMatch) {
      errors.push(
        `Migration \`src/lib/supabase/migrations/${entry.name}\` must match \`<14-digit-timestamp>_<snake_case_name>.sql\`.`,
      );
    } else if (seenTimestamps.has(tsMatch[1])) {
      errors.push(
        `Duplicate migration timestamp \`${tsMatch[1]}\` in \`src/lib/supabase/migrations/\`: \`${seenTimestamps.get(tsMatch[1])}\` and \`${entry.name}\`.`,
      );
    } else {
      seenTimestamps.set(tsMatch[1], entry.name);
    }
    const sqlPath = path.join(migrationsDir, entry.name);
    const sql = fs.readFileSync(sqlPath, "utf8");
    if (/COALESCE\s*\([^;\n]*?\s->\s*'[^']+'\s*,\s*''\s*\)/i.test(sql)) {
      errors.push(
        `Migration \`src/lib/supabase/migrations/${entry.name}\` uses \`->\` (jsonb) inside \`COALESCE(..., '')\`: use \`->>\` (text) to avoid Postgres 22P02.`,
      );
    }
  }
}

if (errors.length > 0) {
  console.error("Architecture guard checks failed:");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log("Architecture guard checks passed.");
