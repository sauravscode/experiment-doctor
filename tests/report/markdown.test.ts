import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../../src/report/markdown.js';
import type { Finding } from '../../src/rules/types.js';

function finding(overrides: Partial<Finding>): Finding {
  return {
    ruleId: 'ED999',
    severity: 'info',
    title: 'Test finding',
    message: 'A message',
    fix: 'A fix',
    ...overrides,
  };
}

describe('renderMarkdown', () => {
  it('renders an H2 title and the root in backticks', () => {
    const output = renderMarkdown({ root: 'examples/demo-shop', findings: [] });
    expect(output).toContain('## Experiment Doctor report');
    expect(output).toContain('Root: `examples/demo-shop`');
  });

  it('renders the summary table with severity counts', () => {
    const findings = [
      finding({ severity: 'error' }),
      finding({ severity: 'error' }),
      finding({ severity: 'warning' }),
    ];
    const output = renderMarkdown({ root: '.', findings });

    expect(output).toContain('| Errors | Warnings | Info |');
    expect(output).toContain('| 2 | 1 | 0 |');
  });

  it('prints ✅ No problems found. when there are no findings', () => {
    const output = renderMarkdown({ root: '.', findings: [] });
    expect(output).toContain('✅ No problems found.');
  });

  it('renders one table per non-empty severity in error, warning, info order', () => {
    const findings = [
      finding({ ruleId: 'ED999I', severity: 'info', title: 'Info title' }),
      finding({ ruleId: 'ED999E', severity: 'error', title: 'Error title' }),
      finding({ ruleId: 'ED999W', severity: 'warning', title: 'Warning title' }),
    ];
    const output = renderMarkdown({ root: '.', findings });

    const errorIndex = output.indexOf('### ❌ Errors (1)');
    const warningIndex = output.indexOf('### ⚠️ Warnings (1)');
    const infoIndex = output.indexOf('### ℹ️ Info (1)');
    expect(errorIndex).toBeGreaterThanOrEqual(0);
    expect(warningIndex).toBeGreaterThan(errorIndex);
    expect(infoIndex).toBeGreaterThan(warningIndex);

    expect(output).toContain('| Rule | Location | Message | Fix |');
  });

  it('links the rule cell to docsUrl when present and falls back to the bare id', () => {
    const withDocs = finding({
      ruleId: 'ED102',
      docsUrl: 'https://docs.flagsmith.com/experimentation/self-hosting',
    });
    const withoutDocs = finding({ ruleId: 'ED105', docsUrl: undefined });

    const output = renderMarkdown({ root: '.', findings: [withDocs, withoutDocs] });
    expect(output).toContain('| [ED102](https://docs.flagsmith.com/experimentation/self-hosting)');
    expect(output).toContain('| ED105 |');
  });

  it('renders the location as file:line:col in backticks, or an em dash when absent', () => {
    const withLocation = finding({
      location: { file: 'src/app.js', line: 4, column: 2 },
    });
    const withoutLocation = finding({ location: undefined });

    const output = renderMarkdown({ root: '.', findings: [withLocation, withoutLocation] });
    expect(output).toContain('| `src/app.js:4:2` |');
    expect(output).toContain('| — |');
  });

  it('escapes pipes and newlines in message and fix cells', () => {
    const findings = [
      finding({
        message: 'a | b\nnext line',
        fix: 'fix | me\r\nsecond',
      }),
    ];
    const output = renderMarkdown({ root: '.', findings });

    expect(output).toContain('a \\| b<br>next line');
    expect(output).toContain('fix \\| me<br>second');
  });

  it('redacts secrets embedded in the output', () => {
    const secret = 'supersecretkey123';
    const findings = [finding({ message: `The key is ${secret}` })];
    const output = renderMarkdown({ root: '.', findings }, { secrets: [secret] });

    expect(output).toContain('***');
    expect(output).not.toContain(secret);
  });

  it('redacts pipe-containing secrets before Markdown escaping', () => {
    const secret = 'ab|cd';
    const findings = [finding({ message: `secret ${secret} and normal | pipe` })];
    const output = renderMarkdown({ root: '.', findings }, { secrets: [secret] });

    expect(output).toContain('secret *** and normal \\| pipe');
    expect(output).not.toContain(secret);
  });
});
