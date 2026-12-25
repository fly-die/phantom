import { finishSignal, seededRandom, type Picture } from '../dsp/picture';

export const TUNE_COLUMNS = 16;
export const TUNE_ROWS = 12;

/** What plays a square: nothing, the keys, the bells or the bass. */
export const Instrument = { None: 0, Keys: 1, Bells: 2, Bass: 3 } as const;

export type Mood = 'sunny' | 'dusk' | 'dreamy';

export interface TuneOptions {
  /** Beats a minute. A column is half a beat. */
  bpm: number;
  mood: Mood;
  beat: boolean;
  crackle: boolean;
  /** How many times the picture is played through. */
  loops: number;
  sampleRate: number;
}

// The top rows ring as bells, the bottom rows hum as bass, the keys play everything between.
const BELL_ROWS = 3;
const BASS_FROM_ROW = 10;
const LIT_FROM = 0.45;

// Twelve notes a mood, lowest first, as MIDI numbers. Five notes to the octave, so any picture sounds in tune.
const SCALES: Record<Mood, number[]> = {
  sunny: [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84, 86],
  dusk: [57, 60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84],
  dreamy: [60, 62, 64, 66, 69, 72, 74, 76, 78, 81, 84, 86],
};

const SWING = 0.14;
const TAIL_SECONDS = 1.2;
const WOW_HZ = 0.45;
const WOW_DEPTH = 0.0035;
const WARMTH_HZ = 3000;
const KICK_STEPS = [0, 5, 8, 10];
const SNARE_STEPS = [4, 12];

/** Whether the strip of the picture between two pixel columns is more light than dark in a row. */
function lit(picture: Picture, row: number, left: number, right: number): boolean {
  const top = Math.floor((row * picture.height) / TUNE_ROWS);
  const bottom = Math.max(top + 1, Math.floor(((row + 1) * picture.height) / TUNE_ROWS));
  let sum = 0;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) sum += picture.amplitudes[y * picture.width + x] ?? 0;
  }
  return sum / ((bottom - top) * (right - left)) >= LIT_FROM;
}

/** The first and one past the last pixel column with anything light in it, or null for a dark picture. */
function litSpan(picture: Picture): { from: number; to: number } | null {
  const filled = (x: number): boolean => {
    for (let row = 0; row < TUNE_ROWS; row++) if (lit(picture, row, x, x + 1)) return true;
    return false;
  };
  let from = 0;
  while (from < picture.width && !filled(from)) from++;
  if (from === picture.width) return null;
  let to = picture.width;
  while (!filled(to - 1)) to--;
  return { from, to };
}

/**
 * Reads a picture as 16 by 12 squares. A square counts when it is more light
 * than dark, and its row decides which instrument plays it. Dark margins left
 * and right are cut off first, so the tune starts with the first note instead
 * of a stretch of nothing.
 */
export function tuneFromPicture(picture: Picture): Uint8Array {
  const cells = new Uint8Array(TUNE_COLUMNS * TUNE_ROWS);
  const span = litSpan(picture);
  if (!span) return cells;
  const width = span.to - span.from;
  for (let row = 0; row < TUNE_ROWS; row++) {
    for (let column = 0; column < TUNE_COLUMNS; column++) {
      const left = span.from + Math.floor((column * width) / TUNE_COLUMNS);
      const right = Math.max(left + 1, span.from + Math.floor(((column + 1) * width) / TUNE_COLUMNS));
      if (!lit(picture, row, left, right)) continue;
      let instrument: number = Instrument.Keys;
      if (row < BELL_ROWS) instrument = Instrument.Bells;
      else if (row >= BASS_FROM_ROW) instrument = Instrument.Bass;
      cells[row * TUNE_COLUMNS + column] = instrument;
    }
  }
  return cells;
}

/** How long a tune lasts, with the last notes left to ring out. */
export function tuneSeconds(options: TuneOptions): number {
  return (60 / options.bpm / 2) * TUNE_COLUMNS * options.loops + TAIL_SECONDS;
}

/**
 * Plays the squares left to right as a lofi loop: soft keys, bells and bass on
 * a five note scale, a quiet beat under them, a little tape wobble and crackle.
 * Only the top of a filled shape sounds, so a solid picture becomes a melody
 * that follows its outline and not a wall of notes.
 */
