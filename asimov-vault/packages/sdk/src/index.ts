import {
  ForgeScript,
  TxBuilder,
  builtinByteString,
  resolveNativeScriptHash,
  resolvePaymentKeyHash,
  type Asset,
  type IFetcher,
  type ISubmitter,
  type NativeScript,
  type NetworkInput,
  type PartEntry,
  type UTxO,
} from "@meshsdk/core";
import { nftNameFromRef, type Credential, type VestingDatum } from "@contracts-library/meshjs";
import {
  allowanceAddress,
  allowanceDatum,
  allowanceScript,
  claimAllowanceParts,
  openAllowanceParts,
  recoverAllowanceParts,
  stillLocked,
  vestedNow,
  type AllowanceSpec,
  allocateParts,
  closeVaultParts,
  createVaultParts,
  emptyWalletDatum,
  fundVaultParts,
  settingsFor,
  vaultAddress,
  type VaultConfig,
} from "asimov-vault-off-chain";
import { mint, output } from "@meshsdk/core";

/**
 * Asimov Vault SDK.
 *
 * A treasury on Cardano (the upstream Smart Wallet) that pays an AI agent a
 * budget which unlocks over time (the upstream Linear Vesting). The agent holds
 * no membership and no admin key: it can claim what has vested and nothing else.
 *
 * Every function takes a context holding a provider and a signing wallet, so the
 * same code drives a server-side `MeshWallet` and a browser's CIP-30 wallet.
 */

/** Anything that can read the chain and submit what the wallet signed. */
export type ChainProvider = IFetcher & ISubmitter;

/** A MeshWallet (server) or a BrowserWallet (dapp). Both sign for an address they own. */
export interface SigningWallet {
  getChangeAddress(): Promise<string>;
  signTx(tx: string, partialSign?: boolean): Promise<string>;
}

export interface VaultContext {
  provider: ChainProvider;
  wallet: SigningWallet;
  address: string;
  network: NetworkInput;
  networkId: 0 | 1;
  /**
   * Optional: rebuild this context against a fresh provider and wallet.
   *
   * Providers cache address balances and a wallet caches its UTxOs, so a
   * transaction built right after another one can select inputs the first
   * already spent. The node context supplies this; a browser wallet does not
   * need it, because each signature goes through the user's own wallet.
   */
  fresh?: () => Promise<VaultContext>;
}

/** Everything a vault needs to be re-derived later: the parameters, not the state. */
export interface VaultIdentity {
  vaultAddress: string;
  settingsAddress: string;
  adminVkh: string;
  members: string[];
  threshold: number;
}

export interface VaultHandle {
  config: VaultConfig;
  identity: VaultIdentity;
  txHash: string;
}

const ADA = "lovelace";

/** Base units per ADA. */
export const LOVELACE = 1_000_000n;

/** Asset name of the mock stablecoin, hex ("tUSDM"). */
export const TUSDM_ASSET_NAME = "745553444d";

function build(ctx: VaultContext): TxBuilder {
  return new TxBuilder({ network: ctx.network, provider: ctx.provider });
}

/**
 * Ask the wallet to sign, and stop waiting if it never answers.
 *
 * Two things go wrong here and look the same from the page. Mesh asks for a
 * complete signature by default, so a wallet that cannot satisfy every key can
 * hold the request instead of returning; and a browser wallet with its window in
 * the background holds it too. Partial signing asks for exactly the keys the
 * wallet holds, which is all a deposit needs, and the race turns silence into a
 * sentence after 90 seconds.
 */
async function sign(ctx: VaultContext, tx: string): Promise<string> {
  const silence = new Promise<never>((_, reject) => {
    setTimeout(
      () =>
        reject(
          new Error(
            "The wallet did not answer within 90 seconds. If a signing window is open behind the browser, finish or close it, then try again.",
          ),
        ),
      90_000,
    );
  });
  return Promise.race([ctx.wallet.signTx(tx, true), silence]);
}

