export type Samples = Float32Array | Float64Array;

/**
 * In-place radix-2 FFT of a fixed size. The twiddle factors and the
 * bit-reversal table are built once, so one instance can transform many
 * frames without allocating. Used by the audio worklet, the synth worker and
 * the tests alike: one implementation, one set of bugs.
 */
export class FFT {
  readonly size: number;
  private readonly reversed: Uint32Array;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;

  constructor(size: number) {
    if (!Number.isInteger(size) || size < 2 || (size & (size - 1)) !== 0) {
      throw new RangeError(`FFT size must be a power of two, got ${size}`);
    }
    this.size = size;
    const bits = Math.log2(size);
    this.reversed = new Uint32Array(size);
    for (let index = 0; index < size; index++) {
      let reversed = 0;
      for (let bit = 0; bit < bits; bit++) reversed = (reversed << 1) | ((index >> bit) & 1);
      this.reversed[index] = reversed;
    }
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let index = 0; index < size / 2; index++) {
      const angle = (2 * Math.PI * index) / size;
      this.cos[index] = Math.cos(angle);
      this.sin[index] = -Math.sin(angle);
    }
  }

  /** Forward transform: time domain in, spectrum out, both in place. */
  forward(re: Samples, im: Samples): void {
    this.transform(re, im, 1);
  }

  /** Inverse transform, scaled by 1/n so that inverse(forward(x)) is x. */
  inverse(re: Samples, im: Samples): void {
    this.transform(re, im, -1);
    const scale = 1 / this.size;
    for (let index = 0; index < this.size; index++) {
      re[index] = re[index]! * scale;
      im[index] = im[index]! * scale;
    }
  }

  private transform(re: Samples, im: Samples, direction: 1 | -1): void {
    const size = this.size;
    if (re.length < size || im.length < size) throw new RangeError('Buffers are shorter than the FFT size');
    for (let index = 0; index < size; index++) {
      const target = this.reversed[index]!;
      if (target > index) {
        const r = re[index]!;
        re[index] = re[target]!;
        re[target] = r;
        const i = im[index]!;
        im[index] = im[target]!;
        im[target] = i;
      }
    }
    for (let length = 2; length <= size; length <<= 1) {
      const half = length >> 1;
      const step = size / length;
      for (let start = 0; start < size; start += length) {
        for (let k = 0; k < half; k++) {
          const wr = this.cos[k * step]!;
          const wi = direction * this.sin[k * step]!;
          const a = start + k;
          const b = a + half;
          const br = re[b]!;
          const bi = im[b]!;
          const xr = br * wr - bi * wi;
          const xi = br * wi + bi * wr;
          const ar = re[a]!;
          const ai = im[a]!;
          re[b] = ar - xr;
          im[b] = ai - xi;
          re[a] = ar + xr;
          im[a] = ai + xi;
        }
      }
    }
  }
}
