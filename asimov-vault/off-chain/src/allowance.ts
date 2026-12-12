import { type PartEntry, type PlutusScript, type UTxO } from "@meshsdk/core";
import {
  cancelParts,
  claimParts,
  lockParts,
  requiredRemainder,
  sortVestingBundle,
  vestedQuantity,
  vestingScript,
  vestingScriptAddress,
  type Credential,
  type VestedAsset,
  type VestingDatum,
} from "@contracts-library/meshjs";

/**
 * The agent allowance: a linear vesting stream from the treasury to the agent's
 * own key.
 *
 * The upstream `linear_vesting` validator is the rate limiter. It releases the
 * budget continuously between `startTime` and `endTime`, and the datum is
 * immutable, so a hijacked or hallucinating agent can only ever claim what has
 * vested by now. The treasury's remaining balance is out of its reach.
 *
 * There is no mid-stream clawback: `recoveryTime` must be strictly after
 * `endTime`, so the owner can only recover the unclaimed remainder after the
 * stream ends. Freezing stops new allocations, it does not pull back a running
 * stream.
 */

/** One day in POSIX milliseconds, the unit the schedule is written in. */
export const DAY_MS = 86_400_000;

/**
 * Grace period between the last vesting instant and the owner's right to
 * recover. Long enough that a slow claim cannot be front-run by recovery, short
 * enough that stranded funds come back within a demo's lifetime.
 */
export const DEFAULT_RECOVERY_GRACE_MS = 7 * DAY_MS;

/** The treasury asset. `""`/`""` is ada; a policy id plus hex asset name is a token. */
export interface TreasuryAsset {
  policyId: string;
  assetName: string;
}

/** An allowance as its owner configures it: a daily budget over a fixed number of days. */
export interface AllowanceSpec {
  /** What is streamed. */
  asset: TreasuryAsset;
  /** Base units unlocked per day. */
  dailyTotal: bigint;
  /** How many days the budget lasts. The total locked is `dailyTotal * days`. */
  days: number;
  /** POSIX ms when claiming starts. */
  startTime: number;
  /** Gap between `endTime` and the owner's recovery right. Defaults to 7 days. */
  recoveryGraceMs?: number;
}

/** Who may claim (the agent) and who may recover (the treasury owner). */
export interface AllowanceRoles {
  beneficiary: Credential;
  locker: Credential;
}

/** The whole budget a spec locks. */
export function allowanceTotal(spec: AllowanceSpec): bigint {
  return spec.dailyTotal * BigInt(spec.days);
}

/** POSIX ms the stream finishes: every base unit of the budget has vested. */
export function allowanceEnd(spec: AllowanceSpec): number {
  return spec.startTime + spec.days * DAY_MS;
}

/** The immutable datum the validator reads. Times are POSIX milliseconds. */
export function allowanceDatum(spec: AllowanceSpec, roles: AllowanceRoles): VestingDatum {
  if (spec.days <= 0) throw new Error("An allowance needs at least one day");
  if (spec.dailyTotal <= 0n) throw new Error("A daily total must be positive");
  const endTime = allowanceEnd(spec);
  const recoveryTime = endTime + (spec.recoveryGraceMs ?? DEFAULT_RECOVERY_GRACE_MS);
  // The bundle must be strictly ascending by (policyId, assetName). One asset
  // sorts trivially, but the validator rejects a malformed bundle outright.
  const vesting = sortVestingBundle([
    { policyId: spec.asset.policyId, assetName: spec.asset.assetName, total: allowanceTotal(spec) },
  ]);
  // `recoveryTime > endTime` is enforced on-chain; failing here names the cause.
  if (recoveryTime <= endTime) throw new Error("The recovery grace must put recoveryTime after endTime");
  return {
    beneficiary: roles.beneficiary,
    locker: roles.locker,
    vesting,
    startTime: spec.startTime,
    endTime,
    recoveryTime,
  };
}

/** Base units unlocked by `now`, floored. Mirrors the validator's own math. */
export function vestedNow(datum: VestingDatum, now: number): bigint {
  const asset = datum.vesting[0];
  if (!asset) return 0n;
  if (now <= datum.startTime) return 0n;
  return vestedQuantity(asset.total, datum.startTime, datum.endTime, now);
}

/** Base units still locked by `now`: what a hijacked agent cannot reach. */
export function stillLocked(datum: VestingDatum, now: number): bigint {
  return requiredRemainder(datum, now)[0]?.total ?? 0n;
}

/** The compiled `linear_vesting` validator. Unparameterized: the terms live in the datum. */
export function allowanceScript(): PlutusScript {
  return vestingScript();
}

/** Bech32 address the stream is locked at. `networkId` 0 is any testnet, 1 is mainnet. */
export function allowanceAddress(networkId: 0 | 1 = 0): string {
  return vestingScriptAddress(networkId);
}

/** Open a stream: send the whole budget to the script with the datum attached. */
export function openAllowanceParts(
  spec: AllowanceSpec,
  roles: AllowanceRoles,
  options: { networkId?: 0 | 1; minUtxoLovelace?: bigint } = {},
): PartEntry[] {
  const datum = allowanceDatum(spec, roles);
  // No explicit `lockAssets`: the library locks exactly the datum's bundle,
  // with the ada entry raised to the min-UTxO floor. Nothing unprotected goes
  // in, so the agent cannot sweep anything the schedule does not cover.
  return lockParts({
    datum,
    networkId: options.networkId ?? 0,
    minUtxoLovelace: options.minUtxoLovelace,
  });
}

/**
 * Claim the vested portion. `validFrom` is the on-chain "now": pass the current
 * time and the builder rounds it up to a slot start, which only ever vests more.
 * The claimed budget lands in the payer's change, so the caller pays as the
 * beneficiary.
 */
export function claimAllowanceParts(
  vestingUtxo: UTxO,
  datum: VestingDatum,
  options: { validFrom: number; minUtxoLovelace?: bigint } = { validFrom: Date.now() },
): PartEntry[] {
  return claimParts({
    vestingUtxo,
    datum,
    validFrom: options.validFrom,
    minUtxoLovelace: options.minUtxoLovelace,
  });
}

/**
 * Recover what the agent never claimed, after `recoveryTime`. This is the only
 * path that takes funds back out of a stream, and the validator refuses it
 * before the recovery instant.
 */
export function recoverAllowanceParts(
  vestingUtxo: UTxO,
  datum: VestingDatum,
  options: { validFrom: number } = { validFrom: Date.now() },
): PartEntry[] {
  return cancelParts({ vestingUtxo, datum, validFrom: options.validFrom });
}

/** The bundle still to be claimed, for a balance readout. */
export function outstanding(datum: VestingDatum, now: number): VestedAsset[] {
  return requiredRemainder(datum, now);
}