async function submit(ctx: VaultContext, parts: PartEntry[]): Promise<string> {
  // A fresh context when one is available: see VaultContext.fresh.
  const live = ctx.fresh ? await ctx.fresh() : ctx;
  const { tx } = await build(live).build(parts, { payer: live.wallet });
  const txHash = await live.provider.submitTx(await sign(live, tx));
  await waitUntilIndexed(live, txHash);
  return txHash;
}

/**
 * Wait until the indexer serves the transaction, which is when its outputs and
 * its spent inputs are reflected in address queries.
 *
 * A node accepts a transaction from the mempool; the indexer sees it once it is
 * in a block. Building the next transaction in between selects inputs this one
 * just spent, and the node rejects it with "All inputs are spent". Bounded, and
 * silent on a provider that cannot answer the query.
 */
async function waitUntilIndexed(ctx: VaultContext, txHash: string): Promise<void> {
  const fetcher = ctx.provider as unknown as { fetchTxInfo?: (hash: string) => Promise<unknown> };
  if (typeof fetcher.fetchTxInfo !== "function") return;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      await fetcher.fetchTxInfo(txHash);
      // Indexed. One more beat so the address index matches the transaction.
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
    }
  }
}

/** The treasury's UTxO: the one at its address carrying an inline datum. */
export async function findVaultUtxo(ctx: VaultContext, vaultAddress: string): Promise<UTxO | undefined> {
  const utxos = await ctx.provider.fetchAddressUTxOs(vaultAddress);
  return utxos.find((u) => Boolean(u.output.plutusData));
}

/**
 * Wait for the treasury UTxO to appear.
 *
 * The devnet's indexer serves a transaction's outputs a block or two after the
 * node accepts it, so the step right after a submission has to wait rather than
 * assume the chain already reflects it.
 */
export async function waitForVaultUtxo(
  ctx: VaultContext,
  vaultAddress: string,
  attempts = 15,
): Promise<UTxO> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const live = ctx.fresh ? await ctx.fresh() : ctx;
    const utxo = await findVaultUtxo(live, vaultAddress);
    if (utxo) return utxo;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error(`No treasury UTxO at ${vaultAddress}: create the vault first`);
}

/** The settings UTxO holding the M-of-N floor, which a spend reads as a reference input. */
export async function findSettingsUtxo(ctx: VaultContext, settingsAddress: string): Promise<UTxO | undefined> {
  const utxos = await ctx.provider.fetchAddressUTxOs(settingsAddress);
  return utxos[0];
}

/** Every stream UTxO at the allowance script address. */
export async function listStreams(ctx: VaultContext, networkId: 0 | 1 = 0): Promise<UTxO[]> {
  return ctx.provider.fetchAddressUTxOs(allowanceAddress(networkId));
}

/**
 * Create the treasury: the settings UTxO carrying the M-of-N floor, and the
 * wallet NFT, in one transaction.
 *
 * `adminVkh` is the human or DAO. The agent is never a member here.
 */
export async function createVault(
  ctx: VaultContext,
  options: {
    seedUtxo: UTxO;
    settingsSeedUtxo: UTxO;
    adminVkh: string;
    members?: string[];
    threshold?: number;
    walletTokenName?: string;
    initialFunds?: bigint;
    applyDelayMs?: number;
  },
): Promise<VaultHandle> {
  const members = options.members ?? [options.adminVkh];
  const admin: Credential = { kind: "key", hash: options.adminVkh };
  const config: VaultConfig = {
    seedUtxo: options.seedUtxo,
    settingsSeedUtxo: options.settingsSeedUtxo,
    admin,
    members,
    threshold: options.threshold ?? 1,
    walletTokenName: options.walletTokenName,
    applyDelayMs: options.applyDelayMs,
  };
  // Resolve the token name now: it is derived from the seed when the caller does
  // not name one, and a caller that persists `config` needs the value the chain
  // actually got, not the one it passed in.
  config.walletTokenName = config.walletTokenName ?? nftNameFromRef(config.seedUtxo.input);

  const parts: PartEntry[] = [...createVaultParts(config, { networkId: ctx.networkId })];

  const identity: VaultIdentity = {
    vaultAddress: vaultAddress(config, ctx.networkId),
    settingsAddress: settingsFor(config).address,
    adminVkh: options.adminVkh,
    members,
    threshold: config.threshold,
  };

  const txHash = await submit(ctx, parts);
  return { config, identity, txHash };
}

