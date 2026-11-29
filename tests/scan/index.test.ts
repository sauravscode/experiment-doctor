import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scan } from '../../src/scan/index.js';
import { runRules } from '../../src/rules/index.js';

const fixtureRoot = path.resolve(import.meta.dirname, '../fixtures/scan/extract');

describe('scan integration on committed fixtures', () => {
  it('returns the full CodeFacts shape for a mixed project', async () => {
    const facts = await scan(fixtureRoot);

    expect(facts.root).toBe(fixtureRoot);
    expect(facts.filesScanned).toBe(6);

    // One init per SDK style, in file discovery order (client.js, server.ts, web.tsx).
    expect(facts.clientInits.map((c) => c.sdk)).toEqual(['js', 'node', 'react']);
    expect(facts.clientInits[0]).toMatchObject({
      file: 'client.js',
      sdk: 'js',
      enableEvents: true,
      apiUrl: 'http://localhost:8000/api/v1/',
      eventsApiUrl: 'http://localhost:8000/api/',
    });
    expect(facts.clientInits[1]).toMatchObject({
      file: 'server.ts',
      sdk: 'node',
      enableEvents: true,
      apiUrl: 'http://localhost:8000/api/v1/',
      eventsApiUrl: 'http://localhost:8000/api/',
    });
    expect(facts.clientInits[2]).toMatchObject({
      file: 'web.tsx',
      sdk: 'react',
      enableEvents: true,
      apiUrl: 'http://localhost:8000/api/v1/',
      eventsApiUrl: 'missing',
    });

    // Experiment calls are recorded everywhere, including the unknown util.js.
    expect(
      facts.experimentFlagCalls.map((c) => [c.file, c.kind, c.name, c.sdk] as const),
    ).toEqual([
      ['server.ts', 'getExperimentFlag', 'pricing_cta', 'node'],
      ['util.js', 'getExperimentFlag', 'pricing_cta', 'unknown'],
      ['util.js', 'useExperiment', 'pricing_cta', 'unknown'],
      ['web.tsx', 'useExperiment', 'pricing_cta', 'react'],
    ]);
    expect(facts.experimentFlagCalls[0]!.argCount).toBe(2);
    expect(facts.experimentFlagCalls[1]!.argCount).toBe(1);

    expect(facts.trackEventCalls.map((c) => [c.file, c.name, c.sdk] as const)).toEqual([
      ['server.ts', 'signup_completed', 'node'],
      ['util.js', 'orphan_event', 'unknown'],
    ]);
    expect(facts.trackEventCalls[0]!.argCount).toBe(2);
    expect(facts.trackEventCalls[1]!.argCount).toBe(1);

    // identify/getValue in the unknown util.js are not recorded.
    expect(facts.identifyCalls).toEqual([
      expect.objectContaining({ file: 'client.js', sdk: 'js' }),
    ]);
    expect(facts.flagReadCalls).toEqual([
      expect.objectContaining({
        file: 'client.js',
        sdk: 'js',
        kind: 'getValue',
        name: 'pricing_cta',
        argCount: 1,
      }),
    ]);

    // close is only recorded for the node-classified server.ts.
    expect(facts.flushCalls).toEqual([
      expect.objectContaining({ file: 'server.ts', sdk: 'node', kind: 'close' }),
    ]);

    expect(facts.dependencies).toEqual([
      {
        name: '@flagsmith/nodejs',
        range: '^9.0.0',
        packageJson: 'package.json',
        line: 5,
      },
    ]);
  });

  it('never crashes on unparseable files', async () => {
    const skipped: Array<[string, string]> = [];
    const facts = await scan(fixtureRoot, { onSkip: (file, reason) => skipped.push([file, reason]) });

    expect(facts.clientInits).toHaveLength(3);
    expect(skipped).toEqual([]);
  });
});

describe('scan false-positive gating', () => {
  it('reports only ED105 info when no Flagsmith evidence exists', async () => {
    const root = path.resolve(import.meta.dirname, '../fixtures/scan/no-flagsmith');
    const facts = await scan(root);

    expect(facts.root).toBe(root);
    expect(facts.filesScanned).toBe(2);
    expect(facts.dependencies).toEqual([]);
    expect(facts.clientInits).toEqual([]);
    expect(facts.experimentFlagCalls).toEqual([]);
    expect(facts.trackEventCalls).toEqual([]);
    expect(facts.flagReadCalls).toEqual([]);
    expect(facts.identifyCalls).toEqual([]);
    expect(facts.flushCalls).toEqual([]);

    const findings = runRules(facts, null);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'ED105',
      severity: 'info',
      message: 'No Flagsmith SDK usage found',
    });
  });

  it('keeps aggregate facts when a package.json declares a Flagsmith dependency', async () => {
    const root = path.resolve(import.meta.dirname, '../fixtures/scan/dependency-only');
    const facts = await scan(root);

    expect(facts.dependencies).toEqual([
      expect.objectContaining({ name: '@flagsmith/nodejs', range: '^9.4.0' }),
    ]);
    expect(facts.trackEventCalls).toEqual([
      expect.objectContaining({ name: 'signup_completed', sdk: 'unknown', argCount: 2 }),
    ]);
    expect(facts.trackEventCalls).toHaveLength(1);
  });

  it('gates on import evidence regardless of discovery order, and isolates scans', async () => {
    const root = path.resolve(import.meta.dirname, '../fixtures/scan/import-evidence');

    const facts = await scan(root);
    expect(facts.trackEventCalls).toEqual([
      expect.objectContaining({ name: 'purchase', sdk: 'unknown', argCount: 1 }),
    ]);
    expect(facts.dependencies).toEqual([]);

    const gated = await scan(root, { ignore: ['z.js'] });
    expect(gated.trackEventCalls).toEqual([]);
    expect(gated.dependencies).toEqual([]);

    const findings = runRules(gated, null);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'ED105',
      severity: 'info',
      message: 'No Flagsmith SDK usage found',
    });
  });
});
