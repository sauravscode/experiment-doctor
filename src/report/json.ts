import { VERSION } from '../version.js';
import type { Finding } from '../rules/types.js';
import { summarize } from '../rules/index.js';
import { redact } from './redact.js';

export interface ReportInput {
  /** display root, as shown to the user */
  root: string;
  findings: Finding[];
}

export function renderJson(
  input: ReportInput,
  opts: { secrets?: readonly (string | undefined)[] } = {},
): string {
  const summary = summarize(input.findings);
  const secrets = opts.secrets ?? [];
  const safe = (value: string): string => redact(value, secrets);

  const findings = input.findings.map((finding) => {
    const out: Record<string, unknown> = {
      ruleId: finding.ruleId,
      severity: finding.severity,
      title: safe(finding.title),
      message: safe(finding.message),
      fix: safe(finding.fix),
    };
    if (finding.docsUrl !== undefined) out.docsUrl = safe(finding.docsUrl);
    if (finding.location !== undefined) {
      out.location = {
        file: safe(finding.location.file),
        line: finding.location.line,
        column: finding.location.column,
      };
    }
    if (finding.experiment !== undefined) {
      out.experiment = { id: finding.experiment.id, name: safe(finding.experiment.name) };
    }
    return out;
  });

  const obj = {
    version: VERSION,
    root: safe(input.root),
    summary,
    findings,
  };

  return `${JSON.stringify(obj, null, 2)}\n`;
}
