import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  exitCodeFor,
  loadConfigFile,
  resolveConfig,
} from '../src/config.js';
import type { Finding } from '../src/rules/types.js';

function makeTempDir(): string {
  return mkdtempSync(join(tmpdir(), 'expdoctor-config-'));
}

function writeConfig(dir: string, content: string): string {
  const path = join(dir, '.expdoctor.json');
  writeFileSync(path, content, 'utf8');
  return path;
}

function finding(severity: Finding['severity'], ruleId = 'ED999'): Finding {
  return { ruleId, severity, title: 'T', message: 'M', fix: 'F' };
}

describe('loadConfigFile', () => {
  it('loads a valid config file', () => {
    const dir = makeTempDir();
    const path = writeConfig(dir, JSON.stringify({ ignore: ['**/dist/**'], rules: { ED104: 'warning', ED106: 'off' } }));

    const config = loadConfigFile(path);
    expect(config.ignore).toEqual(['**/dist/**']);
    expect(config.rules).toEqual({ ED104: 'warning', ED106: 'off' });
  });

  it('rejects an unknown top-level key', () => {
    const dir = makeTempDir();
    const path = writeConfig(dir, JSON.stringify({ unknown: true }));

    expect(() => loadConfigFile(path)).toThrowError(ConfigError);
    try {
      loadConfigFile(path);
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as Error).message).toContain('unknown key "unknown"');
      expect((err as Error).message).toContain(path);
    }
  });

  it('rejects an unknown rule id', () => {
    const dir = makeTempDir();
    const path = writeConfig(dir, JSON.stringify({ rules: { ED999: 'error' } }));

    try {
      loadConfigFile(path);
      throw new Error('expected loadConfigFile to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as Error).message).toContain('unknown rule id "ED999"');
    }
  });

  it('rejects an invalid severity value', () => {
    const dir = makeTempDir();
    const path = writeConfig(dir, JSON.stringify({ rules: { ED104: 'banana' } }));

    expect(() => loadConfigFile(path)).toThrowError(ConfigError);
  });

  it('rejects invalid JSON', () => {
    const dir = makeTempDir();
    const path = writeConfig(dir, '{ not json');

    try {
      loadConfigFile(path);
      throw new Error('expected loadConfigFile to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as Error).message).toContain(path);
    }
  });

  it('rejects a non-object root', () => {
    const dir = makeTempDir();
    const path = writeConfig(dir, JSON.stringify([1, 2, 3]));
    expect(() => loadConfigFile(path)).toThrowError(ConfigError);
  });
});

describe('resolveConfig', () => {
  it('uses defaults when no config or options are supplied', () => {
    const dir = makeTempDir();
    const config = resolveConfig(dir, {}, {});

    expect(config.root).toBe(dir);
    expect(config.displayRoot).toBe(dir);
    expect(config.format).toBe('text');
    expect(config.failOn).toBe('error');
    expect(config.ignore).toEqual([]);
    expect(config.rules).toEqual({});
    expect(config.apiUrl).toBeUndefined();
    expect(config.apiKey).toBeUndefined();
    expect(config.environmentKey).toBeUndefined();
  });

  it('reads a default .expdoctor.json from the root', () => {
    const dir = makeTempDir();
    writeConfig(dir, JSON.stringify({ ignore: ['**/dist/**'], rules: { ED104: 'off' } }));

    const config = resolveConfig(dir, {}, {});
    expect(config.ignore).toEqual(['**/dist/**']);
    expect(config.rules).toEqual({ ED104: 'off' });
  });

  it('merges config-file ignore before CLI ignore', () => {
    const dir = makeTempDir();
    writeConfig(dir, JSON.stringify({ ignore: ['**/dist/**'] }));

    const config = resolveConfig(dir, { ignore: ['**/build/**', 'coverage'] }, {});
    expect(config.ignore).toEqual(['**/dist/**', '**/build/**', 'coverage']);
  });

  it('throws when --config points at a missing file', () => {
    const dir = makeTempDir();
    const missing = join(dir, 'nope.json');
    expect(() => resolveConfig(dir, { config: missing }, {})).toThrowError(ConfigError);
  });

  it('lets flags override env vars', () => {
    const config = resolveConfig('.', { apiUrl: 'http://flag' }, { FLAGSMITH_API_URL: 'http://env' });
    expect(config.apiUrl).toBe('http://flag');
  });

  it('uses env vars when no flag is supplied', () => {
    const config = resolveConfig('.', {}, { FLAGSMITH_API_URL: 'http://env' });
    expect(config.apiUrl).toBe('http://env');
  });

  it('treats empty string flags and env vars as unset', () => {
    const config = resolveConfig('.', { apiUrl: '' }, { FLAGSMITH_API_URL: 'http://env' });
    expect(config.apiUrl).toBe('http://env');

    const noEnv = resolveConfig('.', {}, { FLAGSMITH_API_URL: '' });
    expect(noEnv.apiUrl).toBeUndefined();
  });

  it('normalises displayRoot to POSIX slashes', () => {
    const config = resolveConfig('examples\\broken-shop', {}, {});
    expect(config.displayRoot).toBe('examples/broken-shop');
  });

  it('rejects invalid format and fail-on values', () => {
    expect(() => resolveConfig('.', { format: 'xml' }, {})).toThrowError(/format/);
    expect(() => resolveConfig('.', { failOn: 'always' }, {})).toThrowError(/fail-on/);
  });

  it('never includes the API key in error messages', () => {
    const secret = 'supersecretapikey123';
    try {
      resolveConfig('.', { format: 'xml', apiKey: secret }, {});
      throw new Error('expected resolveConfig to throw');
    } catch (err) {
      expect((err as Error).message).not.toContain(secret);
    }
  });
});

describe('exitCodeFor', () => {
  it('returns 1 for error findings at the error level', () => {
    expect(exitCodeFor([finding('error')], 'error')).toBe(1);
  });

  it('returns 0 when only warnings exist at the error level', () => {
    expect(exitCodeFor([finding('warning')], 'error')).toBe(0);
  });

  it('returns 1 for warnings at the warning level', () => {
    expect(exitCodeFor([finding('warning')], 'warning')).toBe(1);
  });

  it('returns 0 for info at the warning level', () => {
    expect(exitCodeFor([finding('info')], 'warning')).toBe(0);
  });

  it('always returns 0 for never', () => {
    expect(exitCodeFor([finding('error')], 'never')).toBe(0);
  });
});
