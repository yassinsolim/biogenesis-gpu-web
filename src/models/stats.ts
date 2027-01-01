const BINS = 32;
/** Smallest change that counts as activity, as a share of full brightness. */
const CHANGE = 0.02;

/** Shannon entropy of the brightness histogram, as a share of its maximum. 0 is a flat picture. */
export function entropy(values: Float32Array): number {
  const bins = new Uint32Array(BINS);
  for (const v of values) bins[Math.min(BINS - 1, Math.max(0, Math.floor(v * BINS)))]!++;
  let sum = 0;
  for (const n of bins) if (n > 0) sum -= (n / values.length) * Math.log2(n / values.length);
  return sum / Math.log2(BINS);
}

/** Share of samples that changed visibly between two pictures of the same size. */
export function activity(before: Float32Array, after: Float32Array): number {
  if (before.length !== after.length || after.length === 0) return 0;
  let changed = 0;
  for (let i = 0; i < after.length; i++) if (Math.abs(after[i]! - before[i]!) > CHANGE) changed++;
  return changed / after.length;
}
