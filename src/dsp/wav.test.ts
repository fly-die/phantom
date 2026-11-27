import { describe, expect, it } from 'vitest';
import { encodeWav } from './wav';

describe('encodeWav', () => {
  const buffer = encodeWav(Float32Array.from([0, 1, -1, 0.5, 2]), 44_100);
  const view = new DataView(buffer);
  const text = (offset: number): string => String.fromCharCode(...new Uint8Array(buffer, offset, 4));

  it('writes a RIFF header for mono 16-bit PCM', () => {
    expect(text(0)).toBe('RIFF');
    expect(text(8)).toBe('WAVE');
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(44_100);
    expect(view.getUint16(34, true)).toBe(16);
    expect(text(36)).toBe('data');
    expect(view.getUint32(40, true)).toBe(10);
    expect(buffer.byteLength).toBe(54);
  });

  it('scales and clamps the samples', () => {
    expect([0, 1, 2, 3, 4].map((index) => view.getInt16(44 + index * 2, true))).toEqual([0, 32767, -32768, 16384, 32767]);
  });
});
