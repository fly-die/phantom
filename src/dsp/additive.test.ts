import { describe, expect, it } from 'vitest';
import { synthesizeAdditive } from './additive';
import type { Layout, Picture } from './picture';
import { rowFrequencies } from './scale';
import { spectrogram } from './stft';

const layout: Layout = { range: { min: 500, max: 8000, scale: 'log' }, duration: 1, sampleRate: 44_100 };

function loudestBin(frame: Float32Array): number {
  let loudest = 0;
  for (let bin = 1; bin < frame.length; bin++) if (frame[bin]! > frame[loudest]!) loudest = bin;
  return loudest;
}

describe('synthesizeAdditive', () => {
  it('turns a lit row into a tone at that row frequency', () => {
    const picture: Picture = { amplitudes: new Float32Array(4 * 16), width: 4, height: 16 };
    picture.amplitudes.fill(1, 5 * 4, 6 * 4);
    const samples = synthesizeAdditive(picture, layout);
    expect(samples.length).toBe(44_100);
    const result = spectrogram(samples, 44_100, 4096, 1024);
    const frame = result.db.subarray(10 * result.bins, 11 * result.bins);
    const expected = rowFrequencies(layout.range, 16)[5]!;
    expect((loudestBin(frame) * 44_100) / 4096).toBeCloseTo(expected, -1);
  });

  it('stays silent where the picture is empty', () => {
    const picture: Picture = { amplitudes: new Float32Array(2 * 8), width: 2, height: 8 };
    // Only the left half of row 3 is lit.
    picture.amplitudes[3 * 2] = 1;
    const samples = synthesizeAdditive(picture, layout);
    let early = 0;
    let late = 0;
    for (let index = 0; index < 11_000; index++) early += Math.abs(samples[index]!);
    for (let index = 33_100; index < 44_100; index++) late += Math.abs(samples[index]!);
    expect(early).toBeGreaterThan(1000);
    expect(late).toBeLessThan(1e-3);
  });

  it('never clips', () => {
    const picture: Picture = { amplitudes: new Float32Array(8 * 64).fill(1), width: 8, height: 64 };
    const samples = synthesizeAdditive(picture, layout);
    let peak = 0;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    expect(peak).toBeLessThanOrEqual(0.9);
    expect(peak).toBeGreaterThan(0.8);
  });
});
