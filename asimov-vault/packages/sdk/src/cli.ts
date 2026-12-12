import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { MeshWallet } from "@meshsdk/core";
import type { UTxO } from "@meshsdk/core";

import {
  LOVELACE,
  TUSDM_ASSET_NAME,
  allowanceState,
  claimDrip,
  createAllowanceStream,
  createVault,
  findSettingsUtxo,
  findVaultUtxo,
  freezeFutureDrips,
  fundVault,
  listStreams,
  mintMockTUSDM,
  reclaimUnclaimed,
  vaultAddress,
  vaultBalance,
} from "./index.js";
import { contextFromEnv, fundFromFaucet, throwawayWallet } from "./node.js";
import type { VaultConfig, VestingDatum } from "./index.js";

// Command line driver for the SDK, and the script behind `just mint-tusdm`.
//
//   npm start -- status
//   npm start -- mint-tusdm 1000
//   npm start -- vault                   create the treasury and fund it
//   npm start -- stream 10 3             allocate 10 tADA/day for 3 days to the agent
//   npm start -- claim                   the agent claims what has vested
//   npm start -- freeze                  close the treasury, return the balance
//   npm start -- recover                 the owner recovers the unclaimed remainder
//
// State lives in .asimov/state.json: the vault parameters (re-derivable) and the
// stream datum. On a local devnet the agent's key is generated and kept there
// too; never on a public network.

const here = dirname(fileURLToPath(import.meta.url));
const STATE_DIR = resolve(here, "..", ".asimov");
const STATE_PATH = resolve(STATE_DIR, "state.json");

type StoredDatum = {
  beneficiary: { kind: "key" | "script"; hash: string };
  locker: { kind: "key" | "script"; hash: string };
  vesting: Array<{ policyId: string; assetName: string; total: string }>;
  startTime: number;
  endTime: number;
  recoveryTime: number;
};

interface State {
  adminVkh: string;
  agentVkh: string;
  agentMnemonic?: string[];
  vault?: {
    seedTx: string;
    seedIndex: number;
    settingsSeedTx: string;
    settingsSeedIndex: number;
    walletTokenName?: string;
  };
  stream?: { datum: StoredDatum; total: string; address: string };
}

function readState(): State | undefined {
  if (!existsSync(STATE_PATH)) return undefined;
  return JSON.parse(readFileSync(STATE_PATH, "utf-8")) as State;
}

function writeState(state: State): void {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}

function required<T>(value: T | undefined, message: string): T {
  if (value === undefined) throw new Error(message);
  return value;
}

function reviveDatum(stored: StoredDatum): VestingDatum {
  return {
    beneficiary: stored.beneficiary,
    locker: stored.locker,
    vesting: stored.vesting.map((v) => ({ ...v, total: BigInt(v.total) })),
    startTime: stored.startTime,
    endTime: stored.endTime,
    recoveryTime: stored.recoveryTime,
  };
}

function storeDatum(datum: VestingDatum): StoredDatum {
  return {
    beneficiary: datum.beneficiary,
    locker: datum.locker,
    vesting: datum.vesting.map((v) => ({
      policyId: v.policyId,
      assetName: v.assetName,
      total: v.total.toString(),
    })),
    startTime: datum.startTime,
    endTime: datum.endTime,
    recoveryTime: datum.recoveryTime,
  };
}

function vaultConfigFrom(state: State, vaultAddressValue: string): VaultConfig {
  const vault = required(state.vault, "No vault: run `npm start -- vault` first");
  return {
    seedUtxo: fakeUtxo(vault.seedTx, vault.seedIndex),
    settingsSeedUtxo: fakeUtxo(vault.settingsSeedTx, vault.settingsSeedIndex),
    admin: { kind: "key", hash: state.adminVkh },
    members: [state.adminVkh],
    threshold: 1,
    walletTokenName: vault.walletTokenName,
  } as VaultConfig;
}

// The seed UTxOs are spent once the vault exists, so they are only needed to
// rebuild the script hash. Their value and address are irrelevant to it.
function fakeUtxo(txHash: string, outputIndex: number): UTxO {
  return {
    input: { txHash, outputIndex },
    output: { address: "", amount: [{ unit: "lovelace", quantity: "0" }] },
  };
}

