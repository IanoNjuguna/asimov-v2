import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { applyCborEncoding, serializePlutusScript } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { allowanceAddress } from "./allowance.js";

// The pinned blueprint in ../contracts/plutus.json and the builders in
// @contracts-library/meshjs are two halves of one release: the blueprint is
// what the chain enforces, the package is what we call. If they drift, an
// address derived from the SDK is not the address the blueprint describes, and
// funds locked against one are invisible to the other. These tests fail loudly
// on that, so the pin cannot rot silently.

const here = dirname(fileURLToPath(import.meta.url));
const blueprintPath = resolve(here, "../../contracts/plutus.json");

type Validator = {
  title: string;
  compiledCode: string;
  hash: string;
};

const blueprint = JSON.parse(readFileSync(blueprintPath, "utf-8")) as {
  preamble: { compiler?: { name?: string; version?: string } };
  validators: Validator[];
};

const byTitle = (title: string): Validator => {
  const found = blueprint.validators.find((v) => v.title === title);
  if (!found) throw new Error(`The pinned blueprint has no ${title} validator`);
  return found;
};

describe("pinned blueprint", () => {
  it("is the library release the SDK was installed from", () => {
    expect(blueprint.preamble.compiler?.version).toBe("v1.1.24+bacbeb3");
  });

  it("carries the treasury and the allowance validators", () => {
    expect(byTitle("smart_wallet/smart_wallet.smart_wallet.spend").compiledCode.length).toBeGreaterThan(0);
    expect(byTitle("linear_vesting.linear_vesting.spend").compiledCode.length).toBeGreaterThan(0);
  });

  it("derives the same allowance address as the SDK builders", () => {
    const pinned = byTitle("linear_vesting.linear_vesting.spend");
    const address = serializePlutusScript(
      { code: applyCborEncoding(pinned.compiledCode), version: "V3" },
      undefined,
      0,
    ).address;
    expect(address).toBe(allowanceAddress(0));
  });

  it("records the script hash the ledger will see", () => {
    // Blake2b-224 of the single-CBOR-encoded script, as the blueprint states it.
    expect(byTitle("linear_vesting.linear_vesting.spend").hash).toMatch(/^[0-9a-f]{56}$/);
    expect(byTitle("smart_wallet/smart_wallet.smart_wallet.spend").hash).toMatch(/^[0-9a-f]{56}$/);
  });
});