export function renderTune(cells: Uint8Array, options: TuneOptions): Float32Array {
  const { sampleRate } = options;
  const step = 60 / options.bpm / 2;
  const out = new Float32Array(Math.ceil(tuneSeconds(options) * sampleRate));
  const random = seededRandom(7);
  const scale = SCALES[options.mood];

  const tone = (start: number, frequency: number, peak: number, decay: number, triangle = false): void => {
    const first = Math.floor(start * sampleRate);
    const length = Math.min(out.length - first, Math.floor(decay * 6 * sampleRate));
    let phase = 0;
    for (let index = 0; index < length; index++) {
      const time = index / sampleRate;
      // The pitch drifts a touch, like a tape that does not run quite evenly.
      phase += (2 * Math.PI * frequency * (1 + WOW_DEPTH * Math.sin(2 * Math.PI * WOW_HZ * (start + time)))) / sampleRate;
      const wave = triangle ? (2 / Math.PI) * Math.asin(Math.sin(phase)) : Math.sin(phase);
      out[first + index]! += peak * (1 - Math.exp(-time / 0.006)) * Math.exp(-time / decay) * wave;
    }
  };
  const kick = (start: number, peak: number): void => {
    const first = Math.floor(start * sampleRate);
    const length = Math.min(out.length - first, Math.floor(0.4 * sampleRate));
    let phase = 0;
    for (let index = 0; index < length; index++) {
      const time = index / sampleRate;
      phase += (2 * Math.PI * (44 + 81 * Math.exp(-time / 0.04))) / sampleRate;
      out[first + index]! += peak * Math.exp(-time / 0.09) * Math.sin(phase);
    }
  };
  // A burst of noise: dull for the snare, thin and bright for the hat.
  const noise = (start: number, peak: number, decay: number, bright: boolean): void => {
    const first = Math.floor(start * sampleRate);
    const length = Math.min(out.length - first, Math.floor(decay * 6 * sampleRate));
    let previous = 0;
    let smooth = 0;
    for (let index = 0; index < length; index++) {
      const white = random() * 2 - 1;
      smooth += 0.35 * (white - smooth);
      const value = bright ? white - previous : smooth;
      previous = white;
      out[first + index]! += peak * Math.exp(-index / sampleRate / decay) * value;
    }
  };

  const at = (row: number, column: number): number =>
    row < 0 || column < 0 ? Instrument.None : (cells[row * TUNE_COLUMNS + column] ?? Instrument.None);
  for (let loop = 0; loop < options.loops; loop++) {
    for (let column = 0; column < TUNE_COLUMNS; column++) {
      const start = (loop * TUNE_COLUMNS + column) * step + (column % 2 === 1 ? step * SWING : 0);
      const rows: number[] = [];
      for (let row = 0; row < TUNE_ROWS; row++) {
        const instrument = at(row, column);
        if (instrument !== Instrument.None && at(row - 1, column) !== instrument) rows.push(row);
      }
      for (const row of rows) {
        const instrument = at(row, column);
        const frequency = 440 * 2 ** ((scale[TUNE_ROWS - 1 - row]! - 69) / 12);
        // A note that just sounded one column earlier comes back softer, so a long edge reads as held.
        const held = at(row, column - 1) === instrument && at(row - 1, column - 1) !== instrument;
        const velocity = (held ? 0.45 : 1) / Math.sqrt(rows.length);
        if (instrument === Instrument.Keys) {
          tone(start, frequency, 0.2 * velocity, 0.32);
          tone(start, frequency * 2, 0.03 * velocity, 0.14, true);
        } else if (instrument === Instrument.Bells) {
          tone(start, frequency * 2, 0.12 * velocity, 0.18);
          tone(start, frequency * 6.01, 0.018 * velocity, 0.05);
        } else {
          tone(start, frequency / 4, 0.36 * velocity, 0.22, true);
        }
      }
      if (options.beat) {
        if (KICK_STEPS.includes(column)) kick(start, 0.5);
        if (SNARE_STEPS.includes(column)) noise(start, 0.16, 0.045, false);
        if (column % 2 === 1) noise(start, 0.05, 0.012, true);
      }
    }
  }

  // Everything through one soft filter, the way a worn tape loses its highs.
  const smoothing = 1 - Math.exp((-2 * Math.PI * WARMTH_HZ) / sampleRate);
  let warm = 0;
  let dust = 0;
  for (let index = 0; index < out.length; index++) {
    warm += smoothing * (out[index]! - warm);
    out[index] = warm;
    if (options.crackle) {
      dust = dust * 0.6 + (random() < 0.0004 ? (random() * 2 - 1) * 0.12 : 0);
      out[index]! += dust + (random() * 2 - 1) * 0.0025;
    }
  }
  return finishSignal(out, sampleRate);
}
