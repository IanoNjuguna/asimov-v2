import {
  MeshWallet,
  TxBuilder,
  resolvePaymentKeyHash,
  type Asset,
  type PartEntry,
  type UTxO,
} from "@meshsdk/core";

import {
  allowanceAddress,
  allowanceDatum,
  claimAllowanceParts,
  openAllowanceParts,
  stillLocked,
  vestedNow,
  type AllowanceSpec,
} from "./allowance.js";
import { createChainContext, createProvider, loadEnv, topupOnDevnet, type ChainProvider } from "./node.js";
import {
  allocateParts,
  createVaultParts,
  emptyWalletDatum,
  fundVaultParts,
  settingsFor,
  vaultAddress,
  type VaultConfig,
} from "./vault.js";

// End-to-end demo on a local devnet, the flow the dashboard drives:
//
//   treasury (smart wallet) -> allocation -> allowance stream -> agent claim
//
//   npm run demo
//
// Requires a running devnet (`just -f devnet/Justfile dev`) and MNEMONIC in
// .env.local. The agent's key is generated for the run, because a devnet budget
// is worth nothing and persisting a key is the habit we do not want.

const LOVELACE = 1_000_000n;
const ADA = "lovelace";

const log = (msg: string) => console.log(msg);

function amountOf(utxo: UTxO, unit = ADA): bigint {
  return BigInt(utxo.output.amount.find((a) => a.unit === unit)?.quantity ?? "0");
}

function unitOf(quantity: bigint): Asset[] {
  return [{ unit: ADA, quantity: quantity.toString() }];
}

/**
 * Read an address's UTxOs from the indexer over HTTP.
 *
 * Not `provider.fetchAddressUTxOs`: the Yaci provider caches per address and
 * still lists the UTxO a freshly submitted transaction spent. The
 * Blockfrost-compatible API is the devnet's own seam and is accurate.
 */
async function utxosAt(indexerUrl: string, address: string): Promise<UTxO[]> {
  const base = indexerUrl.replace(/\/$/, "");
  const response = await fetch(`${base}/addresses/${address}/utxos?count=100&page=1`);
  if (!response.ok) throw new Error(`Indexer refused ${address}: ${response.status}`);
  const rows = (await response.json()) as Array<{
    tx_hash: string;
    output_index: number;
    address: string;
    amount: Array<{ unit: string; quantity: string }>;
    inline_datum?: string | null;
    data_hash?: string | null;
  }>;
  return rows.map((row) => ({
    input: { txHash: row.tx_hash, outputIndex: row.output_index },
    output: {
      address: row.address,
      amount: row.amount,
      plutusData: row.inline_datum ?? undefined,
      dataHash: row.data_hash ?? undefined,
    },
  }));
}

/**
 * The UTxO a specific transaction created at `address`.
 *
 * Exact, unlike scanning the address: the indexer lags, so a scan right after a
 * submission can return the output the previous transaction left behind.
 */
async function utxoFromTx(
  indexerUrl: string,
  txHash: string,
  address: string,
  label: string,
): Promise<UTxO> {
  const base = indexerUrl.replace(/\/$/, "");
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await fetch(`${base}/txs/${txHash}/utxos`);
    if (response.ok) {
      const body = (await response.json()) as {
        outputs: Array<{
          output_index: number;
          address: string;
          amount: Array<{ unit: string; quantity: string }>;
          inline_datum?: string | null;
          data_hash?: string | null;
        }>;
      };
      const out = body.outputs.find((o) => o.address === address);
      if (out) {
        return {
          input: { txHash, outputIndex: out.output_index },
          output: {
            address: out.address,
            amount: out.amount,
            plutusData: out.inline_datum ?? undefined,
            dataHash: out.data_hash ?? undefined,
          },
        };
      }
    }
    await new Promise((r) => setTimeout(r, 2_000));
  }
  throw new Error(`${label}: ${txHash} produced no output at ${address}`);
}