/**
 * Add funds to the treasury. Deposits are open when no depositor script is set.
 *
 * Pass `amount` for ada or `assets` for anything else (a stablecoin, for
 * instance), so the treasury can hold what the streams are denominated in.
 */
export async function fundVault(
  ctx: VaultContext,
  options: { config: VaultConfig; amount?: bigint; assets?: Asset[] },
): Promise<{ txHash: string; balance: bigint }> {
  const deposit = options.assets ?? [{ unit: ADA, quantity: (options.amount ?? 0n).toString() }];
  const address = vaultAddress(options.config, ctx.networkId);
  const walletUtxo = await waitForVaultUtxo(ctx, address);

  const txHash = await submit(
    ctx,
    fundVaultParts({
      config: options.config,
      walletUtxo,
      datum: emptyWalletDatum(),
      deposit,
    }),
  );
  const lovelace = deposit.find((a) => a.unit === ADA);
  return { txHash, balance: BigInt(lovelace?.quantity ?? "0") };
}

/**
 * Split the wallet's single spendable UTxO into two, so the two one-shot mints
 * that create a treasury each have their own seed.
 *
 * A faucet sends one UTxO. Both mints need a distinct input, and a wallet with
 * one input cannot satisfy both, so this is the step between "funded" and
 * "created" that nobody expects to need.
 */
export async function splitForSeeds(ctx: VaultContext, minimum = 6n * LOVELACE): Promise<string> {
  const spendable = (await ctx.provider.fetchAddressUTxOs(ctx.address))
    .filter((utxo) => {
      const ada = utxo.output.amount.find((a) => a.unit === ADA);
      return BigInt(ada?.quantity ?? "0") >= minimum;
    })
    .sort((a, b) => Number(BigInt(b.output.amount[0]?.quantity ?? "0") - BigInt(a.output.amount[0]?.quantity ?? "0")));

  if (spendable.length !== 1) {
    throw new Error(`Expected exactly one spendable UTxO to split, found ${spendable.length}.`);
  }

  const total = BigInt(spendable[0].output.amount.find((a) => a.unit === ADA)?.quantity ?? "0");
  const half = total / 2n - LOVELACE;
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const { tx } = await builder.build(
    [
      output({ address: ctx.address, value: { lovelace: half } }),
      output({ address: ctx.address, value: { lovelace: total - half - 2n * LOVELACE } }),
    ],
    { payer: ctx.wallet },
  );
  const txHash = await ctx.provider.submitTx(await sign(ctx, tx));
  await waitUntilIndexed(ctx, txHash);
  return txHash;
}

/** Current treasury balance in lovelace. */
export async function vaultBalance(ctx: VaultContext, config: VaultConfig): Promise<bigint> {
  const utxo = await findVaultUtxo(ctx, vaultAddress(config, ctx.networkId));
  if (!utxo) return 0n;
  const ada = utxo.output.amount.find((a) => a.unit === ADA);
  return BigInt(ada?.quantity ?? "0");
}

/**
 * Open an allowance stream: allocate `dailyTotal * days` out of the treasury and
 * lock it into linear vesting for the agent.
 *
 * Two transactions, because the wallet's payout output carries no datum: the
 * treasury pays the budget out to the owner's address, then the owner locks it.
 */
