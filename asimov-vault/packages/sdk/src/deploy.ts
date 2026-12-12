import { existsSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { TxBuilder, output, resolvePaymentKeyHash, resolveScriptHash } from "@meshsdk/core";

import {
  LOVELACE,
  allowanceAddress,
  allowanceScript,
  createVault,
  fundVault,
  mintMockTUSDM,
  waitForVaultUtxo,
  type VaultContext,
  type VaultHandle,
} from "./index.js";
import { contextFromEnv } from "./node.js";

// Deploy the treasury to a public testnet (Preprod) and record what landed.
//
//   just deploy-preprod
//
// Needs, in .env.local: MNEMONIC (the owner, funded with tADA) and either
// BLOCKFROST_PROJECT_ID or DEMETER_API_KEY. It refuses to run against a devnet:
// the devnet's CLI already creates a treasury, and a deploy record for a chain
// that will be thrown away is worse than none.
//
// Writes DEPLOYMENT.md at the repository root with the addresses, script hashes,
// transaction ids and the tUSDM policy id, and prints the README rows to paste.

const here = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(here, "..", "..", "..");
const DEPLOYMENT_PATH = resolve(PROJECT_ROOT, "DEPLOYMENT.md");

const FUNDING_TARGET = 15n * LOVELACE;
const TREASURY_FUNDING = 10n * LOVELACE;
const TUSDM_SUPPLY = 1000n * LOVELACE;

function amountOf(utxo: { output: { amount: Array<{ unit: string; quantity: string }> } }): bigint {
  return BigInt(utxo.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0");
}

async function balance(ctx: VaultContext): Promise<bigint> {
  const utxos = await ctx.provider.fetchAddressUTxOs(ctx.address);
  return utxos.reduce((sum, utxo) => sum + amountOf(utxo), 0n);
}

/** Two one-shot mints need two seeds; split one UTxO when the wallet has only one. */
async function seeds(ctx: VaultContext): Promise<{ first: unknown; second: unknown }> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const utxos = (await ctx.provider.fetchAddressUTxOs(ctx.address)).filter(
      (u) => amountOf(u) > 3n * LOVELACE,
    );
    if (utxos.length >= 2) return { first: utxos[0], second: utxos[1] };
    if (utxos.length === 0) throw new Error("The owner wallet holds no spendable UTxOs");
    if (attempt > 2 && utxos.length === 1) {
      const total = amountOf(utxos[0]);
      const half = total / 2n - LOVELACE;
      const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
      const { tx } = await builder.build(
        [
          output({ address: ctx.address, value: { lovelace: half } }),
          output({ address: ctx.address, value: { lovelace: total - half - 2n * LOVELACE } }),
        ],
        { payer: ctx.wallet },
      );
      await ctx.provider.submitTx(await ctx.wallet.signTx(tx));
    }
    await new Promise((resolve) => setTimeout(resolve, 4_000));
  }
  throw new Error("Could not get two spendable UTxOs to seed the two one-shot mints");
}

async function main(): Promise<void> {
  const loaded = await contextFromEnv();
  if (loaded.isDevnet) {
    throw new Error(
      "This is a devnet. Use `just -f packages/sdk/Justfile vault` instead, or point .env at Preprod.",
    );
  }
  const ctx = loaded.ctx;
  console.log(`network:  ${loaded.network}`);
  console.log(`owner:    ${ctx.address}`);

  const available = await balance(ctx);
  console.log(`balance:  ${available} lovelace`);
  if (available < FUNDING_TARGET) {
    console.error(
      `\nFund ${ctx.address} with at least ${FUNDING_TARGET / LOVELACE} tADA ` +
        `(https://docs.cardano.org/cardano-testnets/tools/faucet), then run this again.`,
    );
    process.exitCode = 1;
    return;
  }

  const { first, second } = await seeds(ctx);
  const adminVkh = resolvePaymentKeyHash(ctx.address);

  const handle: VaultHandle = await createVault(ctx, {
    seedUtxo: first as never,
    settingsSeedUtxo: second as never,
    adminVkh,
  });
  console.log(`vault created:  ${handle.txHash}`);

  await waitForVaultUtxo(ctx, handle.identity.vaultAddress);
  const funded = await fundVault(ctx, { config: handle.config, amount: TREASURY_FUNDING });
  console.log(`treasury funded: ${funded.txHash}`);

  const minted = await mintMockTUSDM(ctx, { amount: TUSDM_SUPPLY });
  console.log(`tUSDM minted:    ${minted.txHash}`);

  // The allowance script is unparameterised, so one hash serves every deployment.
  const vestingScript = allowanceScript();
  const vestingHash = resolveScriptHash(vestingScript.code, vestingScript.version);

  const rows = [
    ["Network", loaded.network],
    ["Owner (admin) key hash", adminVkh],
    ["Treasury address", handle.identity.vaultAddress],
    ["Settings address", handle.identity.settingsAddress],
    ["Allowance script hash", vestingHash],
    ["Allowance address", allowanceAddress(ctx.networkId)],
    ["tUSDM policy id", minted.policyId],
    ["tUSDM unit", minted.unit],
    ["Create transaction", handle.txHash],
    ["Funding transaction", funded.txHash],
    ["Mint transaction", minted.txHash],
  ] as const;

  const stamp = new Date().toISOString();
  const body = [
    "# Deployment record",
    "",
    `Written by \`just deploy-preprod\` at ${stamp}. This is the only file that should`,
    "claim something is live; the README's table points here.",
    "",
    "| Value | Value |",
    "|---|---|",
    ...rows.map(([label, value]) => `| ${label} | \`${value}\` |`),
    "",
    "## Checklist for the submission",
    "",
    "- [ ] Point the dashboard at this deployment (`apps/web/.env.local`)",
    "- [ ] Paste the treasury and settings addresses into the README table",
    "- [ ] Paste the tUSDM policy id into the README and into `.env.local` as `TUSDM_POLICY_ID`",
    "- [ ] Record one claim from the demo stream before claiming anything in the video",
    "",
  ].join("\n");

  writeFileSync(DEPLOYMENT_PATH, body);
  console.log(`\nWrote ${DEPLOYMENT_PATH}`);
  for (const [label, value] of rows) console.log(`  ${label}: ${value}`);
  console.log(
    `\nNext: copy the three addresses and the policy id into the README's deployment table.`,
  );

  if (!existsSync(DEPLOYMENT_PATH)) {
    // Unreachable, but a silent failure here would be a false "deployed" claim.
    throw new Error("The deployment record was not written");
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
