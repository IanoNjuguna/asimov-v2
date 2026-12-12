/**
 * Build-time configuration.
 *
 * Every value is a `NEXT_PUBLIC_*` variable, so it is inlined into the browser
 * bundle at build time: the dashboard has no server, no keys on any backend and
 * nothing to leak. `apps/web/.env.example` lists the four names.
 *
 * Precedence matches the rest of the repo: a local devnet wins (an indexer URL
 * is set), then a Blockfrost project id, then Demeter's Blockfrost-compatible
 * endpoint. Nothing set means the app renders its setup screen instead of
 * guessing a network.
 */

export type NetworkName = "preview" | "preprod" | "mainnet";

export type ProviderSetting =
  | { kind: "indexer"; url: string; label: string }
  | { kind: "blockfrost"; projectId: string; label: string }
  | { kind: "demeter"; projectId: string; url?: string; label: string }
  | { kind: "none" };

const NETWORKS: NetworkName[] = ["preview", "preprod", "mainnet"];

function readNetwork(): NetworkName {
  const raw = (process.env.NEXT_PUBLIC_NETWORK ?? "").trim().toLowerCase();
  return (NETWORKS as string[]).includes(raw) ? (raw as NetworkName) : "preprod";
}

export const network: NetworkName = readNetwork();

/** Cardano network id: 1 is mainnet, 0 is every testnet. */
export const networkId: 0 | 1 = network === "mainnet" ? 1 : 0;

const INDEXER_URL = (process.env.NEXT_PUBLIC_INDEXER_URL ?? "").trim();
const BLOCKFROST_PROJECT_ID = (process.env.NEXT_PUBLIC_BLOCKFROST_PROJECT_ID ?? "").trim();
const DEMETER_KEY = (process.env.NEXT_PUBLIC_DEMETER_KEY ?? "").trim();
/** A Demeter endpoint pasted whole, for the shapes the template below cannot build. */
const DEMETER_URL = (process.env.NEXT_PUBLIC_DEMETER_URL ?? "").trim();

/** How this build reaches the chain, or `none` when nothing is configured. */
export function providerSetting(): ProviderSetting {
  if (INDEXER_URL) {
    return { kind: "indexer", url: INDEXER_URL, label: "local indexer" };
  }
  if (DEMETER_URL) {
    return {
      kind: "demeter",
      projectId: DEMETER_KEY || BLOCKFROST_PROJECT_ID,
      url: DEMETER_URL,
      label: "Demeter",
    };
  }
  if (BLOCKFROST_PROJECT_ID) {
    return { kind: "blockfrost", projectId: BLOCKFROST_PROJECT_ID, label: "Blockfrost" };
  }
  if (DEMETER_KEY) {
    return { kind: "demeter", projectId: DEMETER_KEY, label: "Demeter" };
  }
  return { kind: "none" };
}

/** Demeter serves a Blockfrost-compatible API, with the key in the hostname. */
export function demeterUrl(projectId: string, on: NetworkName): string {
  return `https://${projectId}.cardano-${on}.blockfrost-m1.demeter.run/api/v0`;
}

/** The lines the setup screen asks for, in the order they are checked. */
export const ENV_LINES: { name: string; value: string; note: string }[] = [
  {
    name: "NEXT_PUBLIC_NETWORK",
    value: "preprod",
    note: "preview, preprod or mainnet. Defaults to preprod.",
  },
  {
    name: "NEXT_PUBLIC_INDEXER_URL",
    value: "http://localhost:8080/api/v1/",
    note: "A local Yaci devnet. Set by `just -f devnet/Justfile dev` in the root .env.",
  },
  {
    name: "NEXT_PUBLIC_BLOCKFROST_PROJECT_ID",
    value: "preprod...",
    note: "A Blockfrost project id. Reads only, it never signs.",
  },
  {
    name: "NEXT_PUBLIC_DEMETER_KEY",
    value: "(key)",
    note: "Demeter's Blockfrost-compatible endpoint, one key per network.",
  },
];
