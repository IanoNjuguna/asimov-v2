import { MeshWallet, TxBuilder, output, resolvePaymentKeyHash } from "@meshsdk/core";
import { createChainContext, topupOnDevnet } from "asimov-vault-off-chain/node";
import { afterAll, describe, expect, it } from "vitest";

import {
  LOVELACE,
  allowanceState,
  claimDrip,
  createAllowanceStream,
  createVault,
  findSettingsUtxo,
  fundVault,
  settingsFor,
  vaultAddress,
  waitForVaultUtxo,
  type VaultContext,
} from "./index.js";

// End-to-end: the whole flow against a Yaci devnet, the way `just test` runs it
// inside devnet/scripts/devnet-test.sh. Skips without a devnet, so a machine
// without Yaci still gets a green unit run.
//
// It proves the claim, not the plumbing: a budget is allocated, one day of a
// three-day schedule is claimable, the agent takes exactly that, and the rest
// stays locked where the agent cannot reach it.

const hasDevnet = Boolean(process.env.INDEXER_URL);
const networkId = 0;

/**
 * A context with `fresh` set, the way the node context does it: each
 * transaction needs a provider whose cache postdates the previous block.
 */
async function contextFor(words: string[]): Promise<VaultContext> {
  const build = async (): Promise<VaultContext> => {
    const env = {
      network: "preprod" as const,
      networkId: networkId as 0 | 1,
      provider: {
        kind: "yaci" as const,
        url: process.env.INDEXER_URL as string,
        adminUrl: process.env.YACI_ADMIN_URL,
      },
      mnemonic: words,
    };
    const { wallet, provider, network } = await createChainContext({ env });
    return {
      provider,
      wallet,
      address: await wallet.getChangeAddress(),
      network,
      networkId: networkId as 0 | 1,
      fresh: build,
    };
  };
  return build();
}

async function context(): Promise<{ ctx: VaultContext; words: string[] }> {
  const words = MeshWallet.brew() as string[];
  return { words, ctx: await contextFor(words) };
}

describe.skipIf(!hasDevnet)("vault and allowance on a devnet", () => {
  it(
    "funds a treasury, opens a stream, and the agent claims only what vested",
    async () => {
      const { ctx } = await context();
      await topupOnDevnet(ctx.provider, ctx.address, "2000");

      // Two one-shot mints need two seeds.
      const seeds = await waitForSeeds(ctx);
      const adminVkh = resolvePaymentKeyHash(ctx.address);

      const handle = await createVault(ctx, {
        seedUtxo: seeds[0],
        settingsSeedUtxo: seeds[1],
        adminVkh,
      });
      const vaultUtxo = await waitForVaultUtxo(ctx, handle.identity.vaultAddress);
      expect(vaultUtxo.output.address).toBe(vaultAddress(handle.config, networkId));

      await fundVault(ctx, { config: handle.config, amount: 60n * LOVELACE });

      const agentWords = MeshWallet.brew() as string[];
      const agent = await contextFrom(agentWords);
      await topupOnDevnet(agent.ctx.provider, agent.ctx.address, "100");
      const agentVkh = resolvePaymentKeyHash(agent.ctx.address);

      const settingsUtxo = await findSettingsUtxo(ctx, settingsFor(handle.config).address);
      expect(settingsUtxo).toBeDefined();

      const opened = await createAllowanceStream(ctx, {
        config: handle.config,
        settingsUtxo,
        dailyTotal: 10n * LOVELACE,
        days: 3,
        // A day in, so a third has vested.
        startTime: Date.now() - 86_400_000,
        agentVkh,
      });
      expect(opened.total).toBe(30n * LOVELACE);

      const view = allowanceState(opened.datum);
      expect(view.vested).toBeGreaterThan(0n);
      expect(view.locked).toBeGreaterThan(0n);
      expect(view.vested + view.locked).toBe(opened.total);

      const streams = await agent.ctx.provider.fetchAddressUTxOs(opened.streamAddress);
      expect(streams.length).toBeGreaterThan(0);

      const claimed = await claimDrip(agent.ctx, { vestingUtxo: streams[0], datum: opened.datum });
      // Vested grows every second, so the claim is at least what was computed a
      // moment earlier, never less.
      expect(claimed.claimed).toBeGreaterThanOrEqual(view.vested);
      expect(claimed.claimed).toBeLessThan(opened.total);
      expect(claimed.stillLocked).toBe(opened.total - claimed.claimed);

      // The claim could not touch the locked part.
      expect(claimed.stillLocked).toBeGreaterThan(0n);
    },
    240_000,
  );

  /**
   * Two spendable UTxOs at the owner's address.
   *
   * The faucet pays one UTxO per call and rate-limits repeats, so rather than
   * begging it, split what it gave us: a transaction with two outputs to our
   * own address. Deterministic, and it leaves the two seeds the two one-shot
   * mints need.
   */
  async function waitForSeeds(ctx: VaultContext) {
    const spendable = async () => {
      const live = await ctx.fresh!();
      return (await live.provider.fetchAddressUTxOs(live.address)).filter(
        (u) => BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0") > 20n * LOVELACE,
      );
    };

    // The faucet's transaction needs a block or two before the indexer serves it.
    let utxos: Awaited<ReturnType<typeof spendable>> = [];
    for (let attempt = 0; attempt < 20 && utxos.length === 0; attempt += 1) {
      utxos = await spendable();
      if (utxos.length === 0) await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
    if (utxos.length === 0) {
      throw new Error(
        "The owner wallet was never funded: the faucet accepted nothing. A devnet that was " +
          "interrupted answers status:false while its API still looks healthy, so restart it " +
          "(just -f devnet/Justfile clean, then dev) rather than suspecting the wallet.",
      );
    }

    // Two one-shot mints need two seeds, and the faucet pays one UTxO per call,
    // so split what it gave us rather than asking again.
    if (utxos.length === 1) {
      const live = await ctx.fresh!();
      const total = BigInt(utxos[0].output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0");
      const half = total / 2n - 2n * LOVELACE;
      const builder = new TxBuilder({ network: live.network, provider: live.provider });
      const { tx } = await builder.build(
        [
          output({ address: live.address, value: { lovelace: half } }),
          output({ address: live.address, value: { lovelace: total - half - 3n * LOVELACE } }),
        ],
        { payer: live.wallet },
      );
      await live.provider.submitTx(await live.wallet.signTx(tx));
      for (let attempt = 0; attempt < 15; attempt += 1) {
        utxos = await spendable();
        if (utxos.length >= 2) break;
        await new Promise((resolve) => setTimeout(resolve, 2_000));
      }
    }

    if (utxos.length < 2) throw new Error("Could not get two spendable UTxOs for the two seeds");
    return utxos;
  }

  async function contextFrom(words: string[]) {
    return { ctx: await contextFor(words) };
  }
});

afterAll(() => {
  // Nothing to tear down: the devnet is owned by devnet/scripts/devnet-test.sh.
});
