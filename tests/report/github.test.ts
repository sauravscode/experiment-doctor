import { describe, expect, it } from 'vitest';
import { renderGithub } from '../../src/report/github.js';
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

describe('renderGithub', () => {
  it('renders an exact error annotation line with file, line and col properties', () => {
    const findings = [
      finding({
        ruleId: 'ED101',
        severity: 'error',
        title: 'Events are not enabled',
        message: 'Events are disabled for this client',
        fix: 'Add enableEvents: true',
        location: { file: 'src/app.js', line: 4, column: 2 },
      }),
    ];

    expect(renderGithub({ root: '.', findings })).toBe(
      '::error file=src/app.js,line=4,col=2,title=ED101 Events are not enabled::Events are disabled for this client Fix: Add enableEvents: true\n',
    );
  });

  it('maps warning to warning and info to notice', () => {
    const output = renderGithub({
      root: '.',
      findings: [
        finding({ ruleId: 'ED109', severity: 'warning', title: 'Events may be lost' }),
        finding({ ruleId: 'ED212', severity: 'info', title: 'Results not computed yet' }),
      ],
    });

    expect(output).toContain('::warning title=ED109 Events may be lost::');
    expect(output).toContain('::notice title=ED212 Results not computed yet::');
  });

  it('escapes : and , in property values and % CR LF in message data', () => {
    const findings = [
      finding({
        ruleId: 'ED102',
        severity: 'error',
        title: 'Events: sent, elsewhere',
        message: '50% of\r\nevents',
        fix: 'it',
        location: { file: 'a:b,c.js', line: 1, column: 1 },
      }),
    ];

    const output = renderGithub({ root: '.', findings });
    expect(output).toContain('file=a%3Ab%2Cc.js');
    expect(output).toContain('title=ED102 Events%3A sent%2C elsewhere');
    expect(output).toContain('50%25 of%0D%0Aevents Fix: it');
  });

  it('omits file/line/col but keeps title for findings without a location', () => {
    const output = renderGithub({
      root: '.',
      findings: [finding({ ruleId: 'ED203', severity: 'error', title: 'No warehouse connected' })],
    });

    expect(output).toBe('::error title=ED203 No warehouse connected::A message Fix: A fix\n');
  });

  it('redacts secrets before escaping', () => {
    const secret = 'supersecretkey123';
    const findings = [finding({ message: `The key is ${secret}`, fix: 'fix' })];
    const output = renderGithub({ root: '.', findings }, { secrets: [secret] });

    expect(output).toContain('***');
    expect(output).not.toContain(secret);
  });

  it('returns an empty string when there are no findings', () => {
    expect(renderGithub({ root: '.', findings: [] })).toBe('');
  });
});

describe('renderGithub pathPrefix', () => {
  const finding = {
    ruleId: 'ED104',
    severity: 'error' as const,
    title: 'Reserved event name',
    message: 'm',
    fix: 'f',
    location: { file: 'server.js', line: 3, column: 5 },
  };

  it('joins the scan root onto annotation paths so GitHub can place them in the PR', () => {
    expect(renderGithub({ root: 'examples/broken-shop', findings: [finding] }, { pathPrefix: 'examples/broken-shop' })).toBe(
      '::error file=examples/broken-shop/server.js,line=3,col=5,title=ED104 Reserved event name::m Fix: f\n',
    );
  });

  it('leaves paths unchanged when the scan root is the workspace', () => {
    expect(renderGithub({ root: '.', findings: [finding] }, { pathPrefix: '' })).toContain('file=server.js,');
  });
});
