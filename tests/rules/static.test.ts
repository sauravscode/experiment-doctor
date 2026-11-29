import { describe, expect, it } from 'vitest';
import type { Finding } from '../../src/rules/types.js';
import type { CodeFacts } from '../../src/scan/types.js';
import type { LiveSnapshot } from '../../src/api/types.js';
import { registerRules, runRules } from '../../src/rules/index.js';
import {
  dep,
  emptyFacts,
  expCall,
  flushCall,
  identifyCall,
  init,
  readCall,
  trackCall,
} from '../helpers/facts.js';

function findingsFor(ruleId: string, facts: CodeFacts): Finding[] {
  return runRules(facts, null).filter((finding) => finding.ruleId === ruleId);
}

const liveFinding = (): Finding => ({
  ruleId: 'ED999LIVE',
  severity: 'info',
  title: 'Live test rule',
  message: 'live',
  fix: 'fix',
});

describe('ED101', () => {
  it('reports each init with events disabled when experiment API calls exist', () => {
    const facts = emptyFacts({
      trackEventCalls: [trackCall({ name: 'signup' })],
      clientInits: [
        init({ file: 'src/a.js', enableEvents: false, line: 3 }),
        init({ file: 'src/b.js', enableEvents: 'missing', line: 5 }),
      ],
    });

    const findings = findingsFor('ED101', facts);
    expect(findings).toHaveLength(2);
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.title).toBe('Events are not enabled');
    expect(findings[0]?.location).toEqual({ file: 'src/a.js', line: 3, column: 1 });
    expect(findings[0]?.fix).toContain('enableEvents: true');
    expect(findings[0]?.fix).toContain('Node SDK throws');
    expect(findings[0]?.fix).toContain('JS SDK silently no-ops');
  });

  it('does not report dynamic or enabled clients', () => {
    const facts = emptyFacts({
      trackEventCalls: [trackCall()],
      clientInits: [init({ enableEvents: 'dynamic' }), init({ enableEvents: true })],
    });
    expect(findingsFor('ED101', facts)).toHaveLength(0);
  });

  it('does not report when there are no experiment API calls', () => {
    const facts = emptyFacts({ clientInits: [init({ enableEvents: false })] });
    expect(findingsFor('ED101', facts)).toHaveLength(0);
  });
});

describe('ED102', () => {
  it('reports a self-hosted apiUrl with events enabled and no events URL', () => {
    const facts = emptyFacts({
      clientInits: [
        init({
          sdk: 'node',
          apiUrl: 'http://localhost:8000/api/v1/',
          enableEvents: true,
          eventsApiUrl: 'missing',
        }),
      ],
    });

    const findings = findingsFor('ED102', facts);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.title).toBe('Events will be sent to Flagsmith Cloud');
    expect(findings[0]?.fix).toContain('http://localhost:8000/api/');
    expect(findings[0]?.fix).toContain('https://events.api.flagsmith.com/');
  });

  it('allows the Flagsmith Cloud API hosts', () => {
    const facts = emptyFacts({
      clientInits: [
        init({ apiUrl: 'https://edge.api.flagsmith.com/api/v1/', enableEvents: true }),
        init({ apiUrl: 'https://api.flagsmith.com/api/v1/', enableEvents: true }),
      ],
    });
    expect(findingsFor('ED102', facts)).toHaveLength(0);
  });

  it('does not report when events are disabled', () => {
    const facts = emptyFacts({
      clientInits: [init({ apiUrl: 'http://localhost:8000/api/v1/', enableEvents: false })],
    });
    expect(findingsFor('ED102', facts)).toHaveLength(0);
  });

  it('does not report when an events URL is present', () => {
    const facts = emptyFacts({
      clientInits: [
        init({
          apiUrl: 'http://localhost:8000/api/v1/',
          enableEvents: true,
          eventsApiUrl: 'http://localhost:8000/api/',
        }),
      ],
    });
    expect(findingsFor('ED102', facts)).toHaveLength(0);
  });

  it('skips unparseable literal apiUrls', () => {
    const facts = emptyFacts({ clientInits: [init({ apiUrl: 'not a url', enableEvents: true })] });
    expect(findingsFor('ED102', facts)).toHaveLength(0);
  });
});

