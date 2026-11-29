import picocolors from 'picocolors';
import type { Finding, Severity } from '../rules/types.js';
import { summarize } from '../rules/index.js';
import type { ReportInput } from './json.js';
import { redact } from './redact.js';

type Colors = ReturnType<typeof picocolors.createColors>;

/**
 * Per the no-color.org convention, any presence of the NO_COLOR key
 * (including an empty string) disables colour.
 */
export function shouldUseColor(
  env: Record<string, string | undefined>,
  isTTY: boolean | undefined,
): boolean {
  if (Object.prototype.hasOwnProperty.call(env, 'NO_COLOR')) return false;
  return isTTY === true;
}

function severityColor(colors: Colors, severity: Severity): (text: string) => string {
  if (severity === 'error') return colors.red;
  if (severity === 'warning') return colors.yellow;
  return colors.cyan;
}

function findingHead(colors: Colors, finding: Finding): string {
  const location = finding.location
    ? `${finding.location.file}:${finding.location.line}:${finding.location.column}`
    : '-';
  const color = severityColor(colors, finding.severity);
  return `${colors.bold(color(finding.ruleId))}  ${location}  ${color(finding.title)}`;
}

export function renderText(
  input: ReportInput,
  opts: { color: boolean; secrets?: readonly (string | undefined)[] },
): string {
  const colors = picocolors.createColors(opts.color);
  const summary = summarize(input.findings);
  const lines: string[] = [`Experiment Doctor — ${input.root}`];

  const severities: Severity[] = ['error', 'warning', 'info'];
  for (const severity of severities) {
    const items = input.findings.filter((finding) => finding.severity === severity);
    if (items.length === 0) continue;

    const heading =
      severity === 'error'
        ? `Errors (${summary.error})`
        : severity === 'warning'
          ? `Warnings (${summary.warning})`
          : `Info (${summary.info})`;

    lines.push('');
    lines.push(colors.bold(heading));

    for (const finding of items) {
      lines.push(findingHead(colors, finding));
      lines.push(`    ${finding.message}`);
      lines.push(`    fix: ${finding.fix}`);
      if (finding.docsUrl !== undefined) {
        lines.push(colors.dim(`    docs: ${finding.docsUrl}`));
      }
      lines.push('');
    }
  }

  if (input.findings.length === 0) {
    lines.push('');
    lines.push('No problems found.');
  }

  lines.push(`${summary.error} error(s), ${summary.warning} warning(s), ${summary.info} info`);

  const output = `${lines.join('\n')}\n`;
  return redact(output, opts.secrets ?? []);
}
