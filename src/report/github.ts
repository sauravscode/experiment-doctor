import { posix } from 'node:path';
import type { Finding, Severity } from '../rules/types.js';
import type { ReportInput } from './json.js';
import { redact } from './redact.js';

/** GitHub workflow-command *data* escaping (message text). */
function escapeData(value: string): string {
  return value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

/** GitHub workflow-command *property* escaping (applied on top of data escaping). */
function escapeProperty(value: string): string {
  return escapeData(value).replaceAll(':', '%3A').replaceAll(',', '%2C');
}

function commandFor(severity: Severity): string {
  if (severity === 'error') return 'error';
  if (severity === 'warning') return 'warning';
  return 'notice';
}

/**
 * Render one GitHub workflow command per finding, e.g.
 * `::error file=src/app.js,line=4,col=2,title=ED101 Events are not enabled::message Fix: fix`.
 * Secrets are redacted before any escaping, per R12.
 */
export function renderGithub(
  input: ReportInput,
  opts: {
    secrets?: readonly (string | undefined)[];
    /**
     * POSIX path of the scan root relative to the repository/workspace root.
     * GitHub resolves annotation `file=` against the workspace, while finding
     * locations are relative to the scan root, so they are joined here.
     */
    pathPrefix?: string;
  } = {},
): string {
  const secrets = opts.secrets ?? [];
  const prefix = opts.pathPrefix ?? '';
  const lines: string[] = [];

  for (const finding of input.findings) {
    const title = escapeProperty(redact(`${finding.ruleId} ${finding.title}`, secrets));
    let properties = `title=${title}`;

    if (finding.location !== undefined) {
      const relFile = prefix === '' || prefix === '.' ? finding.location.file : posix.join(prefix, finding.location.file);
      const file = escapeProperty(redact(relFile, secrets));
      properties = `file=${file},line=${finding.location.line},col=${finding.location.column},${properties}`;
    }

    const message = escapeData(redact(`${finding.message} Fix: ${finding.fix}`, secrets));
    lines.push(`::${commandFor(finding.severity)} ${properties}::${message}`);
  }

  if (lines.length === 0) return '';
  return `${lines.join('\n')}\n`;
}