describe('ED103', () => {
  it('reports both extra-path suffixes', () => {
    const facts = emptyFacts({
      clientInits: [
        init({ eventsApiUrl: 'http://localhost:8000/api/v1/' }),
        init({ eventsApiUrl: 'http://localhost:8000/v1/events' }),
      ],
    });

    const findings = findingsFor('ED103', facts);
    expect(findings).toHaveLength(2);
    expect(findings[0]?.severity).toBe('warning');
    expect(findings[0]?.fix).toContain('http://localhost:8000/api/');
    expect(findings[0]?.fix).toContain('v1/events');
  });

  it('allows the bare /api/ events URL', () => {
    const facts = emptyFacts({ clientInits: [init({ eventsApiUrl: 'http://localhost:8000/api/' })] });
    expect(findingsFor('ED103', facts)).toHaveLength(0);
  });

  it('ignores missing or dynamic events URLs', () => {
    const facts = emptyFacts({
      clientInits: [init({ eventsApiUrl: 'missing' }), init({ eventsApiUrl: 'dynamic' })],
    });
    expect(findingsFor('ED103', facts)).toHaveLength(0);
  });
});

describe('ED104', () => {
  it('reports a trackEvent name with the reserved $ prefix', () => {
    const facts = emptyFacts({
      trackEventCalls: [trackCall({ name: '$signup', file: 'src/t.js', line: 4 })],
    });

    const findings = findingsFor('ED104', facts);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.title).toBe('Reserved event name');
    expect(findings[0]?.message).toContain('$signup');
    expect(findings[0]?.location).toEqual({ file: 'src/t.js', line: 4, column: 1 });
  });

  it('ignores normal and dynamic names', () => {
    const facts = emptyFacts({
      trackEventCalls: [trackCall({ name: 'signup' }), trackCall({ name: null })],
    });
    expect(findingsFor('ED104', facts)).toHaveLength(0);
  });
});

describe('ED105', () => {
  it('reports "No Flagsmith SDK usage found" for an empty project', () => {
    const findings = findingsFor('ED105', emptyFacts());
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toBe('No Flagsmith SDK usage found');
    expect(findings[0]?.location).toBeUndefined();
    expect(findings[0]?.severity).toBe('info');
    expect(findings[0]?.title).toBe('No Flagsmith client initialisation found');
  });

  it('reports unverifiable client options when experiment calls have no init', () => {
    const facts = emptyFacts({ trackEventCalls: [trackCall()] });
    const findings = findingsFor('ED105', facts);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain('enableEvents');
    expect(findings[0]?.message).toContain('apiUrl');
    expect(findings[0]?.message).toContain('eventsApiUrl');
  });

  it('does not report when a client init exists', () => {
    const facts = emptyFacts({ trackEventCalls: [trackCall()], clientInits: [init()] });
    expect(findingsFor('ED105', facts)).toHaveLength(0);
  });

  it('does not report when only flag reads exist', () => {
    const facts = emptyFacts({ flagReadCalls: [readCall()] });
    expect(findingsFor('ED105', facts)).toHaveLength(0);
  });
});

describe('ED106', () => {
  it('reports dynamic experiment flag and trackEvent names', () => {
    const facts = emptyFacts({
      experimentFlagCalls: [expCall({ name: null, file: 'src/e.js', line: 2 })],
      trackEventCalls: [trackCall({ name: null, file: 'src/t.js', line: 3 })],
    });

    const findings = findingsFor('ED106', facts);
    expect(findings).toHaveLength(2);
    expect(findings[0]?.severity).toBe('info');
    expect(findings[0]?.title).toBe('Dynamic name cannot be verified');
    expect(findings[0]?.location).toEqual({ file: 'src/e.js', line: 2, column: 1 });
    expect(findings[0]?.docsUrl).toBeUndefined();
  });

  it('ignores literal names', () => {
    const facts = emptyFacts({
      trackEventCalls: [trackCall({ name: 'signup' })],
      experimentFlagCalls: [expCall({ name: 'pricing_cta' })],
    });
    expect(findingsFor('ED106', facts)).toHaveLength(0);
  });
});

describe('ED107', () => {
  it('reports js/react experiment reads without identify', () => {
    const facts = emptyFacts({
      experimentFlagCalls: [expCall({ sdk: 'js', file: 'src/e.js', line: 7 })],
    });

    const findings = findingsFor('ED107', facts);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('warning');
    expect(findings[0]?.location).toEqual({ file: 'src/e.js', line: 7, column: 1 });
  });

  it('does not report when identify exists', () => {
    const facts = emptyFacts({
      experimentFlagCalls: [expCall({ sdk: 'js' })],
      identifyCalls: [identifyCall()],
    });
    expect(findingsFor('ED107', facts)).toHaveLength(0);
  });

  it('does not report node-only experiment reads', () => {
    const facts = emptyFacts({ experimentFlagCalls: [expCall({ sdk: 'node' })] });
    expect(findingsFor('ED107', facts)).toHaveLength(0);
  });
});

