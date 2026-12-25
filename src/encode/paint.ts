import type { Picture } from '../dsp/picture';
import { readRgb } from '../tokens/read';

/** Paints a picture of loudness on the screen: dark for silence, light for loud. */
export function paintPicture(canvas: HTMLCanvasElement, picture: Picture): void {
  canvas.width = picture.width;
  canvas.height = picture.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const paper = readRgb('--color-screen');
  const ink = readRgb('--color-screen-ink');
  const image = ctx.createImageData(picture.width, picture.height);
  for (let pixel = 0; pixel < picture.amplitudes.length; pixel++) {
    const v = picture.amplitudes[pixel]!;
    image.data[pixel * 4] = paper[0] + (ink[0] - paper[0]) * v;
    image.data[pixel * 4 + 1] = paper[1] + (ink[1] - paper[1]) * v;
    image.data[pixel * 4 + 2] = paper[2] + (ink[2] - paper[2]) * v;
    image.data[pixel * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}