export async function createAllowanceStream(
  ctx: VaultContext,
  options: {
    config: VaultConfig;
    settingsUtxo?: UTxO;
    dailyTotal: bigint;
    days: number;
    agentVkh: string;
    startTime?: number;
    recoveryGraceMs?: number;
    asset?: { policyId: string; assetName: string };
  },
): Promise<{
  allocateTxHash: string;
  openTxHash: string;
  datum: ReturnType<typeof allowanceDatum>;
  streamAddress: string;
  total: bigint;
}> {
  const { config } = options;
  const spec: AllowanceSpec = {
    asset: options.asset ?? { policyId: "", assetName: "" },
    dailyTotal: options.dailyTotal,
    days: options.days,
    startTime: options.startTime ?? Date.now(),
    recoveryGraceMs: options.recoveryGraceMs,
  };
  const total = spec.dailyTotal * BigInt(spec.days);

  const vaultAddr = vaultAddress(config, ctx.networkId);
  const settingsAddr = settingsFor(config).address;
  const walletUtxo = await waitForVaultUtxo(ctx, vaultAddr);
  const settingsUtxo = options.settingsUtxo ?? (await findSettingsUtxo(ctx, settingsAddr));
  if (!settingsUtxo) throw new Error("No settings UTxO: create the vault first");

  // The budget is paid out in the asset the stream is denominated in, so the
  // treasury has to hold that asset, not just ada.
  const unit =
    spec.asset.policyId === "" && spec.asset.assetName === ""
      ? ADA
      : spec.asset.policyId + spec.asset.assetName;
  const held = BigInt(walletUtxo.output.amount.find((a) => a.unit === unit)?.quantity ?? "0");
  if (unit === ADA ? held <= total : held < total) {
    throw new Error(`The treasury holds ${held} of ${unit}, less than the ${total} budget`);
  }

  const datum = allowanceDatum(spec, {
    beneficiary: { kind: "key", hash: options.agentVkh },
    locker: { kind: "key", hash: config.members[0] },
  });

  const allocateTxHash = await submit(
    ctx,
    allocateParts({
      config,
      walletUtxo,
      settingsUtxo,
      datum: emptyWalletDatum(),
      to: ctx.address,
      // A token payout needs ada alongside it to clear the min-utxo of an
      // output that carries a native asset, so 3 ada rides with the budget.
      amount:
        unit === ADA
          ? [{ unit, quantity: total.toString() }]
          : [{ unit, quantity: total.toString() }, { unit: ADA, quantity: (3n * LOVELACE).toString() }],
    }),
  );

  const openTxHash = await submit(
    ctx,
    openAllowanceParts(
      spec,
      { beneficiary: datum.beneficiary, locker: datum.locker },
      {
        networkId: ctx.networkId,
        // A token stream's lock output carries a datum and a native asset, so
        // the default 1.5 ada min-utxo is under what the ledger asks for.
        minUtxoLovelace: unit === ADA ? undefined : 3n * LOVELACE,
      },
    ),
  );

  return { allocateTxHash, openTxHash, datum, streamAddress: allowanceAddress(ctx.networkId), total };
}

/** True when the bundle holds no ada of its own, so the output floor is ada's alone. */
function datumNeedsTokenFloor(datum: { vesting: Array<{ policyId: string; assetName: string }> }): boolean {
  return !datum.vesting.some((v) => v.policyId === "" && v.assetName === "");
}

/** What the agent can take right now, and what it cannot reach. */
export function allowanceState(
  datum: ReturnType<typeof allowanceDatum>,
  now = Date.now(),
): { vested: bigint; locked: bigint; total: bigint; ended: boolean } {
  const total = datum.vesting[0]?.total ?? 0n;
  const vested = vestedNow(datum, now);
  return { vested, locked: stillLocked(datum, now), total, ended: now >= datum.endTime };
}

/**
 * The agent claims the vested portion. The caller must sign as the beneficiary:
 * pass a context whose wallet is the agent's.
 */
