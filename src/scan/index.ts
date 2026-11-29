import path from 'node:path';
import { discoverFiles } from './files.js';
import { classifyFile, parseFile } from './parse.js';
import { extractFile } from './extract.js';
import { readPackageDependencies } from './packages.js';
import type { CodeFacts } from './types.js';

export type { CodeFacts } from './types.js';

export interface ScanOptions {
  /** Additional globs to ignore, in addition to the built-in defaults. */
  ignore?: string[];
  /** Called for files that are discovered but skipped (size, read errors). */
  onSkip?: (file: string, reason: string) => void;
}

/**
 * Scan `root` for Flagsmith SDK usage and Flagsmith package dependencies.
 * Read-only and network-free: this only parses files and package.json.
 */
export async function scan(root: string, opts: ScanOptions = {}): Promise<CodeFacts> {
  const absRoot = path.resolve(root);
  const files = await discoverFiles(absRoot, opts.ignore ?? [], { onSkip: opts.onSkip });

  const packageJsonRelPaths: string[] = [];
  const sourceRelPaths: string[] = [];
  for (const relPath of files) {
    if (path.basename(relPath) === 'package.json') {
      packageJsonRelPaths.push(relPath);
    } else {
      sourceRelPaths.push(relPath);
    }
  }

  const facts: CodeFacts = {
    root: absRoot,
    filesScanned: files.length,
    clientInits: [],
    experimentFlagCalls: [],
    trackEventCalls: [],
    flagReadCalls: [],
    identifyCalls: [],
    flushCalls: [],
    dependencies: [],
  };

  let hasRecognisedSource = false;
  for (const relPath of sourceRelPaths) {
    let sf: ReturnType<typeof parseFile>;
    try {
      sf = parseFile(path.join(absRoot, relPath));
    } catch (error) {
      opts.onSkip?.(relPath, error instanceof Error ? error.message : String(error));
      continue;
    }
    const sdk = classifyFile(sf);
    if (sdk !== 'unknown') {
      hasRecognisedSource = true;
    }
    const fileFacts = extractFile(sf, relPath, sdk);
    facts.clientInits.push(...fileFacts.clientInits);
    facts.experimentFlagCalls.push(...fileFacts.experimentFlagCalls);
    facts.trackEventCalls.push(...fileFacts.trackEventCalls);
    facts.flagReadCalls.push(...fileFacts.flagReadCalls);
    facts.identifyCalls.push(...fileFacts.identifyCalls);
    facts.flushCalls.push(...fileFacts.flushCalls);
  }

  facts.dependencies = await readPackageDependencies(absRoot, packageJsonRelPaths);

  if (!hasRecognisedSource && facts.dependencies.length === 0) {
    facts.clientInits = [];
    facts.experimentFlagCalls = [];
    facts.trackEventCalls = [];
    facts.flagReadCalls = [];
    facts.identifyCalls = [];
    facts.flushCalls = [];
  }

  return facts;
}
