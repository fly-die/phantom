import { FFT } from './fft';
import { hann, magnitudeToDb, sum } from './window';

/** A complex spectrum per frame, bins 0 to size/2, stored frame after frame. */
export interface Spectrum {
  size: number;
  hop: number;
  frames: number;
  bins: number;
  re: Float32Array;
  im: Float32Array;
}

export function frameCount(length: number, size: number, hop: number): number {
  return length < size ? 1 : Math.floor((length - size) / hop) + 1;
}

/** Short-time Fourier transform with a Hann window. Missing samples at the end count as silence. */
export function stft(signal: Float32Array, size: number, hop: number): Spectrum {
  const fft = new FFT(size);
  const window = hann(size);
  const frames = frameCount(signal.length, size, hop);
  const bins = size / 2 + 1;
  const re = new Float32Array(frames * bins);
  const im = new Float32Array(frames * bins);
  const bufferRe = new Float64Array(size);
  const bufferIm = new Float64Array(size);
  for (let frame = 0; frame < frames; frame++) {
    const start = frame * hop;
    for (let index = 0; index < size; index++) {
      bufferRe[index] = (signal[start + index] ?? 0) * window[index]!;
      bufferIm[index] = 0;
    }
    fft.forward(bufferRe, bufferIm);
    re.set(bufferRe.subarray(0, bins), frame * bins);
    im.set(bufferIm.subarray(0, bins), frame * bins);
  }
  return { size, hop, frames, bins, re, im };
}

/**
 * Inverse STFT by weighted overlap-add: every frame is transformed back,
 * windowed again and added, then divided by the summed squared window. Any
 * spectrum goes in, consistent or not, which is what Griffin-Lim needs.
 */
export function istft(spectrum: Spectrum, length: number): Float32Array {
  const { size, hop, frames, bins, re, im } = spectrum;
  const fft = new FFT(size);
  const window = hann(size);
  const output = new Float32Array(length);
  const weight = new Float32Array(length);
  const bufferRe = new Float64Array(size);
  const bufferIm = new Float64Array(size);
  for (let frame = 0; frame < frames; frame++) {
    const offset = frame * bins;
    for (let bin = 0; bin < bins; bin++) {
      bufferRe[bin] = re[offset + bin]!;
      bufferIm[bin] = im[offset + bin]!;
    }
    // A real signal has a mirrored spectrum: fill in the upper half.
    for (let bin = bins; bin < size; bin++) {
      bufferRe[bin] = re[offset + size - bin]!;
      bufferIm[bin] = -im[offset + size - bin]!;
    }
    fft.inverse(bufferRe, bufferIm);
    const start = frame * hop;
    for (let index = 0; index < size && start + index < length; index++) {
      const w = window[index]!;
      output[start + index] = output[start + index]! + bufferRe[index]! * w;
      weight[start + index] = weight[start + index]! + w * w;
    }
  }
  for (let index = 0; index < length; index++) {
    const w = weight[index]!;
    output[index] = w > 1e-6 ? output[index]! / w : 0;
  }
  return output;
}

/** Spectrogram in dB per frame and bin, a full-scale sine reading 0 dB. */
export interface Spectrogram {
  frames: number;
  bins: number;
  sampleRate: number;
  size: number;
  db: Float32Array;
}

export function spectrogram(signal: Float32Array, sampleRate: number, size: number, hop: number): Spectrogram {
  const spectrum = stft(signal, size, hop);
  const windowSum = sum(hann(size));
  const db = new Float32Array(spectrum.frames * spectrum.bins);
  for (let index = 0; index < db.length; index++) {
    db[index] = magnitudeToDb(spectrum.re[index]!, spectrum.im[index]!, windowSum);
  }
  return { frames: spectrum.frames, bins: spectrum.bins, sampleRate, size, db };
}
