import { describe, expect, it } from 'vitest';
import { MAX_BINS, poolBins, shade, type WaterfallLook } from './waterfall';

const look: WaterfallLook = {
  floor: -90,
  ceiling: -10,
  scale: 'log',
  colormap: 'ink',
  paper: [240, 240, 240],
  ink: [20, 20, 20],
  slate: [60, 80, 100],
};

describe('poolBins', () => {
  it('leaves small frames alone', () => {
    const frame = new Float32Array(1024);
    expect(poolBins(frame)).toBe(frame);
  });

  it('keeps the loudest bin of each group', () => {
    const frame = new Float32Array(MAX_BINS * 2).fill(-100);
    frame[11] = -3;
    const pooled = poolBins(frame);
    expect(pooled.length).toBe(MAX_BINS);
    expect(pooled[5]).toBe(-3);
    expect(pooled[6]).toBe(-100);
  });
});

describe('shade', () => {
  it('paints quiet as paper and loud as ink', () => {
    expect(shade(-200, look)).toEqual([240, 240, 240]);
    expect(shade(0, look)).toEqual([20, 20, 20]);
  });

  it('passes through slate halfway on the slate map', () => {
    expect(shade(-50, { ...look, colormap: 'slate' })).toEqual([60, 80, 100]);
  });
});