async function main(): Promise<void> {
  const [command = "status", ...args] = process.argv.slice(2);
  const env = await contextFromEnv();
  const state = readState() ?? {
    adminVkh: "",
    agentVkh: process.env.AGENT_VKH ?? "",
  };
  const adminVkh = state.adminVkh || (await adminOf(env));

  if (command === "status") {
    console.log(`network:  ${env.network}${env.isDevnet ? " (local devnet)" : ""}`);
    console.log(`owner:    ${env.ctx.address}`);
    if (!state.vault) {
      console.log("vault:    none yet. Run: npm start -- vault");
      return;
    }
    const config = vaultConfigFrom({ ...state, adminVkh }, "");
    console.log(`vault:    ${vaultAddress(config, env.ctx.networkId)}`);
    console.log(`balance:  ${(await vaultBalance(env.ctx, config)).toString()} lovelace`);
    console.log(`agent:    ${state.agentVkh || state.stream?.datum.beneficiary.hash || "unset"}`);
    if (state.stream) {
      const datum = reviveDatum(state.stream.datum);
      const now = Date.now();
      const view = allowanceState(datum, now);
      const label = state.stream.datum.vesting[0]?.policyId ? "tUSDM" : "lovelace";
    console.log(`stream:   ${view.total} ${label} total, ${view.vested} vested, ${view.locked} locked`);
      console.log(`ends ${new Date(datum.endTime).toISOString()}, recoverable ${new Date(datum.recoveryTime).toISOString()}`);
    }
    return;
  }

  if (command === "mint-tusdm") {
    await ensureFunded(env);
    const amount = BigInt(args[0] ?? "1000") * LOVELACE;
    const minted = await mintMockTUSDM(env.ctx, { amount });
    console.log(`minted ${amount} tUSDM to ${env.ctx.address}`);
    console.log(`  policy id: ${minted.policyId}`);
    console.log(`  unit:      ${minted.unit}`);
    console.log(`  tx:        ${minted.txHash}`);
    console.log(`\nRecord it: TUSDM_POLICY_ID=${minted.policyId}`);
    return;
  }

  if (command === "vault") {
    if (!env.isDevnet) {
      throw new Error("Creating the vault here needs two funded UTxOs; on a public network pass them explicitly through the SDK");
    }
    await ensureFunded(env);
    const seeds = await waitForSeeds(env);
    const agentWords = MeshWallet.brew() as string[];
    const agent = await throwawayWallet(env, agentWords);
    await fundFromFaucet(env, agent.address, "100").catch(() => false);

    const handle = await createVault(env.ctx, {
      seedUtxo: seeds[0],
      settingsSeedUtxo: seeds[1],
      adminVkh,
    });
    // The treasury holds the demo stablecoin, so streams are denominated in it.
    // The ada is there for the wallet UTxO's own min-utxo.
    const minted = await mintMockTUSDM(env.ctx, { amount: 500n * LOVELACE });
    const funded = await fundVault(env.ctx, {
      config: handle.config,
      assets: [
        { unit: "lovelace", quantity: (10n * LOVELACE).toString() },
        { unit: minted.unit, quantity: (500n * LOVELACE).toString() },
      ],
    });
    console.log(`tUSDM policy:   ${minted.policyId}`);

    writeState({
      adminVkh,
      agentVkh: agent.address ? (await import("@meshsdk/core")).resolvePaymentKeyHash(agent.address) : "",
      agentMnemonic: agentWords,
      vault: {
        seedTx: seeds[0].input.txHash,
        seedIndex: seeds[0].input.outputIndex,
        settingsSeedTx: seeds[1].input.txHash,
        settingsSeedIndex: seeds[1].input.outputIndex,
        walletTokenName: handle.config.walletTokenName,
      },
    });
    console.log(`vault created:  ${handle.txHash}`);
    console.log(`  address:      ${handle.identity.vaultAddress}`);
    console.log(`  settings:     ${handle.identity.settingsAddress}`);
    console.log(`funded:         ${funded.txHash} (100 tADA)`);
    return;
  }

  if (command === "stream") {
    const config = vaultConfigFrom({ ...state, adminVkh }, "");
    const daily = BigInt(args[0] ?? "10") * LOVELACE;
    const days = Number(args[1] ?? "3");
    const agentVkh = required(state.agentVkh, "No agent key in state: run `npm start -- vault`");
    const settingsUtxo = await findSettingsUtxo(env.ctx, (await import("./index.js")).settingsFor(config).address);

    const policyId = process.env.TUSDM_POLICY_ID?.trim() ?? "";
    const opened = await createAllowanceStream(env.ctx, {
      config,
      settingsUtxo,
      dailyTotal: daily,
      days,
      agentVkh,
      asset: policyId ? { policyId, assetName: TUSDM_ASSET_NAME } : undefined,
      // Start a day ago so the first claim has something to take.
      startTime: Date.now() - 86_400_000,
    });

    writeState({
      ...state,
      vault: state.vault,
      stream: {
        datum: storeDatum(opened.datum),
        total: opened.total.toString(),
        address: opened.streamAddress,
      },
    });
    console.log(`allocated:  ${opened.allocateTxHash}`);
    console.log(`stream:     ${opened.openTxHash}`);
    const label = policyId ? "tUSDM" : "tADA";
    console.log(`  ${daily / LOVELACE} ${label}/day for ${days} days to ${agentVkh}`);
    return;
  }

  if (command === "claim") {
    const stream = required(state.stream, "No stream: run `npm start -- stream <daily> <days>`");
    const words = state.agentMnemonic ?? process.env.AGENT_MNEMONIC?.split(/\s+/);
    if (!words) throw new Error("Set AGENT_MNEMONIC: the agent signs its own claim");
    const agent = await throwawayWallet(env, words);
    const datum = reviveDatum(stream.datum);
    const utxo = await firstStream(env, stream.address);
    const claimed = await claimDrip(agent.context, { vestingUtxo: utxo, datum });
    const unitLabel = state.stream?.datum.vesting[0]?.policyId ? "tUSDM" : "lovelace";
    console.log(`claimed:    ${claimed.txHash} (${claimed.claimed} ${unitLabel}, ${claimed.stillLocked} still locked)`);
    return;
  }

  if (command === "freeze") {
    const config = vaultConfigFrom({ ...state, adminVkh }, "");
    const frozen = await freezeFutureDrips(env.ctx, { config });
    console.log(`frozen:     ${frozen.txHash} (${frozen.returned} lovelace returned to the owner)`);
    console.log("The treasury is closed. Running streams keep their time locks.");
    return;
  }

  if (command === "recover") {
    const stream = required(state.stream, "No stream to recover");
    const datum = reviveDatum(stream.datum);
    const utxo = await firstStream(env, stream.address);
    const recovered = await reclaimUnclaimed(env.ctx, { vestingUtxo: utxo, datum });
    console.log(`recovered:  ${recovered.txHash} (${recovered.recovered} lovelace)`);
    return;
  }

  console.log(`Unknown command: ${command}`);
  console.log("status | mint-tusdm [amount] | vault | stream [daily] [days] | claim | freeze | recover");
  process.exitCode = 1;
}

