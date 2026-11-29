import { stat } from 'node:fs/promises';
import path from 'node:path';
import fg from 'fast-glob';

/** Default directories that never contain scannable project source. */
export const DEFAULT_IGNORES: readonly string[] = [
  '**/node_modules/**',
  '**/dist/**',
  '**/build/**',
  '**/.next/**',
  '**/coverage/**',
  '**/.git/**',
];

/** Files larger than this are skipped (they are almost never project source). */
export const MAX_FILE_BYTES = 1024 * 1024;

export interface DiscoverOptions {
  /** Called for every file that is discovered but skipped, with the relative path and a reason. */
  onSkip?: (file: string, reason: string) => void;
}

const SOURCE_PATTERNS: readonly string[] = ['**/*.{ts,tsx,js,jsx,mjs,cjs}', '**/package.json'];

/**
 * Convert any backslashes in a path to POSIX separators. fast-glob already
 * returns POSIX-style paths, but normalising here makes the contract explicit
 * on every platform.
 */
function toPosixPath(p: string): string {
  return p.replace(/\\/g, '/');
}

/** Discover JS/TS source files and package.json files under `root`. */
export async function discoverFiles(
  root: string,
  ignoreGlobs: string[],
  opts?: DiscoverOptions,
): Promise<string[]> {
  const rootStat = await stat(root).catch(() => null);
  if (rootStat === null || !rootStat.isDirectory()) {
    throw new Error(`Scan root does not exist or is not a directory: ${root}`);
  }

  const entries = await fg([...SOURCE_PATTERNS], {
    cwd: root,
    ignore: [...DEFAULT_IGNORES, ...ignoreGlobs],
    dot: true,
    onlyFiles: true,
    followSymbolicLinks: false,
  });

  const results: string[] = [];
  for (const entry of entries) {
    const relPath = toPosixPath(entry);

    // Declaration files carry no runtime calls, so they can never contain
    // Flagsmith SDK usage.
    if (relPath.endsWith('.d.ts')) {
      continue;
    }

    const absPath = path.join(root, relPath);
    const fileStat = await stat(absPath).catch(() => null);
    if (fileStat === null || !fileStat.isFile()) {
      continue;
    }

    if (fileStat.size > MAX_FILE_BYTES) {
      opts?.onSkip?.(relPath, 'larger than 1 MiB');
      continue;
    }

    results.push(relPath);
  }

  results.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return results;
}
