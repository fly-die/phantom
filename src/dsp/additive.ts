import { finishSignal, seededRandom, type Layout, type Picture } from './picture';
import { rowFrequencies } from './scale';

/**
 * Additive synthesis: one sine per picture row at that row's frequency, its
 * loudness following the row from left to right. Loudness is interpolated
 * between column centres, so columns blend instead of stepping. Silent
 * stretches are skipped and only advance the phase, which makes thresholded
 * text, mostly empty, cheap. Each row starts at a random phase so the rows do
 * not all peak at once.
 */
export function synthesizeAdditive(picture: Picture, layout: Layout, onProgress?: (done: number) => void): Float32Array {
  const { amplitudes, width, height } = picture;
  const total = Math.max(1, Math.round(layout.duration * layout.sampleRate));
  const output = new Float32Array(total);
  const frequencies = rowFrequencies(layout.range, height);
  const nyquist = layout.sampleRate / 2;
  const random = seededRandom(height * 7919 + width);
  const columnLength = total / width;
  // Sample positions where each column's loudness is exact.
  const centres = Array.from({ length: width }, (_, column) => (column + 0.5) * columnLength);

  for (let row = 0; row < height; row++) {
    const hz = frequencies[row]!;
    let phase = random() * Math.PI * 2;
    if (hz <= 0 || hz >= nyquist * 0.98) continue;
    const step = (2 * Math.PI * hz) / layout.sampleRate;
    const turnCos = Math.cos(step);
    const turnSin = Math.sin(step);
    const base = row * width;

    // Segments: before the first centre, between centres, after the last one.
    for (let segment = 0; segment <= width; segment++) {
      const start = segment === 0 ? 0 : Math.floor(centres[segment - 1]!);
      const end = segment === width ? total : Math.floor(centres[segment]!);
      if (end <= start) continue;
      const from = amplitudes[base + Math.max(0, segment - 1)]!;
      const to = amplitudes[base + Math.min(width - 1, segment)]!;
      const length = end - start;
      if (from === 0 && to === 0) {
        phase = (phase + step * length) % (Math.PI * 2);
        continue;
      }
      // Rotate a unit phasor sample by sample: four multiplications instead of a sine.
      let c = Math.cos(phase);
      let s = Math.sin(phase);
      const slope = (to - from) / length;
      for (let offset = 0; offset < length; offset++) {
        output[start + offset] = output[start + offset]! + (from + slope * offset) * s;
        const nextC = c * turnCos - s * turnSin;
        s = s * turnCos + c * turnSin;
        c = nextC;
      }
      phase = (phase + step * length) % (Math.PI * 2);
    }
    onProgress?.((row + 1) / height);
  }
  return finishSignal(output, layout.sampleRate);
}
