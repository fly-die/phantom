import { describe, expect, it } from 'vitest';
import { frameCount, istft, spectrogram, stft } from './stft';

function sine(hz: number, sampleRate: number, length: number, amplitude = 1): Float32Array {
  return Float32Array.from({ length }, (_, index) => amplitude * Math.sin((2 * Math.PI * hz * index) / sampleRate));
}

describe('stft', () => {
  it('counts frames that fit the signal', () => {
    expect(frameCount(1024, 1024, 256)).toBe(1);
    expect(frameCount(2048, 1024, 256)).toBe(5);
    expect(frameCount(10, 1024, 256)).toBe(1);
  });

  it('round-trips through the inverse away from the edges', () => {
    const signal = Float32Array.from({ length: 8192 }, (_, index) => Math.sin(index * 0.031) + 0.5 * Math.sin(index * 0.27));
    const back = istft(stft(signal, 512, 128), signal.length);
    for (let index = 512; index < 7000; index += 37) expect(back[index]).toBeCloseTo(signal[index]!, 4);
  });

  it('finds a sine in the right bin at the right level', () => {
    const sampleRate = 44_100;
    const size = 2048;
    const hz = (sampleRate / size) * 100;
    const result = spectrogram(sine(hz, sampleRate, 8192, 0.5), sampleRate, size, 512);
    const frame = result.db.subarray(result.bins, result.bins * 2);
    let peak = 0;
    for (let bin = 1; bin < result.bins; bin++) if (frame[bin]! > frame[peak]!) peak = bin;
    expect(peak).toBe(100);
    expect(frame[peak]).toBeCloseTo(20 * Math.log10(0.5), 3);
  });
});
