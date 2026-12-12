import { MeshWallet } from "@meshsdk/core";
import { createChainContext, loadEnv, topupOnDevnet } from "asimov-vault-off-chain/node";

import type { VaultContext } from "./index.js";

/**
 * Node-only helpers: build a `VaultContext` from the shared environment so a
 * script, a bot or a CLI can run the SDK with a mnemonic-backed wallet.
 *
 * Reads ../.env, ../.env.example's keys via .env.local, and .env.local, in that
 * order. A local devnet (INDEXER_URL set) wins over any provider key.
 */

export interface EnvContext {
  ctx: VaultContext;
  /** True when the chain is the local devnet, which can fund wallets itself. */
  isDevnet: boolean;
  network: string;
}

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The project root, wherever the process was started from: this file lives at
// packages/sdk/src, so the root is three levels up.
const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PROJECT_ROOT = resolve(PACKAGE_DIR, "..", "..");

/** The env files this package reads, in precedence order (first wins). */
export const DEFAULT_ENV_FILES = [
  resolve(PROJECT_ROOT, ".env"),
  resolve(PROJECT_ROOT, ".env.local"),
  resolve(PROJECT_ROOT, "off-chain", ".env.local"),
  resolve(PACKAGE_DIR, ".env.local"),
  resolve(PACKAGE_DIR, ".env"),
];

/** Fail early, and in words, when the provider key is wrong or the network is off. */
export async function assertProviderAnswers(
  provider: { fetchLatestBlock: () => Promise<unknown> },
  kind: string,
  network: string,
): Promise<void> {
  try {
    await provider.fetchLatestBlock();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const status = /403|Forbidden|Invalid project token/i.test(detail)
      ? `the project id was rejected (${kind})`
      : `the provider did not answer (${kind})`;
    throw new Error(
      `${status} for ${network}. Check BLOCKFROST_PROJECT_ID (it must be a ${network} project) ` +
        `or DEMETER_KEY in .env.local. The provider said: ${detail.slice(0, 200)}`,
    );
  }
}

export async function contextFromEnv(envFiles: string[] = DEFAULT_ENV_FILES): Promise<EnvContext> {
  const loaded = loadEnv(envFiles);
  if (!loaded.ok) {
    throw new Error(`Missing configuration: ${loaded.missing.join(", ")}. See .env.example`);
  }
  const { env } = loaded;
  const { wallet, provider, network } = await createChainContext({ env });
  const address = await wallet.getChangeAddress();

  // A provider with a bad key answers an address query with an empty list, not an
  // error, which reads as "your wallet has nothing". Ask for one block instead:
  // that call surfaces the 403 and names the problem.
  if (env.provider.kind !== "yaci") {
    await assertProviderAnswers(provider, env.provider.kind, env.network);
  }

  // Each transaction gets its own provider and wallet: the provider caches
  // address balances, and on a devnet the block containing the previous
  // transaction has usually not arrived when the next one is built, so a shared
  // cache selects inputs that are already spent.
  const fresh = async (): Promise<VaultContext> => {
    const next = await createChainContext({ env });
    return {
      provider: next.provider,
      wallet: next.wallet,
      address: await next.wallet.getChangeAddress(),
      network: next.network,
      networkId: env.networkId,
    };
  };

  return {
    ctx: { provider, wallet, address, network, networkId: env.networkId, fresh },
    isDevnet: env.provider.kind === "yaci",
    network: env.network,
  };
}

/** Ask the devnet faucet for ADA. Returns false on a public network. */
export async function fundFromFaucet(env: EnvContext, address: string, ada: string): Promise<boolean> {
  return topupOnDevnet(env.ctx.provider as never, address, ada);
}

/** A throwaway signing wallet, for the agent in a local demo. */
export async function throwawayWallet(
  env: EnvContext,
  seedWords: string[],
): Promise<{ wallet: MeshWallet; address: string; context: VaultContext }> {
  const wallet = new MeshWallet({
    networkId: env.ctx.networkId,
    fetcher: env.ctx.provider as never,
    submitter: env.ctx.provider as never,
    key: { type: "mnemonic", words: seedWords },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();

  const makeWallet = async (provider: VaultContext["provider"]) => {
    const next = new MeshWallet({
      networkId: env.ctx.networkId,
      fetcher: provider as never,
      submitter: provider as never,
      key: { type: "mnemonic", words: seedWords },
    });
    await next.init();
    return next;
  };

  // A fresh context must stay the *agent's*: it carries a new wallet, not the
  // owner's, so the claim is signed by the beneficiary the datum names.
  const fresh = async (): Promise<VaultContext> => {
    const base = env.ctx.fresh ? await env.ctx.fresh() : env.ctx;
    const rewritten = await makeWallet(base.provider);
    return { ...base, wallet: rewritten, address: await rewritten.getChangeAddress() };
  };

  return {
    wallet,
    address,
    context: { ...env.ctx, wallet, address, fresh },
  };
}
