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

if (errors.length > 0) {
  console.error("Architecture guard checks failed:");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log("Architecture guard checks passed.");
