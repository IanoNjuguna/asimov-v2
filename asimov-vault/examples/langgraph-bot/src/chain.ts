import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { type UTxO } from "@meshsdk/core";
import {
  TUSDM_ASSET_NAME,
  allowanceAddress,
  type VaultContext,
  type VestingDatum,
} from "@asimov-vault/sdk";
import { contextFromEnv, throwawayWallet } from "@asimov-vault/sdk/node";

// Chain plumbing for the bot: where the stream is, who the agent is, what the
// merchant wants, and which stablecoin we are paying with.

const here = dirname(fileURLToPath(import.meta.url));
// The demo's state: written by `just -f packages/sdk/Justfile stream`, which is
// what created the stream this bot spends from.
const STATE_PATH = resolve(here, "..", "..", "..", "packages", "sdk", ".asimov", "state.json");

interface StoredDatum {
  beneficiary: { kind: "key" | "script"; hash: string };
  locker: { kind: "key" | "script"; hash: string };
  vesting: Array<{ policyId: string; assetName: string; total: string }>;
  startTime: number;
  endTime: number;
  recoveryTime: number;
}

interface DemoState {
  adminVkh: string;
  agentVkh: string;
  agentMnemonic?: string[];
  stream?: { datum: StoredDatum; total: string; address: string };
}

export function readDemoState(): DemoState {
  if (!existsSync(STATE_PATH)) {
    throw new Error(
      `No demo state at ${STATE_PATH}. Run: just -f packages/sdk/Justfile vault, then stream 10 3`,
    );
  }
  return JSON.parse(readFileSync(STATE_PATH, "utf-8")) as DemoState;
}

export function reviveDatum(stored: StoredDatum): VestingDatum {
  return {
    beneficiary: stored.beneficiary,
    locker: stored.locker,
    vesting: stored.vesting.map((v) => ({ ...v, total: BigInt(v.total) })),
    startTime: stored.startTime,
    endTime: stored.endTime,
    recoveryTime: stored.recoveryTime,
  };
}

/** The agent's own signing context: its key, its balance, nothing else. */
export async function agentContext(): Promise<{ context: VaultContext; agentVkh: string }> {
  const env = await contextFromEnv();
  const state = readDemoState();
  const words = state.agentMnemonic ?? process.env.AGENT_MNEMONIC?.split(/\s+/);
  if (!words) throw new Error("No agent key: set AGENT_MNEMONIC, or run the SDK `vault` command first");
  const agent = await throwawayWallet(env, words);
  return { context: agent.context, agentVkh: state.agentVkh };
}

/** The stream UTxOs, paired with the datum the CLI wrote when it opened them. */
export async function streamsFor(
  context: VaultContext,
): Promise<Array<{ utxo: UTxO; datum: VestingDatum }>> {
  const state = readDemoState();
  if (!state.stream) throw new Error("No stream in the demo state: run `just -f packages/sdk/Justfile stream 10 3`");
  const utxos = await context.provider.fetchAddressUTxOs(allowanceAddress(context.networkId));
  return utxos.map((utxo) => ({ utxo, datum: reviveDatum(state.stream!.datum) }));
}

/**
 * Where the agent spends its budget: MERCHANT_ADDRESS, or the agent's own
 * address when none is configured. Paying itself is a thin demo, but it is a
 * real transfer and it never pretends to be a merchant.
 */
export function merchantAddress(agentAddress: string): string {
  return process.env.MERCHANT_ADDRESS?.trim() || agentAddress;
}

/** The tUSDM unit, or undefined when the policy id is not configured. */
export function tUSDM(): string | undefined {
  const policyId = process.env.TUSDM_POLICY_ID?.trim();
  return policyId ? policyId + TUSDM_ASSET_NAME : undefined;
}
