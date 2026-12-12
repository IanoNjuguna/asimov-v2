import {
  resolveScriptHash,
  type Asset,
  type PartEntry,
  type PlutusScript,
  type UTxO,
} from "@meshsdk/core";
import {
  launchParts,
  nftNameFromRef,
  settingsScript,
  settingsScriptAddress,
  smartWalletScript,
  smartWalletScriptAddress,
  walletCloseParts,
  walletConfigToData,
  walletDepositParts,
  walletMintParts,
  walletSpendParts,
  type Credential,
  type SettingsDatum,
  type SettingsParams,
  type WalletConfig,
  type WalletDatum,
  type WalletParams,
} from "@contracts-library/meshjs";

/**
 * The treasury: the upstream `smart_wallet` holding the unallocated balance.
 *
 * A wallet is one UTxO carrying an NFT at a parameterised script address. Spends
 * need the base M-of-N floor, whose members and threshold are read from a
 * separate Settings UTxO rather than baked into the script, so the owner set can
 * change without redeploying anything.
 *
 * The agent is never a member here. It holds only the allowance stream's
 * beneficiary credential, so a stolen agent key cannot sign a wallet spend, a
 * permission update or a close.
 */

/**
 * Asset name of the settings NFT. It must be the library's own name
 * (`SETTINGS_TOKEN_NAME` in the package, "settings" in hex): `launchParts` mints
 * that name unconditionally, so a different name in the params mints an NFT the
 * validator will not accept. The wallet pins the same name.
 */
export const SETTINGS_TOKEN_NAME = "73657474696e6773";

/** Default timelock on a settings change: a day before a proposal can be applied. */
export const DEFAULT_APPLY_DELAY_MS = 86_400_000;

/** What the owner configures when a treasury is created. */
export interface VaultConfig {
  /** Spent to derive the wallet NFT, making it unique. Must be unspent. */
  seedUtxo: UTxO;
  /** Spent to launch the settings UTxO. Must be a different, unspent input. */
  settingsSeedUtxo: UTxO;
  /** The human or DAO that may reconfigure and close the wallet. */
  admin: Credential;
  /** M-of-N floor: member verification key hashes. */
  members: string[];
  /** How many of `members` must sign a spend. */
  threshold: number;
  /** Timelock before a settings proposal can be applied. */
  applyDelayMs?: number;
  /** NFT asset name for the wallet. Defaults to a hash of `seedUtxo`. */
  walletTokenName?: string;
}

/** The M-of-N floor, as the validator reads it from the settings datum. */
export function vaultSettings(config: VaultConfig): WalletConfig {
  if (config.threshold < 1 || config.threshold > new Set(config.members).size) {
    throw new Error("The threshold must be between 1 and the number of distinct members");
  }
  return { members: config.members, threshold: config.threshold };
}

/** Settings parameters: who may propose, who may apply, and how long a proposal waits. */
export function settingsParamsFor(config: VaultConfig): SettingsParams {
  return {
    seedUtxo: config.settingsSeedUtxo.input,
    proposeAuth: config.admin,
    applyAuth: config.admin,
    applyDelay: config.applyDelayMs ?? DEFAULT_APPLY_DELAY_MS,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  };
}

/** The settings instance holding this vault's floor. Its hash is the `settingsPolicy` the wallet pins. */
export function settingsFor(config: VaultConfig): {
  params: SettingsParams;
  script: PlutusScript;
  policy: string;
  address: string;
} {
  const params = settingsParamsFor(config);
  const script = settingsScript(params);
  return {
    params,
    script,
    policy: resolveScriptHash(script.code, script.version),
    address: settingsScriptAddress(script, 0),
  };
}

/** Create the settings UTxO whose datum carries the M-of-N floor. */
export function launchSettingsForParts(
  config: VaultConfig,
  options: { networkId?: 0 | 1; minUtxoLovelace?: bigint } = {},
): PartEntry[] {
  const { script, params } = settingsFor(config);
  const datum: SettingsDatum = {
    current: walletConfigToData(vaultSettings(config)),
    next: null,
    nextApply: null,
  };
  return launchParts({
    script,
    seedUtxo: config.settingsSeedUtxo,
    datum,
    applyAuth: params.applyAuth,
    networkId: options.networkId ?? 0,
    minUtxoLovelace: options.minUtxoLovelace,
  });
}

/** The smart wallet's compile-time parameters. */
export function vaultParams(config: VaultConfig): WalletParams {
  const { policy } = settingsFor(config);
  return {
    seedUtxo: config.seedUtxo.input,
    settingsPolicy: policy,
    settingsTokenName: SETTINGS_TOKEN_NAME,
    walletTokenName: config.walletTokenName ?? nftNameFromRef(config.seedUtxo.input),
    admin: config.admin,
  };
}

