import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../src/simulate/prng.js';

describe('mulberry32', () => {
  it('returns the same sequence for the same seed', () => {
    const first = mulberry32(42);
    const second = mulberry32(42);
    expect([first(), first(), first(), first(), first()]).toEqual([
      second(),
      second(),
      second(),
      second(),
      second(),
    ]);
  });

  it('returns different sequences for different seeds', () => {
    const first = mulberry32(1);
    const second = mulberry32(2);
    expect([first(), first(), first(), first()]).not.toEqual([
      second(),
      second(),
      second(),
      second(),
    ]);
  });

  it('always returns values in [0, 1)', () => {
    const rng = mulberry32(1234);
    for (let i = 0; i < 10_000; i += 1) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('has the known first value for seed 42', () => {
    const rng = mulberry32(42);
    // Computed from the mulberry32 algorithm (seed 42, first draw).
    expect(rng()).toBeCloseTo(0.6011037519201636, 10);
  });
});