describe('ED108', () => {
  it('reports node getExperimentFlag with too few arguments', () => {
    const facts = emptyFacts({
      experimentFlagCalls: [
        expCall({ kind: 'getExperimentFlag', sdk: 'node', name: 'pricing_cta', argCount: 1 }),
      ],
    });

    const findings = findingsFor('ED108', facts);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.fix).toContain("getExperimentFlag('pricing_cta', userId)");
  });

  it('uses the <flag> placeholder for dynamic names', () => {
    const facts = emptyFacts({
      experimentFlagCalls: [expCall({ kind: 'getExperimentFlag', sdk: 'node', name: null, argCount: 1 })],
    });

    const findings = findingsFor('ED108', facts);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.fix).toContain("getExperimentFlag('<flag>', userId)");
  });

  it('does not report with 2 args', () => {
    const facts = emptyFacts({
      experimentFlagCalls: [expCall({ kind: 'getExperimentFlag', sdk: 'node', argCount: 2 })],
    });
    expect(findingsFor('ED108', facts)).toHaveLength(0);
  });

  it('does not report js SDK calls', () => {
    const facts = emptyFacts({
      experimentFlagCalls: [expCall({ kind: 'getExperimentFlag', sdk: 'js', argCount: 1 })],
    });
    expect(findingsFor('ED108', facts)).toHaveLength(0);
  });
});

describe('ED109', () => {
  it('reports node client with events enabled and no node flush', () => {
    const facts = emptyFacts({
      clientInits: [init({ sdk: 'node', enableEvents: true, file: 'src/a.js', line: 4 })],
    });

    const findings = findingsFor('ED109', facts);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('warning');
    expect(findings[0]?.location).toEqual({ file: 'src/a.js', line: 4, column: 1 });
  });

  it('does not report when a node flush exists', () => {
    const facts = emptyFacts({
      clientInits: [init({ sdk: 'node', enableEvents: true })],
      flushCalls: [flushCall({ sdk: 'node' })],
    });
    expect(findingsFor('ED109', facts)).toHaveLength(0);
  });

  it('still reports when flush calls are only in js files', () => {
    const facts = emptyFacts({
      clientInits: [init({ sdk: 'node', enableEvents: true })],
      flushCalls: [flushCall({ sdk: 'js' })],
    });
    expect(findingsFor('ED109', facts)).toHaveLength(1);
  });

  it('does not report when events are disabled', () => {
    const facts = emptyFacts({ clientInits: [init({ sdk: 'node', enableEvents: false })] });
    expect(findingsFor('ED109', facts)).toHaveLength(0);
  });
});

describe('ED110', () => {
  it('reports @flagsmith/nodejs below 9.1.0', () => {
    const facts = emptyFacts({
      dependencies: [dep({ name: '@flagsmith/nodejs', range: '^9.0.0', line: 12 })],
    });

    const findings = findingsFor('ED110', facts);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.location).toEqual({ file: 'package.json', line: 12, column: 1 });
    expect(findings[0]?.fix).toContain('npm install @flagsmith/nodejs@^9.1.0');
  });

  it('uses the exact range message for @flagsmith/nodejs', () => {
    const facts = emptyFacts({
      dependencies: [dep({ name: '@flagsmith/nodejs', range: '^9.0.0', line: 12 })],
    });
    expect(findingsFor('ED110', facts)[0]?.message).toBe(
      'Dependency @flagsmith/nodejs@^9.0.0 in package.json allows versions below 9.1.0, the minimum for Experimentation.',
    );
  });

  it('uses the exact range message for @flagsmith/flagsmith', () => {
    const facts = emptyFacts({
      dependencies: [dep({ name: '@flagsmith/flagsmith', range: '^12.3.0', line: 4 })],
    });
    expect(findingsFor('ED110', facts)[0]?.message).toBe(
      'Dependency @flagsmith/flagsmith@^12.3.0 in package.json allows versions below 12.4.0, the minimum for Experimentation.',
    );
  });

  it('uses the exact pre-rename message for flagsmith-nodejs', () => {
    const facts = emptyFacts({
      dependencies: [dep({ name: 'flagsmith-nodejs', range: '^2.0.0', line: 7 })],
    });
    expect(findingsFor('ED110', facts)[0]?.message).toBe(
      'Dependency flagsmith-nodejs@^2.0.0 in package.json uses the pre-rename package name; Experimentation needs @flagsmith/nodejs 9.1.0 or later.',
    );
  });

  it('accepts @flagsmith/nodejs ^9.4.0', () => {
    const facts = emptyFacts({
      dependencies: [dep({ name: '@flagsmith/nodejs', range: '^9.4.0' })],
    });
    expect(findingsFor('ED110', facts)).toHaveLength(0);
  });

  it('reports a >=9.0.0 range', () => {
    const facts = emptyFacts({
      dependencies: [dep({ name: '@flagsmith/nodejs', range: '>=9.0.0' })],
    });
    expect(findingsFor('ED110', facts)).toHaveLength(1);
  });

  it('skips unparseable ranges like latest', () => {
    const facts = emptyFacts({
      dependencies: [dep({ name: '@flagsmith/nodejs', range: 'latest' })],
    });
    expect(findingsFor('ED110', facts)).toHaveLength(0);
  });

  it('always reports the renamed flagsmith-nodejs package', () => {
    const facts = emptyFacts({
      dependencies: [dep({ name: 'flagsmith-nodejs', range: '^2.0.0' })],
    });

    const findings = findingsFor('ED110', facts);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.fix).toContain('flagsmith-nodejs');
  });

  it('reports @flagsmith/flagsmith below 12.4.0', () => {
    const facts = emptyFacts({
      dependencies: [dep({ name: '@flagsmith/flagsmith', range: '^12.3.0' })],
    });
    expect(findingsFor('ED110', facts)).toHaveLength(1);
  });

  it('accepts @flagsmith/flagsmith ^12.5.0', () => {
    const facts = emptyFacts({
      dependencies: [dep({ name: '@flagsmith/flagsmith', range: '^12.5.0' })],
    });
    expect(findingsFor('ED110', facts)).toHaveLength(0);
  });
});

