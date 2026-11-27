import type { Picture } from '../dsp/picture';
import { inkFromRgba } from './preprocess';

/** Size of the source picture: rows become frequencies, columns become time. */
export const SOURCE_WIDTH = 512;
export const SOURCE_HEIGHT = 256;
const TEXT_FONT = '"Barlow Condensed", "Arial Narrow", sans-serif';

export function sourceCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SOURCE_WIDTH;
  canvas.height = SOURCE_HEIGHT;
  return canvas;
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D is not available');
  return context;
}

export function clearToPaper(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = context(canvas);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return ctx;
}

/** Reads the ink of a canvas: black is loud, white is silent. */
export function pictureFromCanvas(canvas: HTMLCanvasElement): Picture {
  const data = context(canvas).getImageData(0, 0, canvas.width, canvas.height).data;
  return { amplitudes: inkFromRgba(data), width: canvas.width, height: canvas.height };
}

/** Sets `text` as large as fits, bold condensed, black on white. */
export async function drawText(canvas: HTMLCanvasElement, text: string): Promise<void> {
  await document.fonts.load(`700 100px ${TEXT_FONT}`).catch(() => undefined);
  const ctx = clearToPaper(canvas);
  const line = text.trim();
  if (!line) return;
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 100px ${TEXT_FONT}`;
  const metrics = ctx.measureText(line);
  const height = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent || 70;
  const size = Math.min((100 * canvas.width * 0.92) / Math.max(1, metrics.width), (100 * canvas.height * 0.8) / height);
  ctx.font = `700 ${size}px ${TEXT_FONT}`;
  const fitted = ctx.measureText(line);
  // Centre on the ink, not on the em box, so caps sit in the middle of the band.
  const offset = (fitted.actualBoundingBoxAscent - fitted.actualBoundingBoxDescent) / 2;
  ctx.fillText(line, canvas.width / 2, canvas.height / 2 + offset);
}

/** Fits an image inside the canvas on white, keeping its proportions. */
export function drawImage(canvas: HTMLCanvasElement, image: CanvasImageSource & { width: number; height: number }): void {
  const ctx = clearToPaper(canvas);
  const scale = Math.min(canvas.width / image.width, canvas.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  ctx.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
}
