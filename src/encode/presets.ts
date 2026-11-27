import qrcode from 'qrcode-generator';
import { clearToPaper } from './source';

/** Draws a QR code for `text` as a square in the middle of the canvas, black on white. */
export function drawQrCode(canvas: HTMLCanvasElement, text: string): void {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const modules = code.getModuleCount();
  const quiet = 2;
  const cell = Math.floor((canvas.height * 0.94) / (modules + quiet * 2));
  const size = cell * (modules + quiet * 2);
  const left = Math.round((canvas.width - size) / 2) + quiet * cell;
  const top = Math.round((canvas.height - size) / 2) + quiet * cell;
  const ctx = clearToPaper(canvas);
  ctx.fillStyle = '#000000';
  for (let row = 0; row < modules; row++) {
    for (let column = 0; column < modules; column++) {
      if (code.isDark(row, column)) ctx.fillRect(left + column * cell, top + row * cell, cell, cell);
    }
  }
}

/**
 * An original line drawing: a ridge of hills over a horizon with a low sun.
 * Bold strokes, since thin lines fall apart in a spectrogram.
 */
export function drawSketch(canvas: HTMLCanvasElement): void {
  const ctx = clearToPaper(canvas);
  const { width, height } = canvas;
  ctx.strokeStyle = '#000000';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 9;
  // Sun
  ctx.beginPath();
  ctx.arc(width * 0.7, height * 0.42, height * 0.17, 0, Math.PI * 2);
  ctx.stroke();
  // Ridge
  ctx.beginPath();
  ctx.moveTo(width * 0.04, height * 0.78);
  const peaks: [number, number][] = [
    [0.16, 0.5],
    [0.26, 0.66],
    [0.38, 0.3],
    [0.5, 0.62],
    [0.6, 0.52],
    [0.74, 0.74],
    [0.86, 0.56],
    [0.96, 0.78],
  ];
  for (const [x, y] of peaks) ctx.lineTo(width * x, height * y);
  ctx.stroke();
  // Horizon and water lines
  ctx.lineWidth = 7;
  for (const [y, from, to] of [
    [0.86, 0.04, 0.96],
    [0.93, 0.2, 0.62],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(width * from, height * y);
    ctx.lineTo(width * to, height * y);
    ctx.stroke();
  }
}