/**
 * Wait until the indexer has the transaction, then a beat longer.
 *
 * The devnet's node accepts a transaction as soon as it is in the mempool but
 * the indexer only serves its outputs after it is in a block, so building the
 * next transaction too early selects UTxOs this one just spent, and the node
 * rejects it with "All inputs are spent".
 */
async function waitForTx(indexerUrl: string, txHash: string): Promise<void> {
  const base = indexerUrl.replace(/\/$/, "");
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const response = await fetch(`${base}/txs/${txHash}`);
    if (response.ok) {
      await new Promise((r) => setTimeout(r, 2_000));
      return;
    }
    await new Promise((r) => setTimeout(r, 1_500));
  }
  throw new Error(`Indexer never served transaction ${txHash}`);
}

/** The first UTxO at an address, waiting for the indexer if it is not there yet. */
async function waitForUtxo(indexerUrl: string, address: string, label: string): Promise<UTxO> {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const rows = await utxosAt(indexerUrl, address);
    if (rows.length > 0) return rows[0];
    await new Promise((r) => setTimeout(r, 2_000));
  }
  throw new Error(`${label}: nothing at ${address}`);
}

/** Ask the faucet until the address holds at least two spendable UTxOs. */
async function ensureSeeds(
  provider: ChainProvider,
  indexerUrl: string,
  address: string,
): Promise<UTxO[]> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const spendable = (await utxosAt(indexerUrl, address)).filter((u) => amountOf(u) > 5n * LOVELACE);
    if (spendable.length >= 2) return spendable;
    // The faucet pays one UTxO per call, so ask again rather than split one.
    if (attempt > 0) await topupOnDevnet(provider, address, "1000");
    await new Promise((r) => setTimeout(r, 3_000));
  }
  return (await utxosAt(indexerUrl, address)).filter((u) => amountOf(u) > 5n * LOVELACE);
}

