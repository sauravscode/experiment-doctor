import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import {
  classifyFile,
  classifySpecifier,
  importSpecifiers,
  parseFile,
  parseSource,
  scriptKindFor,
} from '../../src/scan/parse.js';
import type { SdkKind } from '../../src/scan/types.js';

const tempRoots: string[] = [];

function tempFile(name: string, content: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'expdoctor-parse-'));
  tempRoots.push(root);
  const abs = path.join(root, name);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, content);
  return abs;
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

/** parseDiagnostics is internal to the TypeScript parser and absent from the public typings. */
function diagnostics(sf: ts.SourceFile): readonly unknown[] {
  return (sf as unknown as { parseDiagnostics: readonly unknown[] }).parseDiagnostics;
}

describe('scriptKindFor', () => {
  it('maps all six source extensions', () => {
    expect(scriptKindFor('a.ts')).toBe(ts.ScriptKind.TS);
    expect(scriptKindFor('a.tsx')).toBe(ts.ScriptKind.TSX);
    expect(scriptKindFor('a.js')).toBe(ts.ScriptKind.JS);
    expect(scriptKindFor('a.mjs')).toBe(ts.ScriptKind.JS);
    expect(scriptKindFor('a.cjs')).toBe(ts.ScriptKind.JS);
    expect(scriptKindFor('a.jsx')).toBe(ts.ScriptKind.JSX);
  });
});

describe('parseSource', () => {
  it('parses .ts with the standard language variant', () => {
    expect(parseSource('a.ts', 'export {};').languageVariant).toBe(ts.LanguageVariant.Standard);
  });

  it('parses .js, .mjs and .cjs as JavaScript, which permits JSX', () => {
    for (const name of ['a.js', 'a.mjs', 'a.cjs']) {
      const sf = parseSource(name, 'export const el = <div />;');
      expect(sf.languageVariant).toBe(ts.LanguageVariant.JSX);
      expect(diagnostics(sf)).toHaveLength(0);
    }
  });

  it('parses .tsx and .jsx with the JSX language variant', () => {
    expect(parseSource('a.tsx', 'export const el = <div />;').languageVariant).toBe(
      ts.LanguageVariant.JSX,
    );
    expect(parseSource('a.jsx', 'export const el = <div />;').languageVariant).toBe(
      ts.LanguageVariant.JSX,
    );
  });

  it('parses JSX in a .tsx file without diagnostics', () => {
    const sf = parseSource('view.tsx', 'export const el = <div>hello</div>;');
    expect(sf.languageVariant).toBe(ts.LanguageVariant.JSX);
    expect(diagnostics(sf)).toHaveLength(0);
  });

  it('still returns a SourceFile for files with syntax errors', () => {
    const sf = parseSource('broken.ts', 'const = ;');
    expect(sf.text).toBe('const = ;');
    expect(diagnostics(sf).length).toBeGreaterThan(0);
  });
});

describe('parseFile', () => {
  it('reads a file from disk and applies the extension-based script kind', () => {
    const file = tempFile('lib.mjs', 'export const answer = 42;');
    const sf = parseFile(file);
    expect(sf.languageVariant).toBe(ts.LanguageVariant.JSX);
    expect(diagnostics(sf)).toHaveLength(0);
    expect(sf.text).toBe('export const answer = 42;');
  });

  it('parses a .tsx file from disk as JSX', () => {
    const file = tempFile('view.tsx', 'export const el = <span />;');
    expect(parseFile(file).languageVariant).toBe(ts.LanguageVariant.JSX);
  });
});

