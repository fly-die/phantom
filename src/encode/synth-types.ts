import type { Layout, Picture } from '../dsp/picture';

export type Method = 'additive' | 'griffin-lim';

export interface SynthRequest {
  id: number;
  method: Method;
  picture: Picture;
  layout: Layout;
  /** Griffin-Lim only. */
  iterations: number;
  /** Size of the spectrogram picture drawn from the result. */
  previewWidth: number;
  previewHeight: number;
}

export interface SynthResult {
  samples: Float32Array;
  preview: Picture;
  /** Time the synthesis took, for the status line. */
  seconds: number;
}

export type SynthReply =
  | { id: number; kind: 'progress'; value: number }
  | ({ id: number; kind: 'done' } & SynthResult)
  | { id: number; kind: 'error'; message: string };
