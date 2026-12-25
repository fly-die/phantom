import { readToken } from '../tokens/read';
import { Instrument, TUNE_COLUMNS, TUNE_ROWS } from './tune';

const GAP = 3;
const CORNER = 4;

/** Paints the squares of a tune on the screen, each in the colour of what plays it. */
export function paintTune(canvas: HTMLCanvasElement, cells: Uint8Array): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const colors: Record<number, string> = {
    [Instrument.Keys]: readToken('--color-keys'),
    [Instrument.Bells]: readToken('--color-bells'),
    [Instrument.Bass]: readToken('--color-bass'),
  };
  const width = canvas.width / TUNE_COLUMNS;
  const height = canvas.height / TUNE_ROWS;
  ctx.fillStyle = readToken('--color-screen');
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let row = 0; row < TUNE_ROWS; row++) {
    for (let column = 0; column < TUNE_COLUMNS; column++) {
      const instrument = cells[row * TUNE_COLUMNS + column] ?? Instrument.None;
      ctx.globalAlpha = instrument === Instrument.None ? 0.07 : 1;
      ctx.fillStyle = colors[instrument] ?? readToken('--color-screen-ink');
      ctx.beginPath();
      ctx.roundRect(column * width + GAP / 2, row * height + GAP / 2, width - GAP, height - GAP, CORNER);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}
