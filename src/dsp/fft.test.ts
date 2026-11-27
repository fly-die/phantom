import { describe, expect, it } from 'vitest';
import { FFT } from './fft';
import { hann, magnitudeToDb, sum } from './window';

function naiveDft(input: number[]): { re: number[]; im: number[] } {
  const n = input.length;
  const re: number[] = [];
  const im: number[] = [];
  for (let k = 0; k < n; k++) {
    let r = 0;
    let i = 0;
    for (let t = 0; t < n; t++) {
      const angle = (-2 * Math.PI * k * t) / n;
      r += input[t]! * Math.cos(angle);
      i += input[t]! * Math.sin(angle);
    }
    re.push(r);
    im.push(i);
  }
  return { re, im };
}

describe('FFT', () => {
  it('rejects sizes that are not a power of two', () => {
    expect(() => new FFT(12)).toThrow(RangeError);
    expect(() => new FFT(1)).toThrow(RangeError);
  });

  it('matches a naive DFT', () => {
    const input = Array.from({ length: 64 }, (_, index) => Math.sin(index * 0.7) + 0.3 * Math.cos(index * 2.1) + (index % 5) * 0.1);
    const re = Float64Array.from(input);
    const im = new Float64Array(64);
    new FFT(64).forward(re, im);
    const expected = naiveDft(input);
    for (let k = 0; k < 64; k++) {
      expect(re[k]).toBeCloseTo(expected.re[k]!, 9);
      expect(im[k]).toBeCloseTo(expected.im[k]!, 9);
    }
  });

  it('inverts its own forward transform', () => {
    const input = Float64Array.from({ length: 256 }, (_, index) => Math.sin(index * 0.05) * (index % 7));
    const re = input.slice();
    const im = new Float64Array(256);
    const fft = new FFT(256);
    fft.forward(re, im);
    fft.inverse(re, im);
    for (let index = 0; index < 256; index++) {
      expect(re[index]).toBeCloseTo(input[index]!, 9);
      expect(im[index]).toBeCloseTo(0, 9);
    }
  });

  it('reads a full-scale sine on a bin centre as 0 dB', () => {
    const size = 1024;
    const window = hann(size);
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    for (let index = 0; index < size; index++) re[index] = Math.sin((2 * Math.PI * 64 * index) / size) * window[index]!;
    new FFT(size).forward(re, im);
    expect(magnitudeToDb(re[64]!, im[64]!, sum(window))).toBeCloseTo(0, 6);
  });
});

describe('hann', () => {
  it('adds up to a constant at 75% overlap', () => {
    const size = 512;
    const window = hann(size);
    const hop = size / 4;
    for (let offset = 0; offset < hop; offset++) {
      let total = 0;
      for (let shift = 0; shift < size; shift += hop) total += window[(offset + shift) % size]!;
      expect(total).toBeCloseTo(2, 5);
    }
  });
});
