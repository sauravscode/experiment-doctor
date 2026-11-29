import { describe, expect, it } from 'vitest';
import { redact } from '../../src/report/redact.js';

describe('redact', () => {
  it('replaces secrets of length 4 or more with ***', () => {
    expect(redact('key=abcd here', ['abcd'])).toBe('key=*** here');
    expect(redact('key=short here', ['short'])).toBe('key=*** here');
  });

  it('ignores secrets shorter than 4 characters', () => {
    expect(redact('abc', ['abc'])).toBe('abc');
  });

  it('ignores undefined secrets', () => {
    expect(redact('nothing to hide', [undefined])).toBe('nothing to hide');
  });

  it('replaces every occurrence and multiple secrets', () => {
    expect(
      redact('a=supersecret123 b=anothersecret456', ['supersecret123', 'anothersecret456']),
    ).toBe('a=*** b=***');
  });

  it('treats secrets literally, never as regex', () => {
    const secret = 'a.b.c.d.e';
    expect(redact(`x${secret}y ${secret}`, [secret])).toBe('x***y ***');
    // A regex `a.b.c.d.e` would match this, but literal split/join must not.
    expect(redact('axbxcxdxe', [secret])).toBe('axbxcxdxe');
  });
});
