import { describe, expect, it } from 'vitest';
import { FrameRing } from './ring';

function frame(value: number, bins = 4): Float32Array {
  return new Float32Array(bins).fill(value);
}

describe('FrameRing', () => {
  it('hands over frames in the order they were written', () => {
    const ring = new FrameRing(new SharedArrayBuffer(FrameRing.byteLength(4, 8)), 4, 8);
    ring.write(frame(1));
    ring.write(frame(2));
    const seen: number[] = [];
    const { next, dropped } = ring.read(0, (f) => seen.push(f[0]!));
    expect(seen).toEqual([1, 2]);
    expect(next).toBe(2);
    expect(dropped).toBe(0);
  });

  it('continues where the last read stopped', () => {
    const ring = new FrameRing(new ArrayBuffer(FrameRing.byteLength(4, 8)), 4, 8);
    ring.write(frame(1));
    let position = ring.read(0, () => undefined).next;
    ring.write(frame(2));
    const seen: number[] = [];
    position = ring.read(position, (f) => seen.push(f[0]!)).next;
    expect(seen).toEqual([2]);
    expect(position).toBe(2);
  });

  it('counts frames lost when the reader falls a whole ring behind', () => {
    const ring = new FrameRing(new ArrayBuffer(FrameRing.byteLength(4, 4)), 4, 4);
    for (let value = 0; value < 10; value++) ring.write(frame(value));
    const seen: number[] = [];
    const { dropped } = ring.read(0, (f) => seen.push(f[0]!));
    expect(seen).toEqual([7, 8, 9]);
    expect(dropped).toBe(7);
  });

  it('refuses a buffer that is too small', () => {
    expect(() => new FrameRing(new ArrayBuffer(16), 4, 4)).toThrow(RangeError);
  });
});
