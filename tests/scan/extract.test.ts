import { describe, expect, it } from 'vitest';
import { extractFile } from '../../src/scan/extract.js';
import { classifyFile, parseSource } from '../../src/scan/parse.js';
import { runRules } from '../../src/rules/index.js';
import type { SdkKind } from '../../src/scan/types.js';
import { emptyFacts } from '../helpers/facts.js';

function extract(
  source: string,
  opts: { sdk?: SdkKind; fileName?: string; file?: string } = {},
) {
  const fileName = opts.fileName ?? 'test.ts';
  const sf = parseSource(fileName, source);
  return extractFile(sf, opts.file ?? 'src/app.ts', opts.sdk ?? 'js');
}

describe('extractFile client init detection', () => {
  it('detects a node-style init with all three states missing', () => {
    const facts = extract("new Flagsmith({ environmentKey: 'env' });", { sdk: 'node' });
    expect(facts.clientInits).toEqual([
      {
        file: 'src/app.ts',
        line: 1,
        column: 1,
        sdk: 'node',
        enableEvents: 'missing',
        apiUrl: 'missing',
        eventsApiUrl: 'missing',
      },
    ]);
  });

  it('reads enableEvents true, false, dynamic and shorthand', () => {
    expect(extract("new Flagsmith({ environmentKey: 'e', enableEvents: true });", { sdk: 'node' })
      .clientInits[0]!.enableEvents).toBe(true);
    expect(extract("new Flagsmith({ environmentKey: 'e', enableEvents: false });", { sdk: 'node' })
      .clientInits[0]!.enableEvents).toBe(false);
    expect(extract("new Flagsmith({ environmentKey: 'e', enableEvents: enabled });", { sdk: 'node' })
      .clientInits[0]!.enableEvents).toBe('dynamic');
    expect(
      extract("const enabled = true; new Flagsmith({ environmentKey: 'e', enableEvents });", {
        sdk: 'node',
      }).clientInits[0]!.enableEvents,
    ).toBe('dynamic');
  });

  it('reads apiUrl literal, same-file const, dynamic and missing', () => {
    const literal = extract(
      "new Flagsmith({ environmentKey: 'e', apiUrl: 'http://localhost:8000/api/v1/' });",
      { sdk: 'node' },
    );
    expect(literal.clientInits[0]!.apiUrl).toBe('http://localhost:8000/api/v1/');

    const resolved = extract(
      "const API = 'http://localhost:8000/api/v1/'; new Flagsmith({ environmentKey: 'e', apiUrl: API });",
      { sdk: 'node' },
    );
    expect(resolved.clientInits[0]!.apiUrl).toBe('http://localhost:8000/api/v1/');

    const dynamic = extract(
      "new Flagsmith({ environmentKey: 'e', apiUrl: getUrl() });",
      { sdk: 'node' },
    );
    expect(dynamic.clientInits[0]!.apiUrl).toBe('dynamic');

    const shorthand = extract(
      "const apiUrl = 'http://localhost:8000/api/v1/'; new Flagsmith({ environmentKey: 'e', apiUrl });",
      { sdk: 'node' },
    );
    expect(shorthand.clientInits[0]!.apiUrl).toBe('dynamic');

    expect(extract("new Flagsmith({ environmentKey: 'e' });", { sdk: 'node' }).clientInits[0]!
      .apiUrl).toBe('missing');
  });

  it('reads eventsApiUrl literal, missing-in-empty-config, non-object config, shorthand and spread config', () => {
    const literal = extract(
      "new Flagsmith({ environmentKey: 'e', eventProcessorConfig: { eventsApiUrl: 'http://localhost:8000/api/' } });",
      { sdk: 'node' },
    );
    expect(literal.clientInits[0]!.eventsApiUrl).toBe('http://localhost:8000/api/');

    const missing = extract(
      "new Flagsmith({ environmentKey: 'e', eventProcessorConfig: {} });",
      { sdk: 'node' },
    );
    expect(missing.clientInits[0]!.eventsApiUrl).toBe('missing');

    const nonObject = extract(
      "new Flagsmith({ environmentKey: 'e', eventProcessorConfig: getConfig() });",
      { sdk: 'node' },
    );
    expect(nonObject.clientInits[0]!.eventsApiUrl).toBe('dynamic');

    const shorthand = extract(
      "const eventProcessorConfig = {}; new Flagsmith({ environmentKey: 'e', eventProcessorConfig });",
      { sdk: 'node' },
    );
    expect(shorthand.clientInits[0]!.eventsApiUrl).toBe('dynamic');

    const spreadConfig = extract(
      "new Flagsmith({ environmentKey: 'e', eventProcessorConfig: { ...base } });",
      { sdk: 'node' },
    );
    expect(spreadConfig.clientInits[0]!.eventsApiUrl).toBe('dynamic');
  });

  it('treats a spread outer object as dynamic for every absent key', () => {
    const facts = extract("new Flagsmith({ ...base, environmentKey: 'e' });", { sdk: 'node' });
    expect(facts.clientInits[0]).toMatchObject({
      enableEvents: 'dynamic',
      apiUrl: 'dynamic',
      eventsApiUrl: 'dynamic',
    });
  });

  it('detects a js-style init() call with api and eventsApiUrl', () => {
    const facts = extract(
      "flagsmith.init({ environmentID: 'env-id', enableEvents: true, api: 'http://localhost:8000/api/v1/', eventProcessorConfig: { eventsApiUrl: 'http://localhost:8000/api/' } });",
      { sdk: 'js' },
    );
    expect(facts.clientInits).toEqual([
      {
        file: 'src/app.ts',
        line: 1,
        column: 1,
        sdk: 'js',
        enableEvents: true,
        apiUrl: 'http://localhost:8000/api/v1/',
        eventsApiUrl: 'http://localhost:8000/api/',
      },
    ]);
  });

  it('detects a react FlagsmithProvider options attribute', () => {
    const source =
      "export const App = () => <FlagsmithProvider options={{ environmentID: 'env-id', enableEvents: true, api: 'http://localhost:8000/api/v1/' }}>hi</FlagsmithProvider>;";
    const facts = extract(source, { sdk: 'react', fileName: 'app.tsx' });
    expect(facts.clientInits).toHaveLength(1);
    expect(facts.clientInits[0]).toMatchObject({
      sdk: 'react',
      enableEvents: true,
      apiUrl: 'http://localhost:8000/api/v1/',
      eventsApiUrl: 'missing',
    });
  });

  it('detects a self-closing FlagsmithProvider and locates the element', () => {
    const source = "const App = () => <FlagsmithProvider options={{ environmentID: 'env-id' }} />;";
    const facts = extract(source, { sdk: 'react', fileName: 'app.tsx' });
    expect(facts.clientInits).toHaveLength(1);
    expect(facts.clientInits[0]).toMatchObject({ sdk: 'react', line: 1, column: 19 });
  });
});

