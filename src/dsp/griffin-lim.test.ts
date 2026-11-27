import { describe, expect, it } from 'vitest';
import { synthesizeGriffinLim } from './griffin-lim';
import type { Layout, Picture } from './picture';
import { rowFrequencies } from './scale';
import { spectrogram } from './stft';

const layout: Layout = { range: { min: 500, max: 8000, scale: 'log' }, duration: 0.5, sampleRate: 22_050 };

function stripes(): Picture {
  const width = 16;
  const height = 32;
  const amplitudes = new Float32Array(width * height);
  amplitudes.fill(1, 10 * width, 11 * width);
  return { amplitudes, width, height };
}

describe('synthesizeGriffinLim', () => {
  it('has the requested length and stays under full scale', () => {
    const samples = synthesizeGriffinLim(stripes(), layout, { iterations: 5, size: 512 });
    expect(samples.length).toBe(11_025);
    let peak = 0;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    expect(peak).toBeLessThanOrEqual(0.9);
  });

  it('puts a lit row at its frequency', () => {
    const samples = synthesizeGriffinLim(stripes(), layout, { iterations: 20, size: 512 });
    const result = spectrogram(samples, layout.sampleRate, 1024, 256);
    const frame = result.db.subarray(10 * result.bins, 11 * result.bins);
    let loudest = 0;
    for (let bin = 1; bin < result.bins; bin++) if (frame[bin]! > frame[loudest]!) loudest = bin;
    const expected = rowFrequencies(layout.range, 32)[10]!;
    expect(Math.abs((loudest * layout.sampleRate) / 1024 - expected)).toBeLessThan(60);
  });

  it('reports progress once per iteration', () => {
    const progress: number[] = [];
    synthesizeGriffinLim(stripes(), layout, { iterations: 3, size: 256, onProgress: (value) => progress.push(value) });
    expect(progress).toEqual([1 / 3, 2 / 3, 1]);
  });
});
