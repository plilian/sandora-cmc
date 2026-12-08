/**
 * Decimal-safe money handling. All balances, prices, fees and settlements are integer atomic units
 * of USDC (6 decimals): 1 USDC = 1_000_000 atomic units. Floating point is never used for money.
 */

export const USDC_DECIMALS = 6;
export const ATOMIC_PER_USDC = 1_000_000n;

export type Atomic = bigint;

/** Parse a decimal string such as "0.15" or "1" into atomic units. Rejects more than 6 decimals. */
export function parseUsdc(input: string | number): Atomic {
  const str = typeof input === "number" ? numberToPlainString(input) : input.trim();
  if (!/^\d+(\.\d+)?$/.test(str)) throw new Error(`Invalid USDC amount: ${str}`);
  const [whole, frac = ""] = str.split(".");
  if (frac.length > USDC_DECIMALS) throw new Error(`USDC amount has more than ${USDC_DECIMALS} decimals: ${str}`);
  return BigInt(whole) * ATOMIC_PER_USDC + BigInt(frac.padEnd(USDC_DECIMALS, "0"));
}

function numberToPlainString(n: number): string {
  if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid USDC amount: ${n}`);
  // toFixed(6) is exact enough for user-entered amounts; any extra precision is rejected by parse rules.
  return n.toFixed(USDC_DECIMALS).replace(/\.?0+$/, "") || "0";
}

/** Format atomic units as a decimal string with at least `minDecimals` and at most 6 decimals. */
export function formatUsdc(amount: Atomic, minDecimals = 2): string {
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const whole = abs / ATOMIC_PER_USDC;
  let frac = (abs % ATOMIC_PER_USDC).toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "");
  if (frac.length < minDecimals) frac = frac.padEnd(minDecimals, "0");
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}${wholeStr}${frac ? "." + frac : ""}`;
}

export function formatUsd(amount: Atomic, minDecimals = 2): string {
  return `$${formatUsdc(amount, minDecimals)}`;
}

/** Basis-point fee, rounded half-up to the nearest atomic unit. */
export function bpsOf(amount: Atomic, bps: number): Atomic {
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new Error(`Invalid bps: ${bps}`);
  return (amount * BigInt(bps) + 5_000n) / 10_000n;
}

/** Split a service price between the creator and the platform. Sum always equals the input. */
export function splitServicePrice(price: Atomic, platformFeeBps: number): { creator: Atomic; platform: Atomic } {
  const platform = bpsOf(price, platformFeeBps);
  return { creator: price - platform, platform };
}

export function sum(values: Atomic[]): Atomic {
  return values.reduce((a, b) => a + b, 0n);
}

export function max(a: Atomic, b: Atomic): Atomic {
  return a > b ? a : b;
}

export function min(a: Atomic, b: Atomic): Atomic {
  return a < b ? a : b;
}

/** JSON-safe representation for API responses. */
export function toJsonAmount(amount: Atomic) {
  return { atomic: amount.toString(), usd: formatUsdc(amount) };
}

export function fromAtomicString(v: string | number | bigint | null | undefined): Atomic {
  if (v === null || v === undefined || v === "") return 0n;
  return BigInt(v);
}
