const HEADER_BYTES = 8;

/**
 * A ring of fixed-size spectrum frames for one writer and one reader. On a
 * cross-origin isolated page it sits on a SharedArrayBuffer: the audio thread
 * writes, the page reads on every animation frame, nothing is copied through
 * message ports. The header holds how many frames have ever been written.
 */
export class FrameRing {
  readonly bins: number;
  readonly capacity: number;
  private readonly header: Int32Array;
  private readonly data: Float32Array;

  static byteLength(bins: number, capacity: number): number {
    return HEADER_BYTES + bins * capacity * 4;
  }

  constructor(buffer: ArrayBufferLike, bins: number, capacity: number) {
    if (buffer.byteLength < FrameRing.byteLength(bins, capacity)) throw new RangeError('Buffer too small for the ring');
    this.bins = bins;
    this.capacity = capacity;
    this.header = new Int32Array(buffer, 0, 2);
    this.data = new Float32Array(buffer, HEADER_BYTES, bins * capacity);
  }

  /** Frames written so far. */
  get written(): number {
    return Atomics.load(this.header, 0);
  }

  write(frame: Float32Array): void {
    const count = Atomics.load(this.header, 0);
    this.data.set(frame.subarray(0, this.bins), (count % this.capacity) * this.bins);
    // Published only after the data is in place.
    Atomics.store(this.header, 0, count + 1);
  }

  /**
   * Hands every frame after `from` to `visit`, oldest first, and returns where
   * to continue next time and how many frames were lost because the reader
   * fell more than a ring behind. The slot being written next is never read.
   */
  read(from: number, visit: (frame: Float32Array) => void): { next: number; dropped: number } {
    const written = Atomics.load(this.header, 0);
    const start = Math.max(from, written - this.capacity + 1);
    for (let index = start; index < written; index++) {
      const offset = (index % this.capacity) * this.bins;
      visit(this.data.subarray(offset, offset + this.bins));
    }
    return { next: written, dropped: Math.max(0, start - from) };
  }
}
