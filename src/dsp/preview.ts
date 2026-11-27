import type { Picture } from './picture';
import { rowFrequencies, type FrequencyRange } from './scale';
import { spectrogram } from './stft';

export interface PreviewOptions {
  width: number;
  height: number;
  size?: number;
  hop?: number;
  /** dB below the loudest point that still shows. */
  dynamicRange?: number;
}

/**
 * The spectrogram of a sound, drawn on the same frequency axis and at the
 * same size as the picture it came from, so the two can be compared side by
 * side. Each pixel takes the loudest bin and frame that falls inside it, so
 * thin lines survive being shrunk.
 */
export function spectrogramPicture(samples: Float32Array, sampleRate: number, range: FrequencyRange, options: PreviewOptions): Picture {
  const { width, height, size = 2048, hop = 512, dynamicRange = 70 } = options;
  const result = spectrogram(samples, sampleRate, size, hop);
  const binHz = sampleRate / size;
  const rows = rowFrequencies(range, height);
  // Bin span of every row: halfway to the rows above and below.
  const low = new Int32Array(height);
  const high = new Int32Array(height);
  for (let row = 0; row < height; row++) {
    const hz = rows[row]!;
    const above = row === 0 ? hz : (hz + rows[row - 1]!) / 2;
    const below = row === height - 1 ? hz : (hz + rows[row + 1]!) / 2;
    low[row] = Math.max(0, Math.min(result.bins - 1, Math.round(below / binHz)));
    high[row] = Math.max(low[row]!, Math.min(result.bins - 1, Math.round(above / binHz)));
  }

  const db = new Float32Array(width * height).fill(-Infinity);
  let loudest = -Infinity;
  for (let x = 0; x < width; x++) {
    const first = Math.floor((x / width) * result.frames);
    const last = Math.max(first, Math.min(result.frames - 1, Math.floor(((x + 1) / width) * result.frames) - 1));
    for (let row = 0; row < height; row++) {
      let value = -Infinity;
      for (let frame = first; frame <= last; frame++) {
        const offset = frame * result.bins;
        for (let bin = low[row]!; bin <= high[row]!; bin++) value = Math.max(value, result.db[offset + bin]!);
      }
      db[row * width + x] = value;
      loudest = Math.max(loudest, value);
    }
  }

  const amplitudes = new Float32Array(width * height);
  const floor = loudest - dynamicRange;
  for (let index = 0; index < amplitudes.length; index++) {
    amplitudes[index] = Math.min(1, Math.max(0, (db[index]! - floor) / dynamicRange));
  }
  return { amplitudes, width, height };
}
