/** Number and time formatting. Every figure the dashboard prints passes here. */

const ADA = 1_000_000n;

function group(digits: string): string {
  let out = "";
  for (let i = 0; i < digits.length; i += 1) {
    const fromEnd = digits.length - i;
    out += digits[i];
    if (fromEnd > 1 && (fromEnd - 1) % 3 === 0) out += ",";
  }
  return out;
}

/**
 * Lovelace to ADA, at least two decimals and at most six.
 *
 * The post-decimal digits matter: a 3 day stream over 30 ADA vests in fractions
 * of a minor unit, and rounding them away would make the drip look frozen.
 */
export function ada(lovelace: bigint): string {
  const negative = lovelace < 0n;
  const value = negative ? -lovelace : lovelace;
  const whole = value / ADA;
  let frac = (value % ADA).toString().padStart(6, "0");
  frac = frac.replace(/0+$/, "");
  if (frac.length < 2) frac = frac.padEnd(2, "0");
  return `${negative ? "-" : ""}${group(whole.toString())}.${frac}`;
}

/** "100.00 ADA" */
export function adaWithUnit(lovelace: bigint): string {
  return `${ada(lovelace)} ADA`;
}

/** "100,000,000 lovelace" */
export function lovelaceWithUnit(lovelace: bigint): string {
  return `${group(lovelace.toString())} lovelace`;
}

/** Whole units of a token, at least two decimals. */
export function token(quantity: bigint): string {
  return ada(quantity);
}

/** A quantity with the unit the datum names: ADA for the empty policy. */
export function assetQuantity(policyId: string, assetName: string, quantity: bigint): string {
  if (!policyId) return adaWithUnit(quantity);
  return `${token(quantity)} ${assetLabel(policyId, assetName)}`;
}

/** Short label for a native asset: the ticker when it is the demo stablecoin. */
export function assetLabel(policyId: string, assetName: string): string {
  if (!policyId) return "ADA";
  if (assetName === "745553444d") return "tUSDM";
  // Most assets name themselves in ASCII ("STEADY"), and that reads better than
  // eight nibbles of hex. A hash-shaped name is not a ticker, so it stays hex.
  const ticker = asciiName(assetName);
  if (ticker) return ticker;
  const hex = assetName ? `${assetName.slice(0, 8)}` : "";
  return `${policyId.slice(0, 8)}…${hex ? `.${hex}` : ""}`;
}

function asciiName(assetName: string): string | null {
  if (!assetName || assetName.length % 2 !== 0) return null;
  const pairs = assetName.match(/../g) ?? [];
  const text = pairs.map((pair) => String.fromCharCode(Number.parseInt(pair, 16))).join("");
  return /^[\x20-\x7e]{1,16}$/.test(text) ? text : null;
}

/** First and last characters of a hash or address. */
export function short(value: string, head = 10, tail = 6): string {
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

/** 2026-12-15 18:00 UTC. Sorts, and never lies about the timezone. */
export function isoUtc(ms: number): string {
  if (!Number.isFinite(ms)) return "unset";
  const d = new Date(ms);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`
  );
}

/** "2026-12-15" only, for a table cell that has a column header saying when. */
export function dateUtc(ms: number): string {
  if (!Number.isFinite(ms)) return "unset";
  const d = new Date(ms);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** "in 2d 4h", "4h 12m ago", "now". Coarse on purpose. */
export function until(ms: number, now: number): string {
  const delta = ms - now;
  const abs = Math.abs(delta);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  let text: string;
  if (abs < minute) return "now";
  if (abs < hour) text = `${Math.floor(abs / minute)}m`;
  else if (abs < day) text = `${Math.floor(abs / hour)}h ${Math.floor((abs % hour) / minute)}m`;
  else text = `${Math.floor(abs / day)}d ${Math.floor((abs % day) / hour)}h`;
  return delta >= 0 ? `in ${text}` : `${text} ago`;
}

/** Share of a total, floored to one decimal: 0.0 to 100.0. */
export function share(part: bigint, total: bigint): number {
  if (total <= 0n) return 0;
  const basis = (part * 10_000n) / total;
  return Math.min(100, Number(basis) / 100);
}

/** "42.3%" */
export function percent(value: number): string {
  return `${value.toFixed(1)}%`;
}

/** 1000000 -> "1,000,000", for a lovelace input. */
export function grouped(value: bigint): string {
  return group(value.toString());
}

/**
 * "10", "10.5" or "10.123456" ADA to lovelace.
 *
 * Refuses more than six decimals instead of rounding: a half lovelace is not
 * something the chain can hold, and a silently rounded deposit is a lie about
 * the transaction.
 */
export function parseAda(value: string): bigint {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{0,6})?$/.test(trimmed)) {
    throw new Error("Enter an ADA amount, digits only, up to six decimals.");
  }
  const [whole, frac = ""] = trimmed.split(".");
  return BigInt(whole) * ADA + BigInt(frac.padEnd(6, "0") === "" ? "0" : frac.padEnd(6, "0"));
}
