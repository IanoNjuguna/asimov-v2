"use client";

/**
 * What the browser remembers about a treasury.
 *
 * A smart wallet cannot be re-derived from its address alone: the two one-shot
 * seeds are compile-time parameters of the script. So the seeds are kept here,
 * exactly as the CLI keeps them in `.asimov/state.json`. They are public data,
 * already spent on chain, and they give nobody the ability to sign anything.
 */

import type { UTxO, VaultConfig } from "@asimov-vault/sdk";

const VAULT_KEY = "asimov.vault.v1";
const ACTIVITY_KEY = "asimov.activity.v1";
const WALLET_KEY = "asimov.wallets.v1";

export interface StoredVault {
  network: string;
  networkId: 0 | 1;
  adminVkh: string;
  seed: { txHash: string; outputIndex: number };
  settingsSeed: { txHash: string; outputIndex: number };
  walletTokenName?: string;
  /** Cached for display: the derived address, which the chain confirms. */
  address: string;
  txHash: string;
  createdAt: number;
}

function read<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // A browser with storage disabled still reads the chain; it just forgets.
  }
}

export function loadVault(): StoredVault | null {
  const stored = read<StoredVault>(VAULT_KEY);
  if (!stored || !stored.seed || !stored.settingsSeed || !stored.adminVkh) return null;
  return stored;
}

export function saveVault(vault: StoredVault): void {
  write(VAULT_KEY, vault);
}

export function clearVault(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(VAULT_KEY);
  } catch {
    // ignore
  }
}

/**
 * The seed UTxOs are spent once the treasury exists, so they are only needed to
 * rebuild the script hash: their value and address play no part in it.
 */
function seedUtxo(txHash: string, outputIndex: number): UTxO {
  return {
    input: { txHash, outputIndex },
    output: { address: "", amount: [{ unit: "lovelace", quantity: "0" }] },
  };
}

export function configFrom(stored: StoredVault): VaultConfig {
  return {
    seedUtxo: seedUtxo(stored.seed.txHash, stored.seed.outputIndex),
    settingsSeedUtxo: seedUtxo(stored.settingsSeed.txHash, stored.settingsSeed.outputIndex),
    admin: { kind: "key", hash: stored.adminVkh },
    members: [stored.adminVkh],
    threshold: 1,
    walletTokenName: stored.walletTokenName,
  };
}

export interface ActivityEntry {
  hash: string;
  label: string;
  detail: string;
  at: number;
}

const ACTIVITY_LIMIT = 24;

export function loadActivity(): ActivityEntry[] {
  return read<ActivityEntry[]>(ACTIVITY_KEY) ?? [];
}

export function appendActivity(entry: ActivityEntry): ActivityEntry[] {
  const next = [entry, ...loadActivity()].slice(0, ACTIVITY_LIMIT);
  write(ACTIVITY_KEY, next);
  return next;
}

export interface WalletMemory {
  owner?: string;
  agent?: string;
}

export function loadWallets(): WalletMemory {
  return read<WalletMemory>(WALLET_KEY) ?? {};
}

export function saveWallets(memory: WalletMemory): void {
  write(WALLET_KEY, memory);
}
