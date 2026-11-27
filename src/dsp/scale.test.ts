import { describe, expect, it } from 'vitest';
import { axisTicks, formatHz, frequencyAt, positionOf, rowFrequencies, type FrequencyRange } from './scale';

const log: FrequencyRange = { min: 200, max: 16_000, scale: 'log' };
const linear: FrequencyRange = { min: 0, max: 20_000, scale: 'linear' };

describe('frequency axis', () => {
  it('maps the ends of the axis to the ends of the range', () => {
    expect(frequencyAt(log, 0)).toBeCloseTo(200);
    expect(frequencyAt(log, 1)).toBeCloseTo(16_000);
    expect(frequencyAt(linear, 0.5)).toBeCloseTo(10_000);
  });

  it('puts the geometric middle halfway up a log axis', () => {
    expect(positionOf(log, Math.sqrt(200 * 16_000))).toBeCloseTo(0.5);
  });

  it('inverts itself', () => {
    for (const range of [log, linear]) {
      for (const position of [0, 0.13, 0.5, 0.92, 1]) {
        expect(positionOf(range, frequencyAt(range, position))).toBeCloseTo(position, 9);
      }
    }
  });

  it('gives the top row the highest frequency', () => {
    const rows = rowFrequencies(log, 256);
    expect(rows[0]).toBeCloseTo(16_000);
    expect(rows[255]).toBeCloseTo(200);
    for (let row = 1; row < 256; row++) expect(rows[row]!).toBeLessThan(rows[row - 1]!);
  });

  it('labels a log axis with round numbers inside the range', () => {
    const labels = axisTicks(log).map((tick) => tick.label);
    expect(labels[0]).toBe('200');
    expect(labels).toContain('1k');
    expect(labels).not.toContain('20k');
  });

  it('formats frequencies for people', () => {
    expect(formatHz(440)).toBe('440 Hz');
    expect(formatHz(12_000)).toBe('12 kHz');
    expect(formatHz(12_400)).toBe('12.4 kHz');
  });
});
