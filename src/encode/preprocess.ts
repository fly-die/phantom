/** How a source picture is turned into loudness before it becomes sound. */
export interface Preprocess {
  /** Stretch around mid grey; 1 leaves the picture as it is. */
  contrast: number;
  /** Power curve on the result; above 1 pushes faint areas towards silence. */
  gamma: number;
  /** Cut to pure on and off at this level; null keeps the greys. */
  threshold: number | null;
  /** Swap loud and quiet. */
  invert: boolean;
}

export const DEFAULT_PREPROCESS: Preprocess = { contrast: 1.4, gamma: 1, threshold: null, invert: false };

/**
 * Takes amplitudes from 0 (silent) to 1 (loudest) and returns a new array.
 * Pure black and white reads best in a spectrogram, so the threshold is the
 * strongest tool here; contrast and gamma shape what a grey picture keeps.
 */
export function preprocess(amplitudes: Float32Array, settings: Preprocess): Float32Array {
  const output = new Float32Array(amplitudes.length);
  for (let index = 0; index < amplitudes.length; index++) {
    let value = amplitudes[index]!;
    if (settings.invert) value = 1 - value;
    value = (value - 0.5) * settings.contrast + 0.5;
    value = Math.min(1, Math.max(0, value));
    value = Math.pow(value, settings.gamma);
    if (settings.threshold !== null) value = value >= settings.threshold ? 1 : 0;
    output[index] = value;
  }
  return output;
}

/** Ink amount of an RGBA pixel: dark ink is loud, bare paper is silent. Transparent counts as paper. */
export function inkFromRgba(data: Uint8ClampedArray): Float32Array {
  const output = new Float32Array(data.length / 4);
  for (let pixel = 0; pixel < output.length; pixel++) {
    const r = data[pixel * 4]!;
    const g = data[pixel * 4 + 1]!;
    const b = data[pixel * 4 + 2]!;
    const alpha = data[pixel * 4 + 3]! / 255;
    const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    output[pixel] = (1 - luma) * alpha;
  }
  return output;
}