async function main(): Promise<void> {
  const loaded = loadEnv();
  if (!loaded.ok) throw new Error(`Missing configuration: ${loaded.missing.join(", ")}`);
  const { env } = loaded;
  // The demo runs against a devnet: it reads through the indexer directly.
  if (env.provider.kind !== "yaci") {
    throw new Error("npm run demo needs a local devnet: start one with just -f devnet/Justfile dev");
  }
  const indexerUrl = env.provider.url;
  const { wallet, provider, network } = await createChainContext({ env });

  const ownerWords = env.mnemonic;
  const ownerAddress = await wallet.getChangeAddress();
  log(`owner  ${ownerAddress}`);
  await topupOnDevnet(provider, ownerAddress, "2000");
  log("faucet funded the owner with 2000 tADA");

  // Each one-shot mint spends its own seed, so the owner needs two UTxOs.
  const seeds = await ensureSeeds(provider, indexerUrl, ownerAddress);
  if (seeds.length < 2) throw new Error("The owner wallet needs two spendable UTxOs; run the faucet again");

  const adminVkh = resolvePaymentKeyHash(ownerAddress);
  const config: VaultConfig = {
    seedUtxo: seeds[0],
    settingsSeedUtxo: seeds[1],
    admin: { kind: "key", hash: adminVkh },
    members: [adminVkh],
    threshold: 1,
  };
  const vaultAddr = vaultAddress(config, env.networkId);
  const settingsAddr = settingsFor(config).address;
  log(`vault  ${vaultAddr}`);

  const agentWords = MeshWallet.brew() as string[];
  const agent = await freshWallet(agentWords, env.networkId, provider);
  const agentAddress = await agent.getChangeAddress();
  const agentVkh = resolvePaymentKeyHash(agentAddress);
  await topupOnDevnet(provider, agentAddress, "100");
  log(`agent  ${agentVkh}`);

  /**
   * Build and submit one transaction from a freshly initialised wallet.
   *
   * Fresh on purpose: MeshWallet reads its UTxOs through the provider's cache,
   * and on a devnet the block containing the last transaction often has not
   * arrived when the next one is built, so a reused wallet spends inputs that
   * are already gone.
   */
  const submit = async (words: string[], parts: PartEntry[], label: string): Promise<string> => {
    const p = createProvider(env.provider);
    const w = await freshWallet(words, env.networkId, p);
    const builder = new TxBuilder({ network: network as never, provider: p });
    const { tx } = await builder.build(parts, { payer: w });
    const txHash = await w.submitTx(await w.signTx(tx));
    log(`${label}: ${txHash}`);
    await waitForTx(indexerUrl, txHash);
    return txHash;
  };

  // 1. Create the treasury: the settings UTxO carrying the M-of-N floor and the
  //    wallet NFT, in one transaction.
  const createHash = await submit(ownerWords, createVaultParts(config, { networkId: env.networkId }), "vault created");

  // 2. Fund it.
  const vaultUtxo = await utxoFromTx(indexerUrl, createHash, vaultAddr, "treasury");
  const fundHash = await submit(
    ownerWords,
    fundVaultParts({
      config,
      walletUtxo: vaultUtxo,
      datum: emptyWalletDatum(),
      deposit: unitOf(100n * LOVELACE),
    }),
    "treasury funded with 100 tADA",
  );

  // 3. Allocate a 3-day budget out of the treasury. The wallet's payout output
  //    carries no datum, so the budget lands on the owner's address first.
  const fundedVault = await utxoFromTx(indexerUrl, fundHash, vaultAddr, "funded treasury");
  const settingsUtxo = await waitForUtxo(indexerUrl, settingsAddr, "settings");

  const spec: AllowanceSpec = {
    asset: { policyId: "", assetName: "" },
    dailyTotal: 10n * LOVELACE,
    days: 3,
    // Start the schedule a day ago so the very first claim has something to take.
    startTime: Date.now() - 24 * 60 * 60 * 1000,
  };
  const budget = spec.dailyTotal * BigInt(spec.days);
  const vaultLovelace = amountOf(fundedVault);
  if (vaultLovelace <= budget) throw new Error("The treasury holds no more than the budget: fund it first");
  log(`treasury holds ${vaultLovelace} lovelace, allocating ${budget}`);

  await submit(
    ownerWords,
    allocateParts({
      config,
      walletUtxo: fundedVault,
      settingsUtxo,
      datum: emptyWalletDatum(),
      to: ownerAddress,
      amount: unitOf(budget),
    }),
    `allocated ${Number(budget / LOVELACE)} tADA for the stream`,
  );

  // 4. Lock the allocation into the allowance stream.
  const datum = allowanceDatum(spec, {
    beneficiary: { kind: "key", hash: agentVkh },
    locker: { kind: "key", hash: adminVkh },
  });
  const streamAddress = allowanceAddress(env.networkId);
  const openHash = await submit(
    ownerWords,
    openAllowanceParts(spec, { beneficiary: datum.beneficiary, locker: datum.locker }, { networkId: env.networkId }),
    "stream opened",
  );

  // 5. The agent claims what has vested.
  const streamUtxo = await utxoFromTx(indexerUrl, openHash, streamAddress, "stream");
  const now = Date.now();
  log(`vested ${vestedNow(datum, now)} of ${budget}, still locked ${stillLocked(datum, now)}`);

  const before = (await utxosAt(indexerUrl, agentAddress)).reduce((sum, u) => sum + amountOf(u), 0n);
  await submit(agentWords, claimAllowanceParts(streamUtxo, datum, { validFrom: now }), "agent claimed");

  const after = (await utxosAt(indexerUrl, agentAddress)).reduce((sum, u) => sum + amountOf(u), 0n);
  log(`agent balance moved ${(after - before).toString()} lovelace`);

  const remaining = (await utxosAt(indexerUrl, vaultAddr)).filter((u) => u.output.plutusData);
  log(`treasury still holds ${remaining.reduce((s, u) => s + amountOf(u), 0n).toString()} lovelace`);
  const left = (await utxosAt(indexerUrl, streamAddress)).reduce((s, u) => s + amountOf(u), 0n);
  log(`stream still holds ${left.toString()} lovelace for later drips`);
  log("done");
}

async function freshWallet(words: string[], networkId: 0 | 1, provider: ChainProvider): Promise<MeshWallet> {
  const wallet = new MeshWallet({
    networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  return wallet;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
