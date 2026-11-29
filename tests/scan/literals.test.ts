import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { resolveString, topLevelConsts } from '../../src/scan/literals.js';
import { parseSource } from '../../src/scan/parse.js';

function consts(source: string): Map<string, string> {
  return topLevelConsts(parseSource('test.ts', source));
}

function expr(source: string): ts.Expression {
  const sf = parseSource('test.ts', source);
  const statement = sf.statements[0];
  if (statement === undefined || !ts.isExpressionStatement(statement)) {
    throw new Error(`not a single expression statement: ${source}`);
  }
  return statement.expression;
}

describe('topLevelConsts', () => {
  it('collects top-level const declarations initialised with string or template literals', () => {
    expect(consts("const A = 'x'; const B = `y`;")).toEqual(
      new Map([
        ['A', 'x'],
        ['B', 'y'],
      ]),
    );
  });

  it('collects export const and multiple declarations in one statement', () => {
    expect(consts("export const A = 'x', B = 'y';")).toEqual(
      new Map([
        ['A', 'x'],
        ['B', 'y'],
      ]),
    );
  });

  it('unwraps parentheses, as const, satisfies and type assertions', () => {
    const map = consts(
      "export const A = 'x' as const; const B = ('y'); const C = 'z' satisfies string; const D = <string>'w';",
    );
    expect(map.get('A')).toBe('x');
    expect(map.get('B')).toBe('y');
    expect(map.get('C')).toBe('z');
    expect(map.get('D')).toBe('w');
  });

  it('resolves a type-annotated const with a literal initializer', () => {
    expect(consts("const A: string = 'x';").get('A')).toBe('x');
  });

  it('ignores let and var', () => {
    expect(consts("let A = 'x'; var B = 'y';").size).toBe(0);
  });

  it('ignores non-string initializers and substitution templates', () => {
    const map = consts(
      'const A = 1; const B = `x-${name}`; const C = name; const D = "a" + "b"; const E = ["x"];',
    );
    expect(map.size).toBe(0);
  });

  it('ignores consts nested inside functions and blocks', () => {
    expect(consts("function f() { const A = 'x'; } { const B = 'y'; }").size).toBe(0);
  });

  it('ignores destructuring bindings', () => {
    expect(consts("const { A } = obj; const [B] = arr;").size).toBe(0);
  });
});

describe('resolveString', () => {
  const map = new Map([['EVENT', 'signup_completed']]);

  it('returns null for undefined', () => {
    expect(resolveString(undefined, map)).toBeNull();
  });

  it('resolves string and no-substitution template literals', () => {
    expect(resolveString(expr("'x'"), map)).toBe('x');
    expect(resolveString(expr('`y`'), map)).toBe('y');
  });

  it('resolves a same-file top-level const identifier', () => {
    expect(resolveString(expr('EVENT'), map)).toBe('signup_completed');
  });

  it('returns null for identifiers not in the const map', () => {
    expect(resolveString(expr('EVENT'), new Map())).toBeNull();
    expect(resolveString(expr('unknownName'), map)).toBeNull();
  });

  it('returns null for substitution templates, concatenation, property accesses and calls', () => {
    expect(resolveString(expr('`x-${name}`'), map)).toBeNull();
    expect(resolveString(expr("'a' + 'b'"), map)).toBeNull();
    expect(resolveString(expr('obj.name'), map)).toBeNull();
    expect(resolveString(expr('f()'), map)).toBeNull();
  });

  it('unwraps parentheses and assertion wrappers around literals', () => {
    expect(resolveString(expr("('x')"), map)).toBe('x');
    expect(resolveString(expr("'x' as const"), map)).toBe('x');
    expect(resolveString(expr("'x' satisfies string"), map)).toBe('x');
    expect(resolveString(expr("<string>'x'"), map)).toBe('x');
  });
});
