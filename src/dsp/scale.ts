export type AxisScale = 'log' | 'linear';

/** A band of frequencies drawn on a log or linear axis. */
export interface FrequencyRange {
  min: number;
  max: number;
  scale: AxisScale;
}

/** The frequency at a height on the axis, from 0 at the bottom to 1 at the top. */
export function frequencyAt(range: FrequencyRange, position: number): number {
  if (range.scale === 'log') {
    const min = Math.max(range.min, 1);
    return min * Math.pow(range.max / min, position);
  }
  return range.min + (range.max - range.min) * position;
}

/** Where a frequency sits on the axis, from 0 at the bottom to 1 at the top. Not clamped. */
export function positionOf(range: FrequencyRange, hz: number): number {
  if (range.scale === 'log') {
    const min = Math.max(range.min, 1);
    return Math.log(Math.max(hz, 1e-9) / min) / Math.log(range.max / min);
  }
  return (hz - range.min) / (range.max - range.min);
}

/**
 * The frequency of every row of an image, top row first. The top row is the
 * highest frequency, the way a spectrogram is read.
 */
export function rowFrequencies(range: FrequencyRange, rows: number): Float64Array {
  const frequencies = new Float64Array(rows);
  for (let row = 0; row < rows; row++) {
    const position = rows === 1 ? 0.5 : 1 - row / (rows - 1);
    frequencies[row] = frequencyAt(range, position);
  }
  return frequencies;
}

export function formatHz(hz: number): string {
  if (hz >= 1000) {
    const khz = hz / 1000;
    return `${Number.isInteger(khz) ? khz : khz.toFixed(1)} kHz`;
  }
  return `${Math.round(hz)} Hz`;
}

/** Short label for an axis tick: 200, 1k, 12k. */
function tickLabel(hz: number): string {
  return hz >= 1000 ? `${hz / 1000}k` : String(hz);
}

const CANDIDATES = [20, 50, 100, 200, 500, 1000, 2000, 4000, 8000, 12_000, 16_000, 20_000];

export interface Tick {
  hz: number;
  label: string;
  position: number;
}

/** A handful of round frequencies to label an axis with, at least `gap` apart. */
export function axisTicks(range: FrequencyRange, gap = 0.08): Tick[] {
  const ticks: Tick[] = [];
  const candidates = range.scale === 'log' ? CANDIDATES : linearCandidates(range);
  for (const hz of candidates) {
    const position = positionOf(range, hz);
    if (position < -1e-9 || position > 1 + 1e-9) continue;
    const previous = ticks[ticks.length - 1];
    if (previous && position - previous.position < gap) continue;
    ticks.push({ hz, label: tickLabel(hz), position });
  }
  return ticks;
}

function linearCandidates(range: FrequencyRange): number[] {
  const span = range.max - range.min;
  const step = span > 12_000 ? 4000 : span > 6000 ? 2000 : span > 2000 ? 1000 : 500;
  const values: number[] = [];
  for (let hz = Math.ceil(range.min / step) * step; hz <= range.max; hz += step) values.push(hz);
  return values;
}
