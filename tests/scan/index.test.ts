import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scan } from '../../src/scan/index.js';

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