/**
 * Give the owner wallet something to spend on a devnet. A fresh chain starts
 * empty, so the faucet call here is what makes the first command work.
 */
async function ensureFunded(env: Awaited<ReturnType<typeof contextFromEnv>>): Promise<void> {
  const utxos = await env.ctx.provider.fetchAddressUTxOs(env.ctx.address);
  if (utxos.length > 0) return;
  if (!env.isDevnet) throw new Error(`The owner wallet ${env.ctx.address} holds nothing; fund it first`);
  await fundFromFaucet(env, env.ctx.address, "2000");
  for (let attempt = 0; attempt < 15; attempt += 1) {
    if ((await env.ctx.provider.fetchAddressUTxOs(env.ctx.address)).length > 0) return;
    await new Promise((r) => setTimeout(r, 2_000));
  }
  throw new Error("The devnet faucet never funded the owner wallet");
}

async function adminOf(env: Awaited<ReturnType<typeof contextFromEnv>>): Promise<string> {
  const { resolvePaymentKeyHash } = await import("@meshsdk/core");
  return resolvePaymentKeyHash(env.ctx.address);
}

async function firstStream(env: Awaited<ReturnType<typeof contextFromEnv>>, address: string): Promise<UTxO> {
  const utxos = await env.ctx.provider.fetchAddressUTxOs(address);
  const utxo = utxos[0];
  if (!utxo) throw new Error(`Nothing at the stream address ${address}`);
  return utxo;
}

async function waitForSeeds(env: Awaited<ReturnType<typeof contextFromEnv>>): Promise<UTxO[]> {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const utxos = await env.ctx.provider.fetchAddressUTxOs(env.ctx.address);
    const spendable = utxos.filter(
      (u) => BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0") > 5n * LOVELACE,
    );
    if (spendable.length >= 2) return spendable;
    // The faucet refuses an address that already has funds, which is fine: it
    // means a previous call worked and the indexer is still catching up.
    await fundFromFaucet(env, env.ctx.address, "1000").catch(() => false);
    await new Promise((r) => setTimeout(r, 3_000));
  }
  throw new Error("The owner wallet never held two spendable UTxOs");
}

main().catch((error: unknown) => {
  // DEBUG=1 keeps the stack: the devnet answers with walls of JSON, and the
  // frame that threw is usually the only useful line.
  console.error(process.env.DEBUG ? error : error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

export { TUSDM_ASSET_NAME };
