import { describe, expect, it } from 'vitest';
import { renderJson } from '../../src/report/json.js';
import type { Finding } from '../../src/rules/types.js';

function fullFinding(): Finding {
  return {
    ruleId: 'ED206',
    severity: 'error',
    title: 'Metric event never tracked in code',
    message: 'Metric event signup_completed is never tracked',
    fix: 'Rename the code event or metric event so they match exactly.',
    docsUrl: 'https://docs.flagsmith.com/experimentation/create-metrics',
    location: { file: 'src/app.js', line: 10, column: 3 },
    experiment: { id: 7, name: 'Pricing CTA test' },
  };
}

describe('renderJson', () => {
  it('renders the documented shape with stable key order and 2-space indent', () => {
    const output = renderJson({ root: 'examples/broken-shop', findings: [fullFinding()] });
    const parsed = JSON.parse(output) as Record<string, unknown>;

    expect(Object.keys(parsed)).toEqual(['version', 'root', 'summary', 'findings']);
    expect(parsed.version).toBe('0.1.0');
    expect(parsed.root).toBe('examples/broken-shop');
    expect(parsed.summary).toEqual({ error: 1, warning: 0, info: 0 });

    const findings = parsed.findings as Record<string, unknown>[];
    expect(findings).toHaveLength(1);
    expect(Object.keys(findings[0]!)).toEqual([
      'ruleId',
      'severity',
      'title',
      'message',
      'fix',
      'docsUrl',
      'location',
      'experiment',
    ]);
    expect(findings[0]!.location).toEqual({ file: 'src/app.js', line: 10, column: 3 });
    expect(findings[0]!.experiment).toEqual({ id: 7, name: 'Pricing CTA test' });

    expect(output.startsWith('{\n  "version": "0.1.0",')).toBe(true);
    expect(output.endsWith('\n')).toBe(true);
  });

  it('omits absent optional finding keys', () => {
    const minimal: Finding = {
      ruleId: 'ED105',
      severity: 'info',
      title: 'No Flagsmith client initialisation found',
      message: 'No Flagsmith SDK usage found',
      fix: 'Add a client initialisation.',
    };
    const parsed = JSON.parse(renderJson({ root: '.', findings: [minimal] })) as {
      findings: Record<string, unknown>[];
    };
    expect(Object.keys(parsed.findings[0]!)).toEqual(['ruleId', 'severity', 'title', 'message', 'fix']);
  });

  it('computes summary counts', () => {
    const findings: Finding[] = [
      { ruleId: 'A', severity: 'error', title: 'E', message: 'm', fix: 'f' },
      { ruleId: 'B', severity: 'error', title: 'E', message: 'm', fix: 'f' },
      { ruleId: 'C', severity: 'warning', title: 'W', message: 'm', fix: 'f' },
    ];
    const parsed = JSON.parse(renderJson({ root: '.', findings })) as { summary: unknown };
    expect(parsed.summary).toEqual({ error: 2, warning: 1, info: 0 });
  });

  it('redacts secrets embedded in the output', () => {
    const secret = 'supersecretkey123';
    const finding: Finding = {
      ruleId: 'ED999',
      severity: 'error',
      title: 'Secret leak',
      message: `The key is ${secret}`,
      fix: 'Do not leak keys',
    };
    const output = renderJson({ root: '.', findings: [finding] }, { secrets: [secret] });
    expect(output).toContain('***');
    expect(output).not.toContain(secret);
  });

  it('redacts the root and nested fields with quotes and backslashes', () => {
    const secret = 'ab"cd\\efgh';
    const finding: Finding = {
      ruleId: 'ED999',
      severity: 'error',
      title: 'Secret leak',
      message: `before ${secret} after`,
      fix: 'fix',
      experiment: { id: 1, name: `exp-${secret}-name` },
    };

    const output = renderJson({ root: `root-${secret}-dir`, findings: [finding] }, { secrets: [secret] });
    const parsed = JSON.parse(output) as {
      root: string;
      findings: { message: string; experiment: { name: string } }[];
    };

    expect(parsed.root).toBe('root-***-dir');
    expect(parsed.findings[0]!.message).toBe('before *** after');
    expect(parsed.findings[0]!.experiment.name).toBe('exp-***-name');
    expect(output).not.toContain(secret);
  });

  it('keeps the findings array intact when the secret looks like a JSON key', () => {
    const secret = '"findings"';
    const finding: Finding = {
      ruleId: 'ED999',
      severity: 'info',
      title: 'Title',
      message: `secret ${secret}`,
      fix: 'fix',
    };

    const output = renderJson({ root: '.', findings: [finding] }, { secrets: [secret] });
    const parsed = JSON.parse(output) as { findings: unknown[] };

    expect(parsed.findings).toHaveLength(1);
    expect(output).toContain('"findings"');
    expect(output).not.toContain(`secret ${secret}`);
  });
});