/** The compiled, parameterised wallet validator. */
export function vaultScript(config: VaultConfig): PlutusScript {
  return smartWalletScript(vaultParams(config));
}

/** Bech32 address the treasury balance sits at. */
export function vaultAddress(config: VaultConfig, networkId: 0 | 1 = 0): string {
  return smartWalletScriptAddress(vaultScript(config), networkId);
}

/** The datum a fresh wallet starts with: no delegated restrictions yet. */
export function emptyWalletDatum(): WalletDatum {
  return { spenders: [], depositors: [] };
}

/**
 * Create the treasury in one transaction: launch the settings UTxO and mint the
 * wallet NFT. Both are one-shot mints seeded by their own UTxO, so the two seed
 * inputs must be distinct and unspent.
 */
export function createVaultParts(
  config: VaultConfig,
  options: { networkId?: 0 | 1; walletDatum?: WalletDatum } = {},
): PartEntry[] {
  return [...launchSettingsForParts(config, options), ...mintVaultParts(config, options)];
}

/**
 * Mint the wallet NFT. Kept separate from the settings launch on purpose: two
 * one-shot mints in one transaction failed script evaluation on the devnet, and
 * the two steps have no dependence on each other, so the owner sends two
 * transactions.
 */
export function mintVaultParts(
  config: VaultConfig,
  options: { networkId?: 0 | 1; walletDatum?: WalletDatum } = {},
): PartEntry[] {
  return walletMintParts({
    script: vaultScript(config),
    walletTokenName: vaultParams(config).walletTokenName,
    seedUtxo: config.seedUtxo,
    datum: options.walletDatum ?? emptyWalletDatum(),
    admin: config.admin,
    networkId: options.networkId ?? 0,
  });
}

/** Add funds to the treasury. Open by default: no depositor restrictions configured. */
export function fundVaultParts(args: {
  config: VaultConfig;
  walletUtxo: UTxO;
  datum: WalletDatum;
  deposit: Asset[];
}): PartEntry[] {
  return walletDepositParts({
    script: vaultScript(args.config),
    walletUtxo: args.walletUtxo,
    datum: args.datum,
    deposit: args.deposit,
  });
}

/**
 * Move value out of the treasury. This is what funds an allowance stream: the
 * owner spends the budget to an address of their choosing, then locks it into
 * the vesting script in a second transaction, because the wallet's payout output
 * carries no datum.
 */
export function allocateParts(args: {
  config: VaultConfig;
  walletUtxo: UTxO;
  settingsUtxo: UTxO;
  datum: WalletDatum;
  to: string;
  amount: Asset[];
  /** The wallet's continuation value. Defaults to the wallet value minus `amount`. */
  changeAmount?: Asset[];
  validFrom?: number;
  validUntil?: number;
}): PartEntry[] {
  const signers = args.config.members.slice(0, args.config.threshold);
  if (signers.length < args.config.threshold) {
    throw new Error("Not enough members to satisfy the threshold");
  }
  return walletSpendParts({
    script: vaultScript(args.config),
    walletUtxo: args.walletUtxo,
    settingsUtxo: args.settingsUtxo,
    datum: args.datum,
    payoutAddress: args.to,
    payoutAmount: args.amount,
    // Every asset the wallet holds except what is paid out, so the continuation
    // keeps the wallet NFT and any tokens that are not being spent.
    changeAmount: args.changeAmount ?? subtractValue(args.walletUtxo.output.amount, args.amount),
    signers,
    validFrom: args.validFrom,
    validUntil: args.validUntil,
  });
}

/** `wallet` minus `payout`, per asset, dropping assets that reach zero. */
function subtractValue(wallet: Asset[], payout: Asset[]): Asset[] {
  const paid = new Map(payout.map((a) => [a.unit, BigInt(a.quantity)]));
  const out: Asset[] = [];
  for (const asset of wallet) {
    const remaining = BigInt(asset.quantity) - (paid.get(asset.unit) ?? 0n);
    if (remaining > 0n) out.push({ unit: asset.unit, quantity: remaining.toString() });
  }
  return out;
}

/** Burn the wallet NFT and return the remaining balance to the owner. */
export function closeVaultParts(args: {
  config: VaultConfig;
  walletUtxo: UTxO;
}): PartEntry[] {
  return walletCloseParts({
    script: vaultScript(args.config),
    walletTokenName: vaultParams(args.config).walletTokenName,
    walletUtxo: args.walletUtxo,
    admin: args.config.admin,
  });
}
