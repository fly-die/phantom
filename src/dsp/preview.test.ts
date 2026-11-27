import { describe, expect, it } from 'vitest';
import { spectrogramPicture } from './preview';
import { rowFrequencies, type FrequencyRange } from './scale';

describe('spectrogramPicture', () => {
  it('draws a tone in the row of its frequency', () => {
    const range: FrequencyRange = { min: 200, max: 16_000, scale: 'log' };
    const sampleRate = 44_100;
    const hz = rowFrequencies(range, 64)[20]!;
    const samples = Float32Array.from({ length: sampleRate }, (_, index) => Math.sin((2 * Math.PI * hz * index) / sampleRate));
    const picture = spectrogramPicture(samples, sampleRate, range, { width: 32, height: 64 });
    const column = Array.from({ length: 64 }, (_, row) => picture.amplitudes[row * 32 + 16]!);
    const brightest = column.indexOf(Math.max(...column));
    expect(Math.abs(brightest - 20)).toBeLessThanOrEqual(1);
    expect(column[brightest]).toBeCloseTo(1);
    expect(column[50]).toBeLessThan(0.3);
  });
});
