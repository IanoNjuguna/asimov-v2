/**
 * Chain access for the browser: one read provider, and the decoder that turns a
 * vesting UTxO's inline datum back into the schedule the SDK works with.
 *
 * The provider is created per call on purpose. Providers cache address balances
 * and a cached UTxO set makes a second transaction select inputs the first one
 * already spent, so every read and every build starts from a new client. That is
 * also why the dashboard never sets `fresh` on its context: there is nothing to
 * refresh.
 */

import { BlockfrostProvider, YaciProvider, deserializeDatum } from "@meshsdk/core";
import { allowanceAddress, type ChainProvider, type UTxO, type VestingDatum } from "@asimov-vault/sdk";

import { demeterUrl, network, providerSetting } from "./config";

export type { ChainProvider };

export function createProvider(): ChainProvider {
  const setting = providerSetting();
  if (setting.kind === "indexer") return new YaciProvider(setting.url);
  if (setting.kind === "blockfrost") {
    return new BlockfrostProvider(setting.projectId, 0, { enableCaching: false });
  }
  if (setting.kind === "demeter") {
    return blockfrostOverUrl(
      setting.url ?? demeterUrl(setting.projectId, network),
      setting.projectId,
    );
  }
  throw new Error("No chain provider is configured for this build");
}

/**
 * Mesh's custom-endpoint constructor builds a bare axios client: the URL needs
 * no key, it assumes. Demeter wants `project_id` as a header as well as in the
 * hostname, and answers 401 without it, which Mesh then reports as a bare
 * network error.
 */
function blockfrostOverUrl(url: string, key: string): ChainProvider {
  const provider = new BlockfrostProvider(url, { enableCaching: false });
  const client = (provider as unknown as {
    _axiosInstance?: { defaults: { headers: Record<string, unknown> } };
  })._axiosInstance;
  if (client && key) client.defaults.headers.project_id = key;
  return provider;
}

/**
 * Ask the provider for one block before a write. "fetching the protocol
 * parameters failed: ERR_NETWORK" is what a dead endpoint, a wrong key and a
 * blocked origin all look like from inside Mesh; one block gives the real one.
 */
export async function assertProviderReady(): Promise<void> {
  const setting = providerSetting();
  const where =
    setting.kind === "indexer"
      ? setting.url
      : setting.kind === "none"
        ? "nothing"
        : setting.kind === "demeter"
          ? (setting.url ?? demeterUrl(setting.projectId, network))
          : "Blockfrost";
  try {
    await createProvider().fetchLatestBlock?.();
  } catch (error) {
    throw new Error(
      `Preprod is not answering. The dashboard reads ${where.replace(/https:\/\/([^.]+)/, "https://<key>")} ` +
        `and the provider refused it. Check the key in apps/web/.env.local, then rebuild: ` +
        `NEXT_PUBLIC_* values are baked in at build time. (${String(error).slice(0, 120)})`,
    );
  }
}

/** The address every allowance stream is locked at. Unparameterised: one script. */
export function streamAddress(): string {
  return allowanceAddress(networkId());
}

export function networkId(): 0 | 1 {
  return network === "mainnet" ? 1 : 0;
}

/** ADA held by a UTxO, in lovelace. */
export function lovelaceOf(utxo: UTxO): bigint {
  const ada = utxo.output.amount.find((a) => a.unit === "lovelace");
  return BigInt(ada?.quantity ?? "0");
}

/** What a Plutus datum looks like once Mesh has parsed it. */
interface PlutusNode {
  constructor?: string;
  fields?: PlutusNode[];
  bytes?: string;
  int?: string;
  list?: PlutusNode[];
}

// Mesh returns constructors and integers as bigints, not strings, so every
// comparison here normalizes first. Comparing `constructor === "0"` looks right
// and silently fails: the datum decodes, the cast swallows it, and every stream
// reads as unreadable.
const ctorOf = (node: PlutusNode | undefined): string =>
  node?.constructor === undefined || node?.constructor === null ? "" : String(node.constructor);

const bytesOf = (node: PlutusNode | undefined): string | null =>
  typeof node?.bytes === "string" ? node.bytes : null;

const intOf = (node: PlutusNode | undefined): string | null => {
  const raw = node?.int as unknown;
  if (typeof raw === "string") return raw;
  if (typeof raw === "bigint") return raw.toString();
  if (typeof raw === "number") return String(raw);
  return null;
};

function credentialOf(node: PlutusNode | undefined): VestingDatum["beneficiary"] | null {
  if (!node || !Array.isArray(node.fields)) return null;
  const hash = node.fields[0]?.bytes;
  if (typeof hash !== "string") return null;
  const ctor = ctorOf(node);
  if (ctor === "0") return { kind: "key", hash };
  if (ctor === "1") return { kind: "script", hash };
  return null;
}

