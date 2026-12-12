import { describe, expect, it } from "vitest";

import {
  DEFAULT_APPLY_DELAY_MS,
  SETTINGS_TOKEN_NAME,
  allocateParts,
  closeVaultParts,
  createVaultParts,
  emptyWalletDatum,
  fundVaultParts,
  settingsFor,
  vaultAddress,
  vaultParams,
  vaultScript,
  vaultSettings,
  type VaultConfig,
} from "./vault.js";

const SEED = {
  input: { txHash: "1".repeat(64), outputIndex: 0 },
  output: {
    address: "addr_test1qqjtwnz785pc7x7vm95wy5dj8h2arh0z066eqrvg2vrv3elecmu65hq9zfet7f4v59fmr3rml2762j577aqm5w0zjjjsvemc2f",
    amount: [{ unit: "lovelace", quantity: "5000000" }],
  },
};
const SETTINGS_SEED = {
  input: { txHash: "2".repeat(64), outputIndex: 1 },
  output: SEED.output,
};

const owner = { kind: "key" as const, hash: "b".repeat(56) };

const CONFIG: VaultConfig = {
  seedUtxo: SEED,
  settingsSeedUtxo: SETTINGS_SEED,
  admin: owner,
  members: ["b".repeat(56)],
  threshold: 1,
};

describe("vault trust topology", () => {
  it("takes the M-of-N floor from the owner config", () => {
    expect(vaultSettings(CONFIG)).toEqual({ members: ["b".repeat(56)], threshold: 1 });
  });

  it("rejects a threshold the validator would reject", () => {
    expect(() => vaultSettings({ ...CONFIG, threshold: 0 })).toThrow(/between 1/);
    expect(() =>
      vaultSettings({ ...CONFIG, members: ["b".repeat(56)], threshold: 2 }),
    ).toThrow(/between 1/);
  });

  it("reads the floor from the settings instance, not from the wallet script", () => {
    // The wallet pins the settings policy, so the members can change without
    // redeploying the wallet: different members, same script hash.
    const oneMember = settingsFor(CONFIG);
    const twoMembers = settingsFor({ ...CONFIG, members: ["b".repeat(56), "c".repeat(56)], threshold: 2 });
    expect(oneMember.policy).toMatch(/^[0-9a-f]{56}$/);
    expect(twoMembers.policy).toBe(oneMember.policy);
  });
});

describe("vault parameters", () => {
  it("pins the settings policy and token name the wallet reads", () => {
    const params = vaultParams(CONFIG);
    expect(params.settingsPolicy).toBe(settingsFor(CONFIG).policy);
    expect(params.settingsTokenName).toBe(SETTINGS_TOKEN_NAME);
    expect(params.seedUtxo).toEqual(SEED.input);
  });

  it("names the wallet NFT from its seed UTxO unless one is given", () => {
    expect(vaultParams(CONFIG).walletTokenName).toMatch(/^[0-9a-f]{64}$/);
    expect(vaultParams({ ...CONFIG, walletTokenName: "abcd" }).walletTokenName).toBe("abcd");
  });

  it("derives a stable testnet address", () => {
    expect(vaultAddress(CONFIG, 0)).toMatch(/^addr_test1/);
    expect(vaultAddress(CONFIG, 0)).toBe(vaultAddress(CONFIG, 0));
    expect(vaultScript(CONFIG).version).toBe("V3");
  });
});

describe("vault transactions", () => {
  it("creates the settings UTxO and the wallet in one set of parts", () => {
    expect(createVaultParts(CONFIG).length).toBeGreaterThan(0);
  });

  it("starts with no delegated restrictions", () => {
    expect(emptyWalletDatum()).toEqual({ spenders: [], depositors: [] });
  });

  it("funds and closes the wallet", () => {
    // A wallet UTxO lives at the vault's own script address, not at a key.
    const walletUtxo = {
      input: { txHash: "3".repeat(64), outputIndex: 0 },
      output: { address: vaultAddress(CONFIG, 0), amount: [{ unit: "lovelace", quantity: "20000000" }] },
    };
    const datum = emptyWalletDatum();
    expect(
      fundVaultParts({
        config: CONFIG,
        walletUtxo,
        datum,
        deposit: [{ unit: "lovelace", quantity: "10000000" }],
      }).length,
    ).toBeGreaterThan(0);
    expect(closeVaultParts({ config: CONFIG, walletUtxo }).length).toBeGreaterThan(0);
  });

  it("refuses an allocation the floor cannot authorize", () => {
    expect(() =>
      allocateParts({
        config: { ...CONFIG, members: [], threshold: 1 },
        walletUtxo: SEED,
        settingsUtxo: SETTINGS_SEED,
        datum: emptyWalletDatum(),
        to: SEED.output.address,
        amount: [{ unit: "lovelace", quantity: "1000000" }],
        changeAmount: [{ unit: "lovelace", quantity: "4000000" }],
      }),
    ).toThrow(/Not enough members/);
  });

  it("uses the default timelock for settings changes", () => {
    expect(DEFAULT_APPLY_DELAY_MS).toBe(86_400_000);
  });
});
