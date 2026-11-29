import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Dependency } from './types.js';

/** The only npm package names this doctor checks for Experimentation SDK usage. */
export const FLAGSMITH_PACKAGES: readonly string[] = [
  '@flagsmith/flagsmith',
  'flagsmith',
  '@flagsmith/nodejs',
  'flagsmith-nodejs',
];

/** package.json dependency fields, checked in this order. */
export const DEPENDENCY_FIELDS: readonly string[] = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Index of the first `{` at or after `fromCol` that is outside a JSON string, or -1. */
function indexOfBrace(line: string, fromCol: number): number {
  let inString = false;
  let escaped = false;
  for (let i = fromCol; i < line.length; i++) {
    const ch = line[i]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inString) {
      if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      return i;
    }
  }
  return -1;
}

/**
 * Given the line/column of an opening `{`, returns the 0-based line index of
 * the matching `}`, ignoring braces inside JSON strings.
 */
function closeBraceLine(lines: string[], startLine: number, openCol: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let li = startLine; li < lines.length; li++) {
    const line = lines[li]!;
    const from = li === startLine ? openCol : 0;
    for (let ci = from; ci < line.length; ci++) {
      const ch = line[ci]!;
      if (escaped) {
        escaped = false;
        continue;
      }
      if (inString) {
        if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          return li;
        }
      }
    }
  }
  return lines.length - 1;
}

interface LineSpan {
  /** 0-based line index of the field object's opening brace. */
  start: number;
  /** 0-based line index of the field object's closing brace. */
  end: number;
}

/**
 * Locates the `{...}` span of a JSON object field. The field name is matched by
 * its quoted form followed by a colon; the opening brace may be on the same
 * line (the common case) or a later line.
 */
function findFieldObjectSpan(lines: string[], fieldName: string): LineSpan | null {
  const keyRe = new RegExp(`"${escapeRegExp(fieldName)}"\\s*:`);
  let keyLine = -1;
  let colonPos = 0;
  for (let i = 0; i < lines.length; i++) {
    const match = keyRe.exec(lines[i]!);
    if (match !== null && match.index !== undefined) {
      keyLine = i;
      colonPos = match.index + match[0]!.length;
      break;
    }
  }
  if (keyLine === -1) {
    return null;
  }

  for (let li = keyLine; li < lines.length; li++) {
    const fromCol = li === keyLine ? colonPos : 0;
    const braceCol = indexOfBrace(lines[li]!, fromCol);
    if (braceCol !== -1) {
      return { start: li, end: closeBraceLine(lines, li, braceCol) };
    }
  }
  return null;
}

/** 0-based line index of the first package key inside the field's object span, or -1. */
function packageLineInSpan(lines: string[], span: LineSpan, packageName: string): number {
  const re = new RegExp(`"${escapeRegExp(packageName)}"\\s*:`);
  for (let li = span.start; li <= span.end; li++) {
    if (re.test(lines[li]!)) {
      return li;
    }
  }
  return -1;
}

/** 0-based line index of the first package key anywhere in the file, or -1. */
function packageLineAnywhere(lines: string[], packageName: string): number {
  const re = new RegExp(`"${escapeRegExp(packageName)}"\\s*:`);
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i]!)) {
      return i;
    }
  }
  return -1;
}

function findDependencyLine(lines: string[], fieldName: string, packageName: string): number {
  const span = findFieldObjectSpan(lines, fieldName);
  if (span !== null) {
    const inSpan = packageLineInSpan(lines, span, packageName);
    if (inSpan !== -1) {
      return inSpan + 1;
    }
  }
  const anywhere = packageLineAnywhere(lines, packageName);
  if (anywhere !== -1) {
    return anywhere + 1;
  }
  return 1;
}

/**
 * Parses one package.json and returns the Flagsmith dependencies it declares.
 * Never throws: invalid JSON and non-object values are skipped.
 */
export function parsePackageJson(text: string, packageJsonPath: string): Dependency[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return [];
  }
  if (!isPlainObject(parsed)) {
    return [];
  }

  const lines = text.split(/\r?\n/);
  const dependencies: Dependency[] = [];

  for (const field of DEPENDENCY_FIELDS) {
    const fieldValue = parsed[field];
    if (!isPlainObject(fieldValue)) {
      continue;
    }
    for (const name of FLAGSMITH_PACKAGES) {
      const range = fieldValue[name];
      if (typeof range !== 'string') {
        continue;
      }
      dependencies.push({
        name,
        range,
        packageJson: packageJsonPath,
        line: findDependencyLine(lines, field, name),
      });
    }
  }

  return dependencies;
}

/**
 * Reads each listed package.json (POSIX paths relative to `root`) and returns
 * all Flagsmith dependencies, in input order. Unreadable files are skipped.
 */
export async function readPackageDependencies(
  root: string,
  packageJsonRelPaths: string[],
): Promise<Dependency[]> {
  const dependencies: Dependency[] = [];
  for (const rel of packageJsonRelPaths) {
    let text: string;
    try {
      text = await readFile(path.join(root, rel), 'utf8');
    } catch {
      continue;
    }
    dependencies.push(...parsePackageJson(text, rel));
  }
  return dependencies;
}
