import type { CodeFacts } from '../scan/types.js';
import type { LiveSnapshot } from '../api/types.js';

export type Severity = 'error' | 'warning' | 'info';

/** 1-based line/column; POSIX path relative to the scan root. */
export interface Location {
  file: string;
  line: number;
  column: number;
}

export interface Finding {
  /** e.g. "ED101" */
  ruleId: string;
  severity: Severity;
  /** short, from the rule catalogue */
  title: string;
  /** specific to this occurrence; names the flag/event/file */
  message: string;
  /** actionable instruction */
  fix: string;
  /** Flagsmith docs URL from the catalogue */
  docsUrl?: string;
  location?: Location;
  experiment?: { id: number; name: string };
}

/** Input available to every rule during a run. */
export interface RuleContext {
  /** null when the scan is disabled (`check --no-scan`). */
  facts: CodeFacts | null;
  /** null for a plain `scan`. */
  snapshot: LiveSnapshot | null;
}

export interface Rule {
  id: string;
  title: string;
  defaultSeverity: Severity;
  docsUrl?: string;
  /**
   * `scan` runs only when `ctx.facts` is non-null; `live` only when
   * `ctx.snapshot` is non-null; `scan+live` only when both are non-null.
   */
  requires: 'scan' | 'live' | 'scan+live';
  run(ctx: RuleContext): Finding[];
}
