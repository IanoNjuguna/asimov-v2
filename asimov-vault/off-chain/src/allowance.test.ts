import { describe, expect, it } from "vitest";

import {
  DAY_MS,
  DEFAULT_RECOVERY_GRACE_MS,
  allowanceAddress,
  allowanceDatum,
  allowanceEnd,
  allowanceTotal,
  claimAllowanceParts,
  openAllowanceParts,
  outstanding,
  recoverAllowanceParts,
  stillLocked,
  vestedNow,
  type AllowanceSpec,
} from "./allowance.js";

const T0 = 1_767_225_600_000; // 2026-01-01T00:00:00Z, a fixed instant for the math
const ADA = { policyId: "", assetName: "" };

const agent = { kind: "key" as const, hash: "a".repeat(56) };
const owner = { kind: "key" as const, hash: "b".repeat(56) };

const SPEC: AllowanceSpec = {
  asset: ADA,
  dailyTotal: 50_000_000n, // 50 ada a day
  days: 30,
  startTime: T0,
};

describe("allowance schedule", () => {
  it("locks the whole budget: daily total times days", () => {
    expect(allowanceTotal(SPEC)).toBe(1_500_000_000n);
    expect(allowanceEnd(SPEC)).toBe(T0 + 30 * DAY_MS);
  });

  it("puts recovery strictly after the end of the stream", () => {
    const datum = allowanceDatum(SPEC, { beneficiary: agent, locker: owner });
    expect(datum.recoveryTime).toBe(datum.endTime + DEFAULT_RECOVERY_GRACE_MS);
    expect(datum.recoveryTime).toBeGreaterThan(datum.endTime);
  });

  it("releases nothing before the start and everything at the end", () => {
    const datum = allowanceDatum(SPEC, { beneficiary: agent, locker: owner });
    expect(vestedNow(datum, T0)).toBe(0n);
    expect(vestedNow(datum, datum.endTime)).toBe(allowanceTotal(SPEC));
    expect(vestedNow(datum, datum.endTime + DAY_MS)).toBe(allowanceTotal(SPEC));
  });

  it("releases half the budget at the midpoint", () => {
    const datum = allowanceDatum(SPEC, { beneficiary: agent, locker: owner });
    expect(vestedNow(datum, datum.startTime + 15 * DAY_MS)).toBe(750_000_000n);
  });

  it("keeps the rest locked: a hijacked agent cannot reach unvested funds", () => {
    const datum = allowanceDatum(SPEC, { beneficiary: agent, locker: owner });
    const oneDayIn = datum.startTime + DAY_MS;
    expect(vestedNow(datum, oneDayIn)).toBe(50_000_000n);
    expect(stillLocked(datum, oneDayIn)).toBe(1_450_000_000n);
    expect(outstanding(datum, oneDayIn)[0]?.total).toBe(1_450_000_000n);
  });

  it("rejects a schedule the validator would find unspendable", () => {
    expect(() =>
      allowanceDatum({ ...SPEC, days: 0 }, { beneficiary: agent, locker: owner }),
    ).toThrow(/at least one day/);
    expect(() =>
      allowanceDatum({ ...SPEC, dailyTotal: 0n }, { beneficiary: agent, locker: owner }),
    ).toThrow(/positive/);
  });
});

describe("allowance transactions", () => {
  it("derives a stable script address per network", () => {
    expect(allowanceAddress(0)).toMatch(/^addr_test1/);
    expect(allowanceAddress(0)).toBe(allowanceAddress(0));
  });

  it("builds the lock parts for the exact budget", () => {
    const parts = openAllowanceParts(SPEC, { beneficiary: agent, locker: owner });
    expect(parts.length).toBeGreaterThan(0);
  });

  it("builds claim and recovery parts from the same datum", () => {
    const datum = allowanceDatum(SPEC, { beneficiary: agent, locker: owner });
    const utxo = {
      input: { txHash: "0".repeat(64), outputIndex: 0 },
      output: { address: allowanceAddress(0), amount: [{ unit: "lovelace", quantity: "2000000" }] },
    };
    expect(claimAllowanceParts(utxo, datum, { validFrom: datum.startTime + DAY_MS }).length).toBeGreaterThan(0);
    expect(recoverAllowanceParts(utxo, datum, { validFrom: datum.recoveryTime }).length).toBeGreaterThan(0);
  });
});
