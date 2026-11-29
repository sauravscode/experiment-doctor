import { describe, expect, it } from 'vitest';
import { renderText, shouldUseColor } from '../../src/report/text.js';
import type { Finding } from '../../src/rules/types.js';

const ANSI = /\u001b\[/;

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

describe('shouldUseColor', () => {
  it('disables colour when NO_COLOR is present, even with an empty value', () => {
    expect(shouldUseColor({ NO_COLOR: '' }, true)).toBe(false);
    expect(shouldUseColor({ NO_COLOR: '1' }, true)).toBe(false);
  });

  it('disables colour when stdout is not a TTY', () => {
    expect(shouldUseColor({}, undefined)).toBe(false);
    expect(shouldUseColor({}, false)).toBe(false);
  });

  it('enables colour on a TTY without NO_COLOR', () => {
    expect(shouldUseColor({}, true)).toBe(true);
  });
});

describe('renderText', () => {
  it('groups findings by severity in error, warning, info order', () => {
    const findings = [
      finding({ ruleId: 'ED999I', severity: 'info', title: 'Info title' }),
      finding({ ruleId: 'ED999E', severity: 'error', title: 'Error title' }),
      finding({ ruleId: 'ED999W', severity: 'warning', title: 'Warning title' }),
    ];
    const output = renderText({ root: 'examples/demo-shop', findings }, { color: false });

    const errorIndex = output.indexOf('Errors (1)');
    const warningIndex = output.indexOf('Warnings (1)');
    const infoIndex = output.indexOf('Info (1)');
    expect(errorIndex).toBeGreaterThanOrEqual(0);
    expect(warningIndex).toBeGreaterThan(errorIndex);
    expect(infoIndex).toBeGreaterThan(warningIndex);
  });

  it('prints ruleId, location and title, then message and fix', () => {
    const findings = [
      finding({
        ruleId: 'ED101',
        severity: 'error',
        title: 'Events are not enabled',
        message: 'Events are disabled',
        fix: 'Add enableEvents: true',
        docsUrl: 'https://docs.flagsmith.com/experimentation/run-an-experiment',
        location: { file: 'src/app.js', line: 4, column: 2 },
      }),
    ];
    const output = renderText({ root: '.', findings }, { color: false });

    expect(output).toContain('ED101  src/app.js:4:2  Events are not enabled');
    expect(output).toContain('    Events are disabled');
    expect(output).toContain('    fix: Add enableEvents: true');
    expect(output).toContain('    docs: https://docs.flagsmith.com/experimentation/run-an-experiment');
    expect(output).toContain('1 error(s), 0 warning(s), 0 info');
  });

  it('prints a dash location for findings without one', () => {
    const findings = [finding({ location: undefined })];
    const output = renderText({ root: '.', findings }, { color: false });
    expect(output).toContain('ED999  -  Test finding');
  });

  it('prints No problems found. and a zero summary for empty findings', () => {
    const output = renderText({ root: 'src', findings: [] }, { color: false });
    expect(output).toContain('No problems found.');
    expect(output).toContain('0 error(s), 0 warning(s), 0 info');
  });

  it('emits no ANSI escapes when color is false', () => {
    const findings = [finding({ severity: 'error' })];
    const output = renderText({ root: '.', findings }, { color: false });
    expect(ANSI.test(output)).toBe(false);
  });

  it('emits ANSI escapes when color is true', () => {
    const findings = [finding({ severity: 'error' })];
    const output = renderText({ root: '.', findings }, { color: true });
    expect(ANSI.test(output)).toBe(true);
  });

  it('redacts secrets embedded in the output', () => {
    const secret = 'supersecretkey123';
    const findings = [finding({ message: `The key is ${secret}` })];
    const output = renderText({ root: '.', findings }, { color: false, secrets: [secret] });
    expect(output).toContain('***');
    expect(output).not.toContain(secret);
  });
});