describe('importSpecifiers', () => {
  function specs(source: string, fileName = 'test.ts'): string[] {
    return importSpecifiers(parseSource(fileName, source));
  }

  it('collects static imports including type-only imports', () => {
    expect(specs("import a from '@flagsmith/nodejs'; import type { T } from 'foo';")).toEqual([
      '@flagsmith/nodejs',
      'foo',
    ]);
  });

  it('collects every kind of re-export', () => {
    expect(specs("export * from 'a'; export { b } from 'c'; export type { d } from 'e';")).toEqual([
      'a',
      'c',
      'e',
    ]);
  });

  it('collects import-equals require', () => {
    expect(specs("import x = require('pkg');")).toEqual(['pkg']);
  });

  it('collects require() calls anywhere in the tree', () => {
    expect(specs("const a = require('x'); function f() { return require('y'); }")).toEqual([
      'x',
      'y',
    ]);
  });

  it('collects dynamic import() calls', () => {
    expect(specs("const a = import('dyn');")).toEqual(['dyn']);
  });

  it('collects no-substitution template literal specifiers', () => {
    expect(specs('const a = require(`tpl`); const b = import(`dyn2`);')).toEqual(['tpl', 'dyn2']);
  });

  it('ignores substitution templates and non-literal arguments', () => {
    expect(
      specs('const a = require(`tpl-${name}`); const b = import(name); const c = require();'),
    ).toEqual([]);
  });
});

describe('classifySpecifier', () => {
  it('classifies the node SDK packages', () => {
    expect(classifySpecifier('@flagsmith/nodejs')).toBe('node');
    expect(classifySpecifier('flagsmith-nodejs')).toBe('node');
  });

  it('classifies the react SDK packages', () => {
    expect(classifySpecifier('@flagsmith/flagsmith/react')).toBe('react');
    expect(classifySpecifier('flagsmith/react')).toBe('react');
  });

  it('classifies the core and isomorphic JS SDK packages', () => {
    expect(classifySpecifier('@flagsmith/flagsmith')).toBe('js');
    expect(classifySpecifier('flagsmith')).toBe('js');
    expect(classifySpecifier('@flagsmith/flagsmith/isomorphic')).toBe('js');
    expect(classifySpecifier('flagsmith/isomorphic')).toBe('js');
  });

  it('leaves every other specifier unknown', () => {
    expect(classifySpecifier('lodash')).toBe('unknown');
    expect(classifySpecifier('@flagsmith/flagsmith/some-other-subpath')).toBe('unknown');
    expect(classifySpecifier('@flagsmith/flagsmithreact')).toBe('unknown');
  });
});

describe('classifyFile', () => {
  function classify(source: string, fileName = 'test.ts'): SdkKind {
    return classifyFile(parseSource(fileName, source));
  }

  it('classifies an ESM node import', () => {
    expect(classify("import f from '@flagsmith/nodejs';")).toBe('node');
  });

  it('classifies a require() call', () => {
    expect(classify("const f = require('@flagsmith/nodejs');")).toBe('node');
  });

  it('classifies a dynamic import() call', () => {
    expect(classify("const f = import('@flagsmith/flagsmith');")).toBe('js');
  });

  it('counts type-only imports', () => {
    expect(classify("import type { F } from '@flagsmith/nodejs';")).toBe('node');
  });

  it('classifies an import-equals require', () => {
    expect(classify("import f = require('@flagsmith/nodejs');")).toBe('node');
  });

  it('classifies a re-export', () => {
    expect(classify("export * from '@flagsmith/flagsmith';")).toBe('js');
  });

  it('prefers node over js', () => {
    expect(
      classify("import a from '@flagsmith/flagsmith'; import b from '@flagsmith/nodejs';"),
    ).toBe('node');
  });

  it('prefers react over js', () => {
    expect(classify("import a from '@flagsmith/flagsmith'; import b from 'flagsmith/react';")).toBe(
      'react',
    );
  });

  it('prefers node over react', () => {
    expect(
      classify("import a from 'flagsmith/react'; import b from '@flagsmith/nodejs';"),
    ).toBe('node');
  });

  it('returns unknown for unrelated imports', () => {
    expect(classify("import a from 'lodash';")).toBe('unknown');
  });

  it('returns unknown for other flagsmith subpaths', () => {
    expect(classify("import a from '@flagsmith/flagsmith/some-other-subpath';")).toBe('unknown');
  });
});
