import { describe, expect, it } from 'vitest';
import { levenshtein } from '../../src/rules/levenshtein.js';

describe('levenshtein', () => {
  it('returns 0 for equal strings', () => {
    expect(levenshtein('signup', 'signup')).toBe(0);
  });

  it('returns the length difference for an empty string', () => {
    expect(levenshtein('', 'abc')).toBe(3);
    expect(levenshtein('abc', '')).toBe(3);
  });

  it('computes the classic kitten/sitting distance', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
  });

  it('computes the near-match used by ED206', () => {
    // signup_completed -> signupCompleted differs only by case of one letter
    // and the separator characters: s i g n u p _ c o m p l e t e d
    //                         s i g n u p C o m p l e t e d
    // positions 6 and 7 differ => distance 2.
    expect(levenshtein('signup_completed', 'signupCompleted')).toBe(2);
  });
});