/**
 * Decode `VestingDatum` from the inline datum of a stream UTxO.
 *
 * Layout, per the pinned blueprint:
 *   Constr 0 [ beneficiary, locker, [VestedAsset], startTime, endTime, recoveryTime ]
 *   Credential = Constr 0 [vkh] | Constr 1 [scripthash]
 *   VestedAsset = Constr 0 [policyId, assetName, total]
 *
 * Returns null rather than throwing: a foreign datum at the script address is
 * something to show, not something to crash on.
 */
export function decodeVestingDatum(plutusData: string | undefined): VestingDatum | null {
  if (!plutusData) return null;
  try {
    const root = deserializeDatum(plutusData) as unknown as PlutusNode;
    const fields = root.fields;
    if (!Array.isArray(fields) || fields.length !== 6) return null;

    const beneficiary = credentialOf(fields[0]);
    const locker = credentialOf(fields[1]);
    const bundle = fields[2]?.list;
    if (!beneficiary || !locker || !Array.isArray(bundle)) return null;

    const vesting = bundle.flatMap((entry) => {
      const parts = entry.fields;
      if (!Array.isArray(parts) || parts.length !== 3) return [];
      const policyId = bytesOf(parts[0]);
      const assetName = bytesOf(parts[1]);
      const total = intOf(parts[2]);
      if (policyId === null || assetName === null || total === null) return [];
      return [{ policyId, assetName, total: BigInt(total) }];
    });
    if (vesting.length === 0) return null;

    const startTime = intOf(fields[3]);
    const endTime = intOf(fields[4]);
    const recoveryTime = intOf(fields[5]);
    if (startTime === null || endTime === null || recoveryTime === null) return null;

    return {
      beneficiary,
      locker,
      vesting,
      startTime: Number(startTime),
      endTime: Number(endTime),
      recoveryTime: Number(recoveryTime),
    };
  } catch {
    return null;
  }
}

export interface LiveStream {
  utxo: UTxO;
  datum: VestingDatum;
}

/** How many streams to show when nothing identifies "yours". */
const LISTED_WITHOUT_KEYS = 8;

export interface StreamSnapshot {
  streams: LiveStream[];
  /** UTxOs at the script address whose datum did not decode. */
  unreadable: number;
  /** Streams at the same script that are not yours: the script is shared. */
  foreign: number;
  address: string;
}

/**
 * Streams locked at the vesting script, with their decoded datum.
 *
 * The vesting validator is unparameterised, so every deployment of this version
 * shares one script address. On a public testnet that address holds other
 * people's streams: `mine` filters to the keys you know about, and the rest are
 * counted rather than listed, because a console is not an explorer.
 */
export async function readStreams(
  provider: ChainProvider,
  options: { mine?: string[] } = {},
): Promise<StreamSnapshot> {
  const address = allowanceAddress(networkId());
  const utxos = await provider.fetchAddressUTxOs(address);
  const known = new Set((options.mine ?? []).filter(Boolean).map((hash) => hash.toLowerCase()));

  const streams: LiveStream[] = [];
  const all: LiveStream[] = [];
  let unreadable = 0;
  let foreign = 0;
  for (const utxo of utxos) {
    const datum = decodeVestingDatum(utxo.output.plutusData);
    if (!datum) {
      unreadable += 1;
      continue;
    }
    const yours =
      known.has(datum.beneficiary.hash.toLowerCase()) ||
      known.has(datum.locker.hash.toLowerCase());
    if (known.size > 0 && yours) streams.push({ utxo, datum });
    else if (known.size === 0) all.push({ utxo, datum });
    else foreign += 1;
  }

  // With no key to filter on (no treasury, no wallet), show a few rather than a
  // public testnet's entire script, and say how many were left out.
  if (known.size === 0) {
    streams.push(...all.slice(0, LISTED_WITHOUT_KEYS));
    foreign += Math.max(0, all.length - LISTED_WITHOUT_KEYS);
  }

  // Newest first: a stream's start time is the closest thing it has to an id.
  streams.sort((a, b) => b.datum.startTime - a.datum.startTime);
  return { streams, unreadable, foreign, address };
}

export interface TreasurySnapshot {
  address: string;
  balance: bigint;
  utxoCount: number;
  /** A UTxO with an inline datum: the treasury itself, not stray change. */
  open: boolean;
}

export async function readTreasury(provider: ChainProvider, address: string): Promise<TreasurySnapshot> {
  const utxos = await provider.fetchAddressUTxOs(address);
  const walletUtxo = utxos.find((u) => Boolean(u.output.plutusData));
  return {
    address,
    balance: walletUtxo ? lovelaceOf(walletUtxo) : 0n,
    utxoCount: utxos.length,
    open: Boolean(walletUtxo),
  };
}
