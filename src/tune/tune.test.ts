import { describe, expect, it } from 'vitest';
import type { Picture } from '../dsp/picture';
import { Instrument, renderTune, TUNE_COLUMNS, TUNE_ROWS, tuneFromPicture, tuneSeconds, type TuneOptions } from './tune';

const options: TuneOptions = { bpm: 120, mood: 'sunny', beat: false, crackle: false, loops: 1, sampleRate: 8000 };

/** A picture that is dark except for the columns and rows asked for, 4 pixels to the square. */
function picture(lit: (row: number, column: number) => boolean): Picture {
  const size = 4;
  const width = TUNE_COLUMNS * size;
  const height = TUNE_ROWS * size;
  const amplitudes = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) amplitudes[y * width + x] = lit(Math.floor(y / size), Math.floor(x / size)) ? 1 : 0;
  }
  return { amplitudes, width, height };
}

describe('tuneFromPicture', () => {
  it('turns light squares into notes and lets the row pick the instrument', () => {
    const cells = tuneFromPicture(picture(() => true));
    const column = Array.from({ length: TUNE_ROWS }, (_, row) => cells[row * TUNE_COLUMNS + 2]);
    expect(column).toEqual([2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 3, 3]);
    expect(cells.every((cell) => cell !== Instrument.None)).toBe(true);
  });

  it('cuts dark margins off, so the first and the last column both play', () => {
    // Light from column 4 to 11, with only the left half reaching the top row.
    const cells = tuneFromPicture(picture((row, column) => column >= 4 && column < 12 && (row > 0 || column < 8)));
    const columnPlays = (column: number): boolean => Array.from({ length: TUNE_ROWS }, (_, row) => cells[row * TUNE_COLUMNS + column]).some(Boolean);
    expect(columnPlays(0)).toBe(true);
    expect(columnPlays(TUNE_COLUMNS - 1)).toBe(true);
    expect(cells[0]).toBe(Instrument.Bells);
    expect(cells[TUNE_COLUMNS / 2 - 1]).toBe(Instrument.Bells);
    expect(cells[TUNE_COLUMNS / 2]).toBe(Instrument.None);
  });

  it('leaves a dark picture silent', () => {
    expect(tuneFromPicture(picture(() => false)).some((cell) => cell !== Instrument.None)).toBe(false);
  });
});

describe('renderTune', () => {
  const loudest = (samples: Float32Array, from: number, to: number): number =>
    samples.slice(Math.floor(from * options.sampleRate), Math.floor(to * options.sampleRate)).reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);

  it('lasts as long as the columns take, plus a tail to ring out', () => {
    const samples = renderTune(tuneFromPicture(picture(() => false)), options);
    expect(samples).toHaveLength(Math.ceil(tuneSeconds(options) * options.sampleRate));
    expect(tuneSeconds(options)).toBeCloseTo(0.25 * TUNE_COLUMNS + 1.2);
  });

  it('plays a square when its column comes up, not before', () => {
    const cells = new Uint8Array(TUNE_COLUMNS * TUNE_ROWS);
    cells[5 * TUNE_COLUMNS + 8] = Instrument.Keys;
    const samples = renderTune(cells, options);
    expect(loudest(samples, 0, 1.9)).toBeLessThan(0.01);
    expect(loudest(samples, 2, 2.3)).toBeGreaterThan(0.5);
  });

  it('adds a beat and crackle on request, the same way every time', () => {
    const silentPicture = tuneFromPicture(picture(() => false));
    const withBeat = renderTune(silentPicture, { ...options, beat: true, crackle: true });
    expect(loudest(withBeat, 0, 0.2)).toBeGreaterThan(0.5);
    expect(renderTune(silentPicture, { ...options, beat: true, crackle: true })).toEqual(withBeat);
  });
});