describe('extractFile method calls', () => {
  it('maps every matched method name in a node file', () => {
    const source = [
      "flagsmith.getExperimentFlag('pricing_cta', userId);",
      "flagsmith.trackExposureEvent('pricing_cta');",
      "flagsmith.trackEvent('signup_completed', { identifier: userId });",
      'flagsmith.identify(userId);',
      'flagsmith.flushEvents();',
      "flagsmith.getValue('pricing_cta');",
      "flagsmith.hasFeature('pricing_cta');",
      "flagsmith.getFlag('pricing_cta');",
      "flagsmith.getFeatureValue('pricing_cta');",
      "flagsmith.isFeatureEnabled('pricing_cta');",
      'flagsmith.close();',
    ].join('\n');

    const facts = extract(source, { sdk: 'node' });

    expect(facts.experimentFlagCalls.map((c) => c.kind)).toEqual([
      'getExperimentFlag',
      'trackExposureEvent',
    ]);
    expect(facts.experimentFlagCalls.map((c) => c.name)).toEqual(['pricing_cta', 'pricing_cta']);
    expect(facts.experimentFlagCalls[0]!.argCount).toBe(2);
    expect(facts.experimentFlagCalls[1]!.argCount).toBe(1);

    expect(facts.trackEventCalls.map((c) => c.name)).toEqual(['signup_completed']);
    expect(facts.trackEventCalls[0]!.argCount).toBe(2);

    expect(facts.identifyCalls).toHaveLength(1);
    expect(facts.identifyCalls[0]).toMatchObject({ sdk: 'node' });

    expect(facts.flushCalls.map((c) => c.kind)).toEqual(['flushEvents', 'close']);

    expect(facts.flagReadCalls.map((c) => c.kind)).toEqual([
      'getValue',
      'hasFeature',
      'getFlag',
      'getFeatureValue',
      'isFeatureEnabled',
    ]);
    expect(facts.flagReadCalls.map((c) => c.name)).toEqual([
      'pricing_cta',
      'pricing_cta',
      'pricing_cta',
      'pricing_cta',
      'pricing_cta',
    ]);
  });

  it('does not record close in a js or unknown file', () => {
    expect(extract('flagsmith.close();', { sdk: 'js' }).flushCalls).toHaveLength(0);
    expect(extract('flagsmith.close();', { sdk: 'unknown' }).flushCalls).toHaveLength(0);
  });

  it('does not record identify or flag reads in an unknown file', () => {
    const facts = extract("flagsmith.identify('u'); flagsmith.getValue('f');", { sdk: 'unknown' });
    expect(facts.identifyCalls).toHaveLength(0);
    expect(facts.flagReadCalls).toHaveLength(0);
  });

  it('records trackEvent, getExperimentFlag, trackExposureEvent and useExperiment in unknown files', () => {
    const source = [
      "flagsmith.trackEvent('e');",
      "flagsmith.getExperimentFlag('f', 'u');",
      "flagsmith.trackExposureEvent('f');",
      "useExperiment('f');",
    ].join('\n');
    const facts = extract(source, { sdk: 'unknown' });

    expect(facts.trackEventCalls).toEqual([
      expect.objectContaining({ name: 'e', argCount: 1, sdk: 'unknown' }),
    ]);
    expect(facts.experimentFlagCalls).toEqual([
      expect.objectContaining({ kind: 'getExperimentFlag', sdk: 'unknown', name: 'f' }),
      expect.objectContaining({ kind: 'trackExposureEvent', sdk: 'unknown', name: 'f' }),
      expect.objectContaining({ kind: 'useExperiment', sdk: 'unknown', name: 'f' }),
    ]);
  });

  it('records optional-chained method calls', () => {
    const facts = extract("flagsmith?.trackEvent('x');", { sdk: 'js' });
    expect(facts.trackEventCalls).toEqual([
      expect.objectContaining({ name: 'x', argCount: 1, sdk: 'js' }),
    ]);
  });

  it('does not record useExperiment as a property access', () => {
    const facts = extract('obj.useExperiment("f");', { sdk: 'js' });
    expect(facts.experimentFlagCalls).toHaveLength(0);
  });

  it('records a zero-argument dynamic name as null with argCount 0', () => {
    const facts = extract('flagsmith.trackEvent();', { sdk: 'js' });
    expect(facts.trackEventCalls).toEqual([expect.objectContaining({ name: null, argCount: 0 })]);
  });

  it('records a variable argument as null with the argument count', () => {
    const facts = extract('flagsmith.trackEvent(eventName);', { sdk: 'js' });
    expect(facts.trackEventCalls).toEqual([expect.objectContaining({ name: null, argCount: 1 })]);
  });

  it('preserves source order across records', () => {
    const source = [
      "flagsmith.trackEvent('a');",
      "flagsmith.trackEvent('b');",
      "flagsmith.trackEvent('c');",
    ].join('\n');
    expect(extract(source, { sdk: 'js' }).trackEventCalls.map((c) => c.name)).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('skips a direct object literal first argument to trackEvent', () => {
    const source = [
      "appInsights.trackEvent({ name: 'checkout' });",
      "flagsmith.trackEvent('x', { identifier: id });",
    ].join('\n');
    const facts = extract(source, { sdk: 'js' });

    expect(facts.trackEventCalls).toEqual([
      expect.objectContaining({ name: 'x', argCount: 2, sdk: 'js' }),
    ]);
    expect(facts.trackEventCalls).toHaveLength(1);
  });
});

describe('extractFile identity evidence from init options', () => {
  it('records an identify fact for a js-style init with identity', () => {
    const facts = extract("flagsmith.init({ environmentID: 'k', identity: userId });", { sdk: 'js' });
    expect(facts.clientInits).toHaveLength(1);
    expect(facts.identifyCalls).toEqual([
      { file: 'src/app.ts', line: 1, column: 1, sdk: 'js' },
    ]);
  });

  it('accepts a shorthand identity property', () => {
    const facts = extract('flagsmith.init({ environmentID, identity });', { sdk: 'js' });
    expect(facts.identifyCalls).toEqual([
      { file: 'src/app.ts', line: 1, column: 1, sdk: 'js' },
    ]);
  });

  it('derives no identity from spread, missing environmentID, unknown/node files, or node constructors', () => {
    expect(
      extract("flagsmith.init({ ...base, environmentID: 'k' });", { sdk: 'js' }).identifyCalls,
    ).toHaveLength(0);
    expect(
      extract("flagsmith.init({ identity: 'u' });", { sdk: 'js' }).identifyCalls,
    ).toHaveLength(0);
    expect(
      extract("flagsmith.init({ environmentID: 'k', identity: 'u' });", { sdk: 'unknown' })
        .identifyCalls,
    ).toHaveLength(0);
    expect(
      extract("flagsmith.init({ environmentID: 'k', identity: 'u' });", { sdk: 'node' }).identifyCalls,
    ).toHaveLength(0);
    expect(
      extract("new Flagsmith({ environmentKey: 'k', identity: 'u' });", { sdk: 'node' }).identifyCalls,
    ).toHaveLength(0);
  });
});

describe('provider identity reaches ED107', () => {
  const withIdentity = [
    "import { FlagsmithProvider, useExperiment } from '@flagsmith/flagsmith/react';",
    'export function App() {',
    "  useExperiment('pricing_cta');",
    "  return <FlagsmithProvider options={{ environmentID: 'env', enableEvents: true, identity: 'user_42' }}>hi</FlagsmithProvider>;",
    '}',
  ].join('\n');
  const withoutIdentity = withIdentity.replace(", identity: 'user_42'", '');

  function factsFor(source: string) {
    const sf = parseSource('app.tsx', source);
    const sdk = classifyFile(sf);
    return { sdk, fileFacts: extractFile(sf, 'src/app.tsx', sdk) };
  }

  it('records one provider identity fact and clears ED107', () => {
    const { sdk, fileFacts } = factsFor(withIdentity);

    expect(sdk).toBe('react');
    expect(fileFacts.clientInits).toHaveLength(1);
    expect(fileFacts.clientInits[0]).toMatchObject({ sdk: 'react' });
    expect(fileFacts.experimentFlagCalls).toEqual([
      expect.objectContaining({ kind: 'useExperiment', sdk: 'react', name: 'pricing_cta' }),
    ]);
    expect(fileFacts.identifyCalls).toHaveLength(1);
    expect(fileFacts.identifyCalls[0]).toMatchObject({
      file: 'src/app.tsx',
      sdk: 'react',
      line: fileFacts.clientInits[0]!.line,
      column: fileFacts.clientInits[0]!.column,
    });

    const findings = runRules(emptyFacts(fileFacts), null);
    expect(findings.filter((f) => f.ruleId === 'ED107')).toHaveLength(0);
  });

  it('fires one ED107 warning when the provider identity option is omitted', () => {
    const { sdk, fileFacts } = factsFor(withoutIdentity);

    expect(sdk).toBe('react');
    expect(fileFacts.clientInits).toHaveLength(1);
    expect(fileFacts.experimentFlagCalls).toEqual([
      expect.objectContaining({ kind: 'useExperiment', sdk: 'react', name: 'pricing_cta' }),
    ]);
    expect(fileFacts.identifyCalls).toHaveLength(0);

    const findings = runRules(emptyFacts(fileFacts), null);
    const ed107 = findings.filter((f) => f.ruleId === 'ED107');
    expect(ed107).toHaveLength(1);
    expect(ed107[0]).toMatchObject({ severity: 'warning' });
  });
});

describe('extractFile locations', () => {
  it('reports 1-based line/column of the call start', () => {
    const source = 'export {};\n\n    flagsmith.trackEvent("x");\n';
    const facts = extract(source, { sdk: 'js' });
    expect(facts.trackEventCalls[0]).toMatchObject({ line: 3, column: 5, file: 'src/app.ts' });
  });

  it('reports the start of a multi-line chained call', () => {
    const source = 'export {};\nconst x = flagsmith\n  .trackEvent("x");\n';
    const facts = extract(source, { sdk: 'js' });
    expect(facts.trackEventCalls[0]).toMatchObject({ line: 2, column: 11 });
  });

  it('reports the new keyword position for a node init', () => {
    const facts = extract("  new Flagsmith({ environmentKey: 'e' });", { sdk: 'node' });
    expect(facts.clientInits[0]).toMatchObject({ line: 1, column: 3 });
  });
});
