import { readFileSync } from 'node:fs';
import ts from 'typescript';
import type { SdkKind } from './types.js';

/** Map a file extension to the TypeScript parser's ScriptKind. */
export function scriptKindFor(fileName: string): ts.ScriptKind {
  if (fileName.endsWith('.tsx')) {
    return ts.ScriptKind.TSX;
  }
  if (fileName.endsWith('.ts')) {
    return ts.ScriptKind.TS;
  }
  if (fileName.endsWith('.jsx')) {
    return ts.ScriptKind.JSX;
  }
  // .js, .mjs and .cjs are parsed as JavaScript; any other extension falls
  // back to JavaScript too (the parser is error-tolerant either way).
  return ts.ScriptKind.JS;
}

/** Parse source text into a SourceFile. Never throws on syntax errors. */
export function parseSource(fileName: string, text: string): ts.SourceFile {
  return ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, scriptKindFor(fileName));
}

/** Read a file and parse it. Never throws on syntax errors. */
export function parseFile(absPath: string): ts.SourceFile {
  return parseSource(absPath, readFileSync(absPath, 'utf8'));
}

/** The text of a string literal or no-substitution template literal, else null. */
function literalText(node: ts.Node | undefined): string | null {
  if (node === undefined) {
    return null;
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  return null;
}

/**
 * Extract every module specifier in a file: static imports (including
 * `import type`), re-exports, `import x = require('m')`, `require('m')`
 * calls and dynamic `import('m')` calls with a literal argument.
 *
 * `require` and `import()` may be nested inside functions, so the whole tree
 * is walked.
 */
export function importSpecifiers(sf: ts.SourceFile): string[] {
  const specifiers: string[] = [];

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      const spec = literalText(node.moduleSpecifier);
      if (spec !== null) {
        specifiers.push(spec);
      }
      // An import clause cannot contain further import expressions.
      return;
    }

    if (ts.isExportDeclaration(node)) {
      const spec = literalText(node.moduleSpecifier);
      if (spec !== null) {
        specifiers.push(spec);
      }
      // An export clause cannot contain further import expressions.
      return;
    }

    if (ts.isImportEqualsDeclaration(node)) {
      const ref = node.moduleReference;
      if (ts.isExternalModuleReference(ref)) {
        const spec = literalText(ref.expression);
        if (spec !== null) {
          specifiers.push(spec);
        }
      }
      return;
    }

    if (ts.isCallExpression(node)) {
      if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
        const spec = literalText(node.arguments[0]);
        if (spec !== null) {
          specifiers.push(spec);
        }
      } else if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const spec = literalText(node.arguments[0]);
        if (spec !== null) {
          specifiers.push(spec);
        }
      }
      // Call arguments may themselves contain require() or import().
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
  return specifiers;
}

/** Classify a single module specifier, exact string match only. */
export function classifySpecifier(spec: string): SdkKind {
  switch (spec) {
    case '@flagsmith/nodejs':
    case 'flagsmith-nodejs':
      return 'node';
    case '@flagsmith/flagsmith/react':
    case 'flagsmith/react':
      return 'react';
    case '@flagsmith/flagsmith':
    case 'flagsmith':
    case '@flagsmith/flagsmith/isomorphic':
    case 'flagsmith/isomorphic':
      return 'js';
    default:
      return 'unknown';
  }
}

const SDK_RANK: Record<SdkKind, number> = {
  node: 3,
  react: 2,
  js: 1,
  unknown: 0,
};

/** Classify a file from all of its import specifiers (priority node > react > js). */
export function classifyFile(sf: ts.SourceFile): SdkKind {
  let best: SdkKind = 'unknown';
  for (const spec of importSpecifiers(sf)) {
    const kind = classifySpecifier(spec);
    if (SDK_RANK[kind] > SDK_RANK[best]) {
      best = kind;
    }
  }
  return best;
}
