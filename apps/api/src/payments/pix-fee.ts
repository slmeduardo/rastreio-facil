/** A "fixed + percentage" fee, the percentage taken from the total the payer sends. */
export interface PixFeeSchedule {
  fixedCents: number;
  basisPoints: number;
}

const WHOLE = 10_000;
const MAX_BASIS_POINTS = 1_999;
const MAX_FIXED_CENTS = 1_000;

function assertIntegerBetween(name: string, value: number, max: number): void {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) {
    throw new RangeError(`${name} must be an integer between 0 and ${max}`);
  }
}

/**
 * The fee to add to `baseCents` so that, after the provider takes its own from the total, at least
 * the base is left: `ceil((base + fixed) * 10000 / (10000 - bps)) - base`, in integers only.
 */
export function grossUpFeeCents(baseCents: number, schedule: PixFeeSchedule): number {
  const { fixedCents, basisPoints } = schedule;
  assertIntegerBetween("baseCents", baseCents, Math.floor(Number.MAX_SAFE_INTEGER / WHOLE / 2));
  assertIntegerBetween("fixedCents", fixedCents, MAX_FIXED_CENTS);
  assertIntegerBetween("basisPoints", basisPoints, MAX_BASIS_POINTS);
  if (baseCents === 0) return 0;
  const dividend = (baseCents + fixedCents) * WHOLE;
  const divisor = WHOLE - basisPoints;
  const remainder = dividend % divisor;
  const total = (dividend - remainder) / divisor + (remainder === 0 ? 0 : 1);
  return total - baseCents;
}
