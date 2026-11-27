/*
 * Runs on the audio thread. Collects the input in a circular buffer and, every
 * `hop` samples, windows the latest `fftSize` samples, transforms them and
 * hands the spectrum in dB to the page: through the shared ring when the page
 * is cross-origin isolated, otherwise as a transferred message.
 */
import { FFT } from '../dsp/fft';
import { hann, magnitudeToDb, sum } from '../dsp/window';
import { FrameRing } from './ring';

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: AudioWorkletNodeOptions);
}

declare function registerProcessor(
  name: string,
  processor: new (options: AudioWorkletNodeOptions) => AudioWorkletProcessor,
): void;

export interface FftProcessorOptions {
  fftSize: number;
  hop: number;
  capacity: number;
  buffer: SharedArrayBuffer | null;
}

class FftProcessor extends AudioWorkletProcessor {
  private readonly size: number;
  private readonly hop: number;
  private readonly fft: FFT;
  private readonly window: Float32Array;
  private readonly windowSum: number;
  private readonly history: Float32Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly ring: FrameRing | null;
  private writeIndex = 0;
  private sinceFrame = 0;

  constructor(options: AudioWorkletNodeOptions) {
    super(options);
    const settings = options.processorOptions as FftProcessorOptions;
    this.size = settings.fftSize;
    this.hop = settings.hop;
    this.fft = new FFT(this.size);
    this.window = hann(this.size);
    this.windowSum = sum(this.window);
    this.history = new Float32Array(this.size);
    this.re = new Float64Array(this.size);
    this.im = new Float64Array(this.size);
    this.ring = settings.buffer ? new FrameRing(settings.buffer, this.size / 2, settings.capacity) : null;
  }

  process(inputs: Float32Array[][]): boolean {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (let index = 0; index < channel.length; index++) {
      this.history[this.writeIndex] = channel[index]!;
      this.writeIndex = (this.writeIndex + 1) % this.size;
      this.sinceFrame++;
      if (this.sinceFrame >= this.hop) {
        this.sinceFrame = 0;
        this.emit();
      }
    }
    return true;
  }

  private emit(): void {
    const { size, history, re, im, window } = this;
    // writeIndex points at the oldest sample, so the frame starts there.
    for (let index = 0; index < size; index++) {
      re[index] = history[(this.writeIndex + index) % size]! * window[index]!;
      im[index] = 0;
    }
    this.fft.forward(re, im);
    const frame = new Float32Array(size / 2);
    for (let bin = 0; bin < size / 2; bin++) frame[bin] = magnitudeToDb(re[bin]!, im[bin]!, this.windowSum);
    if (this.ring) this.ring.write(frame);
    else this.port.postMessage(frame, [frame.buffer]);
  }
}

registerProcessor('phantom-fft', FftProcessor);
