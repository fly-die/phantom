import type { FrequencyRange } from './scale';

/** A picture to be heard: loudness from 0 to 1 per pixel, row 0 at the top. */
export interface Picture {
  amplitudes: Float32Array;
  width: number;
  height: number;
}

/** How the picture is laid out in sound. */
export interface Layout {
  range: FrequencyRange;
  duration: number;
  sampleRate: number;
}

const FADE_SECONDS = 0.01;
const PEAK = 0.89;

/** Short fades at both ends against clicks, then scaled so the loudest sample sits just under full scale. */
export function finishSignal(samples: Float32Array, sampleRate: number): Float32Array {
  const fade = Math.min(Math.floor(FADE_SECONDS * sampleRate), Math.floor(samples.length / 2));
  for (let index = 0; index < fade; index++) {
    const gain = index / fade;
    samples[index] = samples[index]! * gain;
    samples[samples.length - 1 - index] = samples[samples.length - 1 - index]! * gain;
  }
  let peak = 0;
  for (let index = 0; index < samples.length; index++) peak = Math.max(peak, Math.abs(samples[index]!));
  if (peak > 0) {
    const scale = PEAK / peak;
    for (let index = 0; index < samples.length; index++) samples[index] = samples[index]! * scale;
  }
  return samples;
}

/** Small seeded random numbers, so the same picture always sounds the same. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4_294_967_296;
  };
}