export async function claimDrip(
  ctx: VaultContext,
  options: { vestingUtxo: UTxO; datum: ReturnType<typeof allowanceDatum>; now?: number },
): Promise<{ txHash: string; claimed: bigint; stillLocked: bigint }> {
  const now = options.now ?? Date.now();
  const claimed = vestedNow(options.datum, now);
  if (claimed === 0n) throw new Error("Nothing has vested yet");
  const txHash = await submit(
    ctx,
    claimAllowanceParts(options.vestingUtxo, options.datum, {
      validFrom: now,
      // The remainder stays locked in an output carrying the datum and (for a
      // token stream) a native asset, which needs more than the default ada.
      minUtxoLovelace: datumNeedsTokenFloor(options.datum) ? 3n * LOVELACE : undefined,
    }),
  );
  return { txHash, claimed, stillLocked: stillLocked(options.datum, now) };
}

/**
 * Stop the treasury funding anything new.
 *
 * This closes the wallet: the NFT is burned and the unallocated balance returns
 * to the owner. It is the strongest honest version of freeze in v1, and it is
 * irreversible. Running streams are untouched: their datum is immutable and the
 * owner can only recover the unclaimed remainder after `recovery_time`.
 */
export async function freezeFutureDrips(
  ctx: VaultContext,
  options: { config: VaultConfig },
): Promise<{ txHash: string; returned: bigint }> {
  const walletUtxo = await waitForVaultUtxo(ctx, vaultAddress(options.config, ctx.networkId));
  if (!walletUtxo) throw new Error("The treasury has already been closed");
  const returned = BigInt(walletUtxo.output.amount.find((a) => a.unit === ADA)?.quantity ?? "0");
  const txHash = await submit(ctx, closeVaultParts({ config: options.config, walletUtxo }));
  return { txHash, returned };
}

/**
 * The owner recovers what the agent never claimed. Only valid at or after
 * `recovery_time`: the validator refuses it before then.
 */
export async function reclaimUnclaimed(
  ctx: VaultContext,
  options: { vestingUtxo: UTxO; datum: ReturnType<typeof allowanceDatum>; now?: number },
): Promise<{ txHash: string; recovered: bigint }> {
  const now = options.now ?? Date.now();
  if (now < options.datum.recoveryTime) {
    throw new Error(
      `Not recoverable until ${new Date(options.datum.recoveryTime).toISOString()}`,
    );
  }
  const recovered = stillLocked(options.datum, now);
  const txHash = await submit(ctx, recoverAllowanceParts(options.vestingUtxo, options.datum, { validFrom: now }));
  return { txHash, recovered };
}

/**
 * Mint the mock stablecoin used in the demo.
 *
 * A one-signature native script: the policy id is derived from the owner's key,
 * so it is stable across runs and can be recorded in the README. Test funds
 * only, on a testnet or devnet.
 */
export async function mintMockTUSDM(
  ctx: VaultContext,
  options: { amount: bigint; assetName?: string; to?: string },
): Promise<{ txHash: string; policyId: string; unit: string; amount: bigint }> {
  const assetName = options.assetName ?? TUSDM_ASSET_NAME;
  const to = options.to ?? ctx.address;
  const nativeScript: NativeScript = {
    type: "all",
    scripts: [{ type: "sig", keyHash: resolvePaymentKeyHash(ctx.address) }],
  };
  const policyId = resolveNativeScriptHash(nativeScript);
  const script = ForgeScript.fromNativeScript(nativeScript);
  const unit = policyId + assetName;

  const txHash = await submit(ctx, [
    mint.native({
      script,
      assets: { [assetName]: options.amount },
    }),
    output({
      address: to,
      value: {
        [ADA]: 2_000_000n,
        [unit]: options.amount,
      },
    }),
  ]);

  return { txHash, policyId, unit, amount: options.amount };
}

/** The tUSDM unit for a policy id recorded in configuration. */
export function tusdmUnit(policyId: string, assetName = TUSDM_ASSET_NAME): string {
  return policyId + assetName;
}

export {
  allowanceAddress,
  allowanceDatum,
  allowanceScript,
  vestedNow,
  stillLocked,
  vaultAddress,
  settingsFor,
  emptyWalletDatum,
};
export type { AllowanceSpec, Asset, VaultConfig, UTxO, VestingDatum };
