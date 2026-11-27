import type { SynthReply, SynthRequest, SynthResult } from './synth-types';

/** Thrown into the promise of a run that a newer run replaced. */
export class Superseded extends Error {
  constructor() {
    super('Replaced by a newer run');
  }
}

/**
 * Runs one synthesis at a time in a worker. A new run while one is busy
 * stops the old worker outright: Griffin-Lim can take seconds, and its result
 * would be stale anyway.
 */
export class Synth {
  private worker: Worker | null = null;
  private nextId = 0;
  private pending: { id: number; reject: (error: Error) => void } | null = null;

  private spawn(): Worker {
    return new Worker(new URL('./synth.worker.ts', import.meta.url), { type: 'module' });
  }

  run(request: Omit<SynthRequest, 'id'>, onProgress: (value: number) => void): Promise<SynthResult> {
    if (this.pending) {
      this.worker?.terminate();
      this.worker = null;
      this.pending.reject(new Superseded());
      this.pending = null;
    }
    const worker = (this.worker ??= this.spawn());
    const id = ++this.nextId;
    return new Promise<SynthResult>((resolve, reject) => {
      this.pending = { id, reject };
      worker.onmessage = (event: MessageEvent<SynthReply>) => {
        const message = event.data;
        if (message.id !== id) return;
        if (message.kind === 'progress') {
          onProgress(message.value);
          return;
        }
        this.pending = null;
        if (message.kind === 'done') resolve(message);
        else reject(new Error(message.message));
      };
      worker.onerror = (event) => {
        this.pending = null;
        this.worker = null;
        reject(new Error(event.message || 'The synth worker failed'));
      };
      worker.postMessage({ ...request, id } satisfies SynthRequest);
    });
  }
}
