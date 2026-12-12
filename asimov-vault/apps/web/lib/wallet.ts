"use client";

/**
 * CIP-30 wallets.
 *
 * The dashboard never holds a key: it asks the browser wallet for its change
 * address and for a signature, and the wallet decides. `BrowserWallet` is only a
 * thin adapter over `window.cardano`, so a wallet that satisfies this interface
 * also satisfies the SDK's `SigningWallet`.
 */

import { BrowserWallet, resolvePaymentKeyHash } from "@meshsdk/core";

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
  /** Payment key hash of the change address: the identity the chain sees. */
  vkh: string;
  wallet: BrowserWallet;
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

export async function connectWallet(id: string): Promise<Connection> {
  const wallet = await BrowserWallet.enable(id);
  const address = await wallet.getChangeAddress();
  return {
    id,
    name: injected()[id]?.name ?? id,
    address,
    vkh: resolvePaymentKeyHash(address),
    wallet,
  };
}
