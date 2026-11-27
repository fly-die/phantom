/**
 * Periodic Hann window. Periodic, not symmetric, so that windows at 75%
 * overlap add up to a constant and resynthesis has no ripple.
 */
export function hann(size: number): Float32Array {
  const window = new Float32Array(size);
  for (let index = 0; index < size; index++) {
    window[index] = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / size);
  }
  return window;
}

export function sum(values: ArrayLike<number>): number {
  let total = 0;
  for (let index = 0; index < values.length; index++) total += values[index]!;
  return total;
}

/** Decibels of a spectrum magnitude, scaled so a full-scale sine reads 0 dB. */
export function magnitudeToDb(re: number, im: number, windowSum: number): number {
  const amplitude = (2 * Math.hypot(re, im)) / windowSum;
  return 20 * Math.log10(amplitude + 1e-10);
}
