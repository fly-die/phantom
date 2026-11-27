/*
 * Turns a picture into sound off the main thread, then draws the spectrogram
 * of that sound so the page can show both side by side.
 */
import { synthesizeAdditive } from '../dsp/additive';
import { synthesizeGriffinLim } from '../dsp/griffin-lim';
import { spectrogramPicture } from '../dsp/preview';
import type { SynthReply, SynthRequest } from './synth-types';

const scope = self as unknown as Worker;

function reply(message: SynthReply, transfer: Transferable[] = []): void {
  scope.postMessage(message, transfer);
}

scope.addEventListener('message', (event: MessageEvent<SynthRequest>) => {
  const request = event.data;
  const started = performance.now();
  try {
    let lastReport = 0;
    const progress = (value: number): void => {
      const now = performance.now();
      if (now - lastReport < 50 && value < 1) return;
      lastReport = now;
      reply({ id: request.id, kind: 'progress', value });
    };
    const samples =
      request.method === 'griffin-lim'
        ? synthesizeGriffinLim(request.picture, request.layout, { iterations: request.iterations, onProgress: progress })
        : synthesizeAdditive(request.picture, request.layout, progress);
    const preview = spectrogramPicture(samples, request.layout.sampleRate, request.layout.range, {
      width: request.previewWidth,
      height: request.previewHeight,
    });
    reply(
      { id: request.id, kind: 'done', samples, preview, seconds: (performance.now() - started) / 1000 },
      [samples.buffer, preview.amplitudes.buffer],
    );
  } catch (error) {
    reply({ id: request.id, kind: 'error', message: error instanceof Error ? error.message : String(error) });
  }
});
