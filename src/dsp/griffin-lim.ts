import { finishSignal, seededRandom, type Layout, type Picture } from './picture';
import { positionOf } from './scale';
import { istft, stft, type Spectrum } from './stft';
import { hann, sum } from './window';

export interface GriffinLimOptions {
  iterations: number;
  size?: number;
  onProgress?: (done: number) => void;
}

/**
 * Reads the picture as the wanted magnitude of every STFT bin: time from the
 * column, frequency from the row, both interpolated. Bins outside the band
 * stay silent.
 */
export function pictureMagnitudes(picture: Picture, layout: Layout, size: number, hop: number, frames: number): Float32Array {
  const { amplitudes, width, height } = picture;
  const bins = size / 2 + 1;
  const magnitudes = new Float32Array(frames * bins);
  const scale = sum(hann(size)) / 2;
  const binHz = layout.sampleRate / size;
  const rowOfBin = new Float32Array(bins).fill(-1);
  for (let bin = 0; bin < bins; bin++) {
    const hz = bin * binHz;
    if (hz < layout.range.min || hz > layout.range.max) continue;
    rowOfBin[bin] = (1 - positionOf(layout.range, hz)) * (height - 1);
  }
  const total = layout.duration * layout.sampleRate;
  for (let frame = 0; frame < frames; frame++) {
    const x = Math.min(width - 1, Math.max(0, ((frame * hop) / total) * width - 0.5));
    const x0 = Math.floor(x);
    const x1 = Math.min(width - 1, x0 + 1);
    const tx = x - x0;
    for (let bin = 0; bin < bins; bin++) {
      const y = rowOfBin[bin]!;
      if (y < 0) continue;
      const y0 = Math.floor(y);
      const y1 = Math.min(height - 1, y0 + 1);
      const ty = y - y0;
      const top = amplitudes[y0 * width + x0]! * (1 - tx) + amplitudes[y0 * width + x1]! * tx;
      const bottom = amplitudes[y1 * width + x0]! * (1 - tx) + amplitudes[y1 * width + x1]! * tx;
      magnitudes[frame * bins + bin] = (top * (1 - ty) + bottom * ty) * scale;
    }
  }
  return magnitudes;
}

/**
 * Griffin-Lim phase reconstruction. A spectrogram has no phase, so start from
 * random phase, go back to sound, measure the phase that sound really has,
 * keep it, put the wanted magnitudes back, and repeat. Each round makes the
 * spectrum more consistent with a real signal. Sounds more natural than the
 * sine bank, with a little more noise in the picture.
 */
export function synthesizeGriffinLim(picture: Picture, layout: Layout, options: GriffinLimOptions): Float32Array {
  const size = options.size ?? 2048;
  const hop = size / 4;
  const total = Math.max(1, Math.round(layout.duration * layout.sampleRate));
  // Half a window of padding on both sides, so the first and last columns get full frames.
  const frames = Math.ceil(total / hop) + 1;
  const length = (frames - 1) * hop + size;
  const bins = size / 2 + 1;
  const magnitudes = pictureMagnitudes(picture, layout, size, hop, frames);
  const random = seededRandom(picture.width * 31 + picture.height);
  const spectrum: Spectrum = { size, hop, frames, bins, re: new Float32Array(frames * bins), im: new Float32Array(frames * bins) };
  for (let index = 0; index < magnitudes.length; index++) {
    const phase = random() * Math.PI * 2;
    spectrum.re[index] = magnitudes[index]! * Math.cos(phase);
    spectrum.im[index] = magnitudes[index]! * Math.sin(phase);
  }

  let signal = istft(spectrum, length);
  for (let iteration = 0; iteration < options.iterations; iteration++) {
    const measured = stft(signal, size, hop);
    for (let index = 0; index < magnitudes.length; index++) {
      const re = measured.re[index]!;
      const im = measured.im[index]!;
      const norm = Math.hypot(re, im);
      const magnitude = magnitudes[index]!;
      if (norm > 1e-12) {
        spectrum.re[index] = (magnitude * re) / norm;
        spectrum.im[index] = (magnitude * im) / norm;
      } else {
        spectrum.re[index] = magnitude;
        spectrum.im[index] = 0;
      }
    }
    signal = istft(spectrum, length);
    options.onProgress?.((iteration + 1) / options.iterations);
  }
  return finishSignal(signal.slice(size / 2, size / 2 + total), layout.sampleRate);
}

/** How far a signal's STFT magnitudes are from the wanted ones, 0 being a perfect match. */
export function spectralError(signal: Float32Array, wanted: Float32Array, size: number, hop: number): number {
  const measured = stft(signal, size, hop);
  let difference = 0;
  let reference = 0;
  const count = Math.min(wanted.length, measured.re.length);
  for (let index = 0; index < count; index++) {
    const magnitude = Math.hypot(measured.re[index]!, measured.im[index]!);
    difference += (magnitude - wanted[index]!) ** 2;
    reference += wanted[index]! ** 2;
  }
  return Math.sqrt(difference / Math.max(reference, 1e-12));
}
