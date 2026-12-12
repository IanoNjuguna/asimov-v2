"use client";

/**
 * CIP-30 wallets.
 *
 * The dashboard never holds a key: it asks the browser wallet for its change
 * address and for a signature, and the wallet decides. `BrowserWallet` is only a
 * thin adapter over `window.cardano`, so a wallet that satisfies this interface
 * also satisfies the SDK's `SigningWallet`.
 */

import { BrowserWallet, MeshWallet, resolvePaymentKeyHash } from "@meshsdk/core";

/** Where a demo agent's mnemonic is kept. Preprod only, and forgettable. */
const AGENT_KEY = "asimov-vault:agent-key";

interface InjectedWallet {
  name?: string;
  icon?: string;
  apiVersion?: string;
  enable?: (extensions?: unknown) => Promise<unknown>;
}

export interface WalletOption {
  id: string;
  name: string;
  icon: string;
}

export interface Connection {
  id: string;
  name: string;
  address: string;
  /** What the extension reports: 0 for every testnet, 1 for mainnet. */
  networkId: number;
  /** Payment key hash of the change address: the identity the chain sees. */
  vkh: string;
  wallet: BrowserWallet | MeshWallet;
  /** True when this browser holds the key, rather than an extension holding it. */
  local?: boolean;
}

function injected(): Record<string, InjectedWallet> {
  if (typeof window === "undefined") return {};
  const cardano = (window as unknown as { cardano?: Record<string, InjectedWallet> }).cardano;
  return cardano ?? {};
}

/** Wallets the browser exposes right now. Empty when none is installed. */
export function installedWallets(): WalletOption[] {
  return Object.entries(injected())
    .filter(([, entry]) => entry && typeof entry.enable === "function")
    .map(([id, entry]) => ({
      id,
      name: entry.name ?? id,
      icon: entry.icon ?? "",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The agent is a key, not a wallet. A bot runs with one in its environment, so
 * the demo gives the browser one too: generate, keep it in localStorage, sign
 * claims with it. That way the owner's wallet and the agent's key are two
 * things by construction, and one browser can run both halves of the demo.
 */
export async function createDemoAgent(networkId: 0 | 1): Promise<Connection> {
  const words = MeshWallet.brew() as string[];
  window.localStorage.setItem(AGENT_KEY, JSON.stringify({ words, networkId }));
  return demoAgentFrom(words, networkId);
}

/** The agent key from a previous visit, if it was minted for this network. */
export async function storedDemoAgent(networkId: 0 | 1): Promise<Connection | null> {
  const raw = window.localStorage.getItem(AGENT_KEY);
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw) as { words?: string[]; networkId?: number };
    if (!saved.words || saved.networkId !== networkId) return null;
    return await demoAgentFrom(saved.words, networkId);
  } catch {
    return null;
  }
}

export function forgetDemoAgent(): void {
  window.localStorage.removeItem(AGENT_KEY);
}

async function demoAgentFrom(words: string[], networkId: 0 | 1): Promise<Connection> {
  const wallet = new MeshWallet({ networkId, key: { type: "mnemonic", words } });
  await wallet.init();
  const [address] = await wallet.getUnusedAddresses();
  const resolved = address ?? (await wallet.getChangeAddress());
  return {
    id: "generated",
    name: "browser-held key",
    address: resolved,
    networkId,
    vkh: resolvePaymentKeyHash(resolved),
    wallet,
    local: true,
  };
}

export async function connectWallet(id: string): Promise<Connection> {
  const wallet = await BrowserWallet.enable(id);
  const address = await wallet.getChangeAddress();
  const networkId = await wallet.getNetworkId();
  return {
    id,
    name: injected()[id]?.name ?? id,
    address,
    networkId,
    vkh: resolvePaymentKeyHash(address),
    wallet,
  };
}
