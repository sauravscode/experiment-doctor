import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { discoverFiles, MAX_FILE_BYTES } from '../../src/scan/files.js';

const tempRoots: string[] = [];

/** Build a small directory tree in a fresh temp dir and remember it for cleanup. */
function makeTempTree(files: Record<string, string | Buffer>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'expdoctor-files-'));
  tempRoots.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
  return root;
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('discoverFiles', () => {
  it('discovers the six JS/TS extensions and package.json files, sorted', async () => {
    const root = makeTempTree({
      'app/index.ts': 'export {};',
      'app/view.tsx': 'export const View = () => null;',
      'lib/a.js': 'module.exports = 1;',
      'lib/b.js': 'module.exports = 1;',
      'lib/b.jsx': 'const b = <div />;',
      'lib/c.mjs': 'export const c = 1;',
      'lib/d.cjs': 'module.exports = 1;',
      'package.json': '{}',
      'sub/package.json': '{}',
    });

    const files = await discoverFiles(root, []);

    expect(files).toEqual([
      'app/index.ts',
      'app/view.tsx',
      'lib/a.js',
      'lib/b.js',
      'lib/b.jsx',
      'lib/c.mjs',
      'lib/d.cjs',
      'package.json',
      'sub/package.json',
    ]);
  });

  it('excludes default ignores and user globs', async () => {
    const root = makeTempTree({
      'src/keep.ts': 'export {};',
      'node_modules/x/index.js': 'ignored',
      'dist/out.js': 'ignored',
      'a/build/gen.js': 'ignored',
      'legacy/old.js': 'ignored',
      'keep/package.json': '{}',
    });

    const files = await discoverFiles(root, ['legacy/**']);

    expect(files).toEqual(['keep/package.json', 'src/keep.ts']);
  });

  it('excludes declaration files', async () => {
    const root = makeTempTree({
      'src/app.ts': 'export {};',
      'src/types.d.ts': 'export type X = 1;',
    });

    const files = await discoverFiles(root, []);

    expect(files).toEqual(['src/app.ts']);
  });

  it('skips files larger than 1 MiB and reports them', async () => {
    const root = makeTempTree({
      'src/ok.ts': 'export {};',
      'src/big.js': Buffer.alloc(MAX_FILE_BYTES + 1, 'a'),
      'package.json': '{}',
    });
    const skipped: Array<[string, string]> = [];

    const files = await discoverFiles(root, [], {
      onSkip: (file, reason) => skipped.push([file, reason]),
    });

    expect(files).toEqual(['package.json', 'src/ok.ts']);
    expect(skipped).toEqual([['src/big.js', 'larger than 1 MiB']]);
  });

  it('throws when the root does not exist', async () => {
    const missing = path.join(tmpdir(), `expdoctor-missing-${Date.now()}`);
    await expect(discoverFiles(missing, [])).rejects.toThrow(missing);
  });

  it('throws when the root is a file', async () => {
    const root = makeTempTree({ 'file.txt': 'x' });
    const file = path.join(root, 'file.txt');
    await expect(discoverFiles(file, [])).rejects.toThrow(file);
  });
});
