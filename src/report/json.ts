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

  const findings = input.findings.map((finding) => {
    const out: Record<string, unknown> = {
      ruleId: finding.ruleId,
      severity: finding.severity,
      title: finding.title,
      message: finding.message,
      fix: finding.fix,
    };
    if (finding.docsUrl !== undefined) out.docsUrl = finding.docsUrl;
    if (finding.location !== undefined) {
      out.location = {
        file: finding.location.file,
        line: finding.location.line,
        column: finding.location.column,
      };
    }
    if (finding.experiment !== undefined) {
      out.experiment = { id: finding.experiment.id, name: finding.experiment.name };
    }
    return out;
  });

  const obj = {
    version: VERSION,
    root: input.root,
    summary,
    findings,
  };

  return redact(JSON.stringify(obj, null, 2) + '\n', opts.secrets ?? []);
}
