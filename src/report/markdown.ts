import type { Finding, Severity } from '../rules/types.js';
import { summarize } from '../rules/index.js';
import type { ReportInput } from './json.js';
import { redact } from './redact.js';

const SEVERITY_HEADINGS: Record<Severity, string> = {
  error: '### ❌ Errors',
  warning: '### ⚠️ Warnings',
  info: '### ℹ️ Info',
};

/** Escape the special characters that would break a Markdown table cell. */
function escapeCell(value: string): string {
  return value.replaceAll('|', '\\|').replaceAll(/[\r\n]+/g, '<br>');
}

function ruleCell(finding: Finding): string {
  if (finding.docsUrl !== undefined) return `[${finding.ruleId}](${finding.docsUrl})`;
  return finding.ruleId;
}

function locationCell(finding: Finding): string {
  if (finding.location === undefined) return '—';
  return `\`${finding.location.file}:${finding.location.line}:${finding.location.column}\``;
}

/**
 * Render a GitHub-flavoured Markdown report:
 * a title, a summary table and one table per non-empty severity.
 */
export function renderMarkdown(
  input: ReportInput,
  opts: { secrets?: readonly (string | undefined)[] } = {},
): string {
  const summary = summarize(input.findings);
  const secrets = opts.secrets ?? [];
  const lines: string[] = [
    '## Experiment Doctor report',
    '',
    `Root: \`${input.root}\``,
    '',
    '| Errors | Warnings | Info |',
    '| --- | --- | --- |',
    `| ${summary.error} | ${summary.warning} | ${summary.info} |`,
    '',
  ];

  if (input.findings.length === 0) {
    lines.push('✅ No problems found.');
  } else {
    const severities: Severity[] = ['error', 'warning', 'info'];
    let firstSection = true;
    for (const severity of severities) {
      const items = input.findings.filter((finding) => finding.severity === severity);
      if (items.length === 0) continue;

      if (!firstSection) lines.push('');
      firstSection = false;

      lines.push(`${SEVERITY_HEADINGS[severity]} (${items.length})`);
      lines.push('');
      lines.push('| Rule | Location | Message | Fix |');
      lines.push('| --- | --- | --- | --- |');
      for (const finding of items) {
        const message = escapeCell(redact(finding.message, secrets));
        const fix = escapeCell(redact(finding.fix, secrets));
        lines.push(
          `| ${ruleCell(finding)} | ${locationCell(finding)} | ${message} | ${fix} |`,
        );
      }
    }
  }

  const output = `${lines.join('\n')}\n`;
  return redact(output, secrets);
}