describe('golden broken-shop shape', () => {
  it('produces exactly the golden rule-id sequence', () => {
    const facts = emptyFacts({
      clientInits: [
        init({
          sdk: 'node',
          apiUrl: 'http://localhost:8000/api/v1/',
          enableEvents: true,
          eventsApiUrl: 'missing',
          file: 'src/app.js',
          line: 5,
          column: 3,
        }),
      ],
      trackEventCalls: [
        trackCall({ name: '$signup', file: 'src/app.js', line: 20, column: 3 }),
        trackCall({ name: null, file: 'src/app.js', line: 21, column: 3 }),
        trackCall({ name: 'signupCompleted', file: 'src/app.js', line: 22, column: 3 }),
      ],
      experimentFlagCalls: [
        expCall({
          kind: 'getExperimentFlag',
          sdk: 'node',
          name: 'pricing_cta',
          argCount: 1,
          file: 'src/app.js',
          line: 10,
          column: 3,
        }),
      ],
      dependencies: [dep({ name: '@flagsmith/nodejs', range: '^9.0.0', line: 12 })],
    });

    expect(runRules(facts, null).map((finding) => finding.ruleId)).toEqual([
      'ED102',
      'ED104',
      'ED108',
      'ED110',
      'ED109',
      'ED106',
    ]);
  });
});

describe('runRules', () => {
  it('drops findings whose rule is off and applies severity overrides', () => {
    const facts = emptyFacts({
      trackEventCalls: [trackCall({ name: '$signup' })],
      clientInits: [init({ sdk: 'node', enableEvents: true })],
    });

    const withoutEd104 = runRules(facts, null, { ED104: 'off' });
    expect(withoutEd104.some((finding) => finding.ruleId === 'ED104')).toBe(false);

    const upgraded = runRules(facts, null, { ED109: 'error' });
    expect(upgraded.filter((finding) => finding.ruleId === 'ED109')[0]?.severity).toBe('error');
    expect(upgraded.map((finding) => finding.ruleId)).toEqual(['ED104', 'ED109']);
  });

  it('merges extraFindings', () => {
    const extra: Finding = { ruleId: 'ED999', severity: 'info', title: 'Extra', message: 'x', fix: 'y' };
    const out = runRules(emptyFacts(), null, {}, [extra]);
    expect(out).toContainEqual(extra);
  });

  it('skips scan rules when facts are null', () => {
    expect(runRules(null, null)).toEqual([]);
  });

  it('skips live rules when the snapshot is null and runs them when present', () => {
    registerRules([
      {
        id: 'ED999LIVE',
        title: 'Live test rule',
        defaultSeverity: 'info',
        requires: 'live',
        run: () => [liveFinding()],
      },
    ]);

    expect(runRules(emptyFacts(), null).some((finding) => finding.ruleId === 'ED999LIVE')).toBe(false);

    const snapshot: LiveSnapshot = {
      apiUrl: 'http://x',
      environmentKey: 'k',
      warehouses: [],
      warehouseEvents: null,
      experiments: [],
      metrics: [],
      results: {},
    };
    expect(runRules(emptyFacts(), snapshot).some((finding) => finding.ruleId === 'ED999LIVE')).toBe(true);
  });
});
