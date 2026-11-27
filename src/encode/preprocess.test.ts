import { describe, expect, it } from 'vitest';
import { inkFromRgba, preprocess } from './preprocess';

const greys = Float32Array.from([0, 0.25, 0.5, 0.75, 1]);

describe('preprocess', () => {
  it('leaves the picture alone with neutral settings', () => {
    expect([...preprocess(greys, { contrast: 1, gamma: 1, threshold: null, invert: false })]).toEqual([...greys]);
  });

  it('inverts', () => {
    expect([...preprocess(greys, { contrast: 1, gamma: 1, threshold: null, invert: true })]).toEqual([1, 0.75, 0.5, 0.25, 0]);
  });

  it('stretches contrast around mid grey and clamps', () => {
    const result = preprocess(greys, { contrast: 2, gamma: 1, threshold: null, invert: false });
    expect([...result]).toEqual([0, 0, 0.5, 1, 1]);
  });

  it('cuts to on and off at the threshold', () => {
    const result = preprocess(greys, { contrast: 1, gamma: 1, threshold: 0.5, invert: false });
    expect([...result]).toEqual([0, 0, 1, 1, 1]);
  });

  it('applies gamma after contrast', () => {
    const result = preprocess(Float32Array.from([0.5]), { contrast: 1, gamma: 2, threshold: null, invert: false });
    expect(result[0]).toBeCloseTo(0.25);
  });
});

describe('inkFromRgba', () => {
  it('reads black as loud, white and transparent as silent', () => {
    const data = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 0]);
    const ink = inkFromRgba(data);
    expect(ink[0]).toBeCloseTo(1);
    expect(ink[1]).toBeCloseTo(0);
    expect(ink[2]).toBeCloseTo(0);
  });
});
