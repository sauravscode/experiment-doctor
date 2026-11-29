import type { CodeFacts } from '../scan/types.js';
import type { LiveSnapshot } from '../api/types.js';
import type { Finding, Rule, RuleContext, Severity } from './types.js';
import { staticRules } from './static.js';
import { createLiveRules } from './live.js';

export const STATIC_RULE_IDS: readonly string[] = [
  'ED101',
  'ED102',
  'ED103',
  'ED104',
  'ED105',
  'ED106',
  'ED107',
  'ED108',
  'ED109',
  'ED110',
];

export const LIVE_RULE_IDS: readonly string[] = [
  'ED111',
  'ED201',
  'ED202',
  'ED203',
  'ED204',
  'ED205',
  'ED206',
  'ED207',
  'ED208',
  'ED209',
  'ED210',
  'ED211',
  'ED212',
  'ED213',
  'ED214',
  'ED215',
  'ED216',
];

export const ALL_RULE_IDS: readonly string[] = [...STATIC_RULE_IDS, ...LIVE_RULE_IDS];

const registry: Rule[] = [...staticRules];

/** Appends rules to the registry (used by M4 for the live rules). */
export function registerRules(rules: Rule[]): void {
  registry.push(...rules);
}

export function getRules(): readonly Rule[] {
  return registry;
}

export type RuleOverrides = Record<string, 'off' | Severity>;

function isApplicable(rule: Rule, facts: CodeFacts | null, snapshot: LiveSnapshot | null): boolean {
  switch (rule.requires) {
    case 'scan':
      return facts !== null;
    case 'live':
      return snapshot !== null;
    case 'scan+live':
      return facts !== null && snapshot !== null;
  }
}

const severityRank: Record<Severity, number> = {
  error: 0,
  warning: 1,
  info: 2,
};

/** Stable sort: severity, ruleId, location.file, line, column. Findings without a location sort first. */
export function sortFindings(f: Finding[]): Finding[] {
  return [...f].sort((a, b) => {
    const bySeverity = severityRank[a.severity] - severityRank[b.severity];
    if (bySeverity !== 0) return bySeverity;

    if (a.ruleId !== b.ruleId) return a.ruleId < b.ruleId ? -1 : 1;

    const aFile = a.location?.file;
    const bFile = b.location?.file;
    if (aFile === undefined && bFile === undefined) return 0;
    if (aFile === undefined) return -1;
    if (bFile === undefined) return 1;
    if (aFile !== bFile) return aFile < bFile ? -1 : 1;

    const aLine = a.location?.line ?? 0;
    const bLine = b.location?.line ?? 0;
    if (aLine !== bLine) return aLine - bLine;

    const aColumn = a.location?.column ?? 0;
    const bColumn = b.location?.column ?? 0;
    return aColumn - bColumn;
  });
}

export function summarize(f: Finding[]): { error: number; warning: number; info: number } {
  const summary = { error: 0, warning: 0, info: 0 };
  for (const finding of f) {
    if (finding.severity === 'error') summary.error += 1;
    else if (finding.severity === 'warning') summary.warning += 1;
    else summary.info += 1;
  }
  return summary;
}

export function runRules(
  facts: CodeFacts | null,
  snapshot: LiveSnapshot | null,
  overrides: RuleOverrides = {},
  extraFindings: Finding[] = [],
): Finding[] {
  const ctx: RuleContext = { facts, snapshot };
  const findings: Finding[] = [];

  for (const rule of registry) {
    if (!isApplicable(rule, facts, snapshot)) continue;
    findings.push(...rule.run(ctx));
  }
  findings.push(...extraFindings);

  const filtered: Finding[] = [];
  for (const finding of findings) {
    const override = overrides[finding.ruleId];
    if (override === 'off') continue;
    if (override === 'error' || override === 'warning' || override === 'info') {
      filtered.push({ ...finding, severity: override });
    } else {
      filtered.push(finding);
    }
  }

  return sortFindings(filtered);
}

// Register the live rules (ED111, ED203–ED216) alongside the static rules.
registerRules(createLiveRules());
