import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runRules } from '../src/rules/index.js';
import { scan } from '../src/scan/index.js';

const brokenShop = fileURLToPath(new URL('../examples/broken-shop', import.meta.url));
const demoShop = fileURLToPath(new URL('../examples/demo-shop', import.meta.url));

describe('golden example apps', () => {
  it('broken-shop scans to exactly the golden rule set', async () => {
    const facts = await scan(brokenShop);
    const findings = runRules(facts, null);

    expect(findings.map((finding) => finding.ruleId).sort()).toEqual([
      'ED102',
      'ED104',
      'ED106',
      'ED108',
      'ED109',
      'ED110',
    ]);

    const ed102 = findings.find((finding) => finding.ruleId === 'ED102');
    expect(ed102?.fix).toContain('http://localhost:8000/api/');

    const ed110 = findings.find((finding) => finding.ruleId === 'ED110');
    expect(ed110?.location?.file).toBe('package.json');
  });

  it('demo-shop scans clean (zero findings of any severity)', async () => {
    const facts = await scan(demoShop);
    const findings = runRules(facts, null);

    expect(findings.filter((f) => f.severity === 'error' || f.severity === 'warning')).toEqual([]);
    expect(findings).toEqual([]);
  });
});
