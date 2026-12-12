#!/usr/bin/env node
// Reproduces blueprint/plutus.json from the pinned contracts-library blueprint.
//
// v1 ships no validator of its own: the treasury is the upstream Smart Wallet
// and the rate limit is the upstream Linear Vesting. So the "build" of the
// on-chain component is a pin, not a compile. Everything downstream still reads
// blueprint/plutus.json, which keeps the cardano-init seam intact.
//
//   node scripts/pin-blueprint.mjs          write the blueprint
//   node scripts/pin-blueprint.mjs --check  verify it, write nothing
//
// The pin itself lives in ../contracts/plutus.json (see ../contracts/README.md).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(here, "..", "..", "contracts", "plutus.json");
const target = resolve(here, "..", "..", "blueprint", "plutus.json");

const REQUIRED = [
  "smart_wallet/smart_wallet.smart_wallet.spend",
  "smart_wallet/smart_wallet.smart_wallet.mint",
  "linear_vesting.linear_vesting.spend",
];

if (!existsSync(source)) {
  console.error(`Missing pin: ${source}`);
  process.exit(1);
}

const blueprint = JSON.parse(readFileSync(source, "utf-8"));
const titles = new Set((blueprint.validators ?? []).map((v) => v.title));
const missing = REQUIRED.filter((title) => !titles.has(title));
if (missing.length > 0) {
  console.error(`The pinned blueprint is missing: ${missing.join(", ")}`);
  process.exit(1);
}

const summary = [
  `pinned contracts-library blueprint: ${blueprint.validators.length} validators`,
  `  compiler: ${blueprint.preamble?.compiler?.name ?? "?"} ${blueprint.preamble?.compiler?.version ?? "?"}`,
  ...REQUIRED.map((title) => `  ${title}: ${blueprint.validators.find((v) => v.title === title).hash}`),
];

if (process.argv.includes("--check")) {
  if (!existsSync(target)) {
    console.error("blueprint/plutus.json is missing: run `just build`");
    process.exit(1);
  }
  const written = readFileSync(target, "utf-8");
  if (written !== readFileSync(source, "utf-8")) {
    console.error("blueprint/plutus.json no longer matches contracts/plutus.json: re-run `just build`");
    process.exit(1);
  }
  console.log(summary.join("\n"));
  console.log("blueprint/plutus.json matches the pin");
  process.exit(0);
}

mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify(blueprint, null, 2));
console.log(summary.join("\n"));
console.log(`wrote ${target}`);
