import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/api/client.js';
import type {
  ExperimentDetail,
  LiveSnapshot,
  Metric,
  ResultsPayload,
  ResultsRecord,
  WarehouseConnection,
} from '../../src/api/types.js';
import { createLiveRules, findingsForApiError } from '../../src/rules/live.js';
import { runRules } from '../../src/rules/index.js';
import type { Finding, Rule, RuleContext } from '../../src/rules/types.js';
import type { CodeFacts } from '../../src/scan/types.js';
import { emptyFacts, expCall, readCall, trackCall } from '../helpers/facts.js';

const KEY = 'org-key-super-secret-0001';

function fixture<T>(name: string): T {
  const file = path.resolve(import.meta.dirname, '../fixtures/live', `${name}.json`);
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

function snapshot(overrides: Partial<LiveSnapshot> = {}): LiveSnapshot {
  return {
    apiUrl: 'http://localhost:8000/api/v1/',
    environmentKey: 'ENVKEY_FIXTURE',
    warehouses: [],
    warehouseEvents: null,
    experiments: [],
    metrics: [],
    results: {},
    ...overrides,
  };
}

function ruleById(id: string): Rule {
  const rule = createLiveRules().find((candidate) => candidate.id === id);
  if (rule === undefined) throw new Error(`live rule ${id} not found`);
  return rule;
}

function runLive(id: string, snap: LiveSnapshot, facts: CodeFacts | null = null): Finding[] {
  const ctx: RuleContext = { facts, snapshot: snap };
  return ruleById(id).run(ctx);
}

const runningDetail = fixture<ExperimentDetail>('experiment-detail-running');
const pausedKeylessDetail = fixture<ExperimentDetail>('experiment-detail-paused-keyless');
const metrics = fixture<{ results: Metric[] }>('metrics-list').results;
const populatedResults = fixture<{ results: ResultsRecord }>('results-populated').results;
const warehouseConnections = fixture<WarehouseConnection[]>('warehouse-connections');
const baseWarehouse = warehouseConnections[0]!;

/** Independent copies so the SRM tests never mutate the shared fixtures. */
function experimentCopy(id: number): ExperimentDetail {
  return {
    ...runningDetail,
    id,
    name: `Experiment ${id}`,
    feature: { ...runningDetail.feature, name: `feature_${id}` },
  };
}

function winningPayload(srmPValue: number | null, chanceToWin: number): ResultsPayload {
  return {
    srm_p_value: srmPValue,
    metrics: [
      {
        metric_id: 1,
        variants: {
          control: { n: 100, sum: 10, sum_squares: 10 },
          winner: { n: 100, sum: 40, sum_squares: 40 },
        },
        inference: {
          winner: { lift: 3.0, ci_low: 0.5, ci_high: 5.5, chance_to_win: chanceToWin },
        },
      },
    ],
  };
}

function resultsRecord(payload: ResultsPayload): ResultsRecord {
  return {
    as_of: '2026-11-27T12:00:00Z',
    last_error_at: null,
    refresh_requested_at: null,
    is_final: false,
    payload,
  };
}

function apiError(
  kind: 'unreachable' | 'unauthorized' | 'forbidden' | 'environment-not-found' | 'http',
  status?: number,
  reason?: string,
): ApiError {
  return new ApiError({
    kind,
    method: 'GET',
    host: 'localhost:8000',
    path: `/api/v1/environments/${snapshot().environmentKey}/`,
    status,
    reason,
  });
}

describe('ED111', () => {
  it('reports an experiment flag read without an exposure-recording call', () => {
    const facts = emptyFacts({
      flagReadCalls: [readCall({ name: 'pricing_cta', file: 'src/app.js', line: 7, column: 2 })],
    });
    const findings = runLive('ED111', snapshot({ experiments: [runningDetail] }), facts);

    expect(findings).toHaveLength(1);
    expect(findings[0]?.ruleId).toBe('ED111');
    expect(findings[0]?.severity).toBe('warning');
    expect(findings[0]?.location).toEqual({ file: 'src/app.js', line: 7, column: 2 });
    expect(findings[0]?.experiment).toEqual({ id: 1, name: 'Pricing CTA test' });
  });

  it('does not report when an experiment call already records the exposure', () => {
    const facts = emptyFacts({
      flagReadCalls: [readCall({ name: 'pricing_cta' })],
      experimentFlagCalls: [expCall({ name: 'pricing_cta' })],
    });
    expect(runLive('ED111', snapshot({ experiments: [runningDetail] }), facts)).toHaveLength(0);
  });

  it('requires both scan facts and a snapshot', () => {
    const snap = snapshot({ experiments: [runningDetail] });
    const facts = emptyFacts({ flagReadCalls: [readCall({ name: 'pricing_cta' })] });
    expect(runRules(facts, null).some((f) => f.ruleId === 'ED111')).toBe(false);
    expect(runRules(null, snap).some((f) => f.ruleId === 'ED111')).toBe(false);
  });
});

describe('ED203', () => {
  it('reports when no warehouse is connected', () => {
    const findings = runLive('ED203', snapshot({ warehouses: [] }));
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.title).toBe('No warehouse connected');
    expect(findings[0]?.fix).toContain('Flagsmith database');
  });

  it('does not report when a warehouse is connected', () => {
    expect(runLive('ED203', snapshot({ warehouses: warehouseConnections }))).toHaveLength(0);
  });
});

describe('ED204', () => {
  it('reports errored as error and created/pending as warning', () => {
    const errored = { ...baseWarehouse, id: 1, status: 'errored' as const, status_detail: 'bad credentials' };
    const created = { ...baseWarehouse, id: 2, status: 'created' as const, status_detail: null };
    const pending = { ...baseWarehouse, id: 3, status: 'pending_connection' as const, status_detail: null };

    const findings = runLive('ED204', snapshot({ warehouses: [errored, created, pending] }));
    expect(findings.map((f) => f.severity)).toEqual(['error', 'warning', 'warning']);
    expect(findings[0]?.message).toContain('errored');
    expect(findings[0]?.message).toContain('bad credentials');
  });

  it('does not report connected warehouses', () => {
    expect(runLive('ED204', snapshot({ warehouses: warehouseConnections }))).toHaveLength(0);
  });
});

describe('ED205', () => {
  it('reports a variation with a null key, naming the value and experiment', () => {
    const findings = runLive('ED205', snapshot({ experiments: [pausedKeylessDetail] }));
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.message).toContain('monthly_first');
    expect(findings[0]?.experiment).toEqual({ id: 3, name: 'Checkout test' });
  });

  it('does not report keyed variations', () => {
    expect(runLive('ED205', snapshot({ experiments: [runningDetail] }))).toHaveLength(0);
  });
});

describe('ED206', () => {
  const snap = snapshot({ experiments: [runningDetail], metrics });

  it('does not report when the code tracks the metric event exactly', () => {
    const facts = emptyFacts({ trackEventCalls: [trackCall({ name: 'signup_completed' })] });
    expect(runLive('ED206', snap, facts)).toHaveLength(0);
  });

  it('suggests a case-only difference', () => {
    const facts = emptyFacts({ trackEventCalls: [trackCall({ name: 'Signup_Completed' })] });
    const findings = runLive('ED206', snap, facts);

    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.message).toContain('Did you mean "Signup_Completed" at src/app.js:1?');
    expect(findings[0]?.location).toEqual({ file: 'src/app.js', line: 1, column: 1 });
  });

  it('suggests a one-edit difference', () => {
    const facts = emptyFacts({ trackEventCalls: [trackCall({ name: 'signup_complete' })] });
    const findings = runLive('ED206', snap, facts);
    expect(findings[0]?.message).toContain('Did you mean "signup_complete"');
  });

  it('suggests signupCompleted for signup_completed with the call location', () => {
    const facts = emptyFacts({
      trackEventCalls: [trackCall({ name: 'signupCompleted', file: 'src/app.js', line: 22, column: 3 })],
    });
    const findings = runLive('ED206', snap, facts);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain('Did you mean "signupCompleted" at src/app.js:22?');
    expect(findings[0]?.location).toEqual({ file: 'src/app.js', line: 22, column: 3 });
  });

  it('does not suggest a three-edit difference', () => {
    const facts = emptyFacts({ trackEventCalls: [trackCall({ name: 'signup_completedxyz' })] });
    const findings = runLive('ED206', snap, facts);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).not.toContain('Did you mean');
    expect(findings[0]?.location).toBeUndefined();
  });

  it('drops to warning when a dynamic trackEvent is present', () => {
    const facts = emptyFacts({
      trackEventCalls: [trackCall({ name: null }), trackCall({ name: 'something_else' })],
    });
    const findings = runLive('ED206', snap, facts);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('warning');
    expect(findings[0]?.message).toContain('A dynamic event name may match.');
  });

  it('runs only when both scan facts and a snapshot are present', () => {
    const facts = emptyFacts({ trackEventCalls: [trackCall({ name: 'signup_completed' })] });
    expect(runRules(facts, null).some((f) => f.ruleId === 'ED206')).toBe(false);
    expect(runRules(null, snap).some((f) => f.ruleId === 'ED206')).toBe(false);
  });
});

describe('ED207', () => {
  it('reports a running experiment whose metric event was never received', () => {
    const snap = snapshot({
      experiments: [runningDetail],
      metrics,
      warehouseEvents: { events: ['$flag_exposure'], is_truncated: false },
    });
    const findings = runLive('ED207', snap);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('warning');
    expect(findings[0]?.message).toContain('signup_completed');
    expect(findings[0]?.experiment).toEqual({ id: 1, name: 'Pricing CTA test' });
  });

  it('does not report when the event was received', () => {
    const snap = snapshot({
      experiments: [runningDetail],
      metrics,
      warehouseEvents: { events: ['$flag_exposure', 'signup_completed'], is_truncated: false },
    });
    expect(runLive('ED207', snap)).toHaveLength(0);
  });

  it('reports one info finding for an unsupported event listing with a running experiment', () => {
    const snap = snapshot({ experiments: [runningDetail], metrics, warehouseEvents: 'unsupported' });
    const findings = runLive('ED207', snap);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('info');
    expect(findings[0]?.message).toContain('event listing not supported');
  });

  it('skips the unsupported note when no experiment is running', () => {
    const snap = snapshot({ experiments: [pausedKeylessDetail], metrics, warehouseEvents: 'unsupported' });
    expect(runLive('ED207', snap)).toHaveLength(0);
  });

  it('skips when the event listing is truncated', () => {
    const snap = snapshot({
      experiments: [runningDetail],
      metrics,
      warehouseEvents: { events: [], is_truncated: true },
    });
    expect(runLive('ED207', snap)).toHaveLength(0);
  });
});

describe('ED208', () => {
  it('reports an experiment flag with no active experiment', () => {
    const facts = emptyFacts({
      experimentFlagCalls: [expCall({ name: 'missing_flag', file: 'src/a.js', line: 2, column: 1 })],
    });
    const findings = runLive('ED208', snapshot({ experiments: [runningDetail] }), facts);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('warning');
    expect(findings[0]?.location).toEqual({ file: 'src/a.js', line: 2, column: 1 });
  });

  it('does not report a flag that matches an experiment', () => {
    const facts = emptyFacts({ experimentFlagCalls: [expCall({ name: 'pricing_cta' })] });
    expect(runLive('ED208', snapshot({ experiments: [runningDetail] }), facts)).toHaveLength(0);
  });
});

describe('ED209', () => {
  it('reports paused as warning and created as info', () => {
    const created = { ...pausedKeylessDetail, status: 'created' as const };
    const findings = runLive('ED209', snapshot({ experiments: [pausedKeylessDetail, created] }));
    expect(findings.map((f) => f.severity)).toEqual(['warning', 'info']);
    expect(findings[0]?.experiment?.name).toBe('Checkout test');
    expect(findings[0]?.fix).toContain('/start/');
  });

  it('does not report a running experiment', () => {
    expect(runLive('ED209', snapshot({ experiments: [runningDetail] }))).toHaveLength(0);
  });
});

describe('ED210', () => {
  it('reports a running experiment with no, disabled or zero rollout', () => {
    const rollout = runningDetail.experiment_rollout!;
    const noRollout = { ...runningDetail, experiment_rollout: null };
    const disabled = { ...runningDetail, experiment_rollout: { ...rollout, enabled: false } };
    const zero = { ...runningDetail, experiment_rollout: { ...rollout, rollout_percentage: 0 } };

    const findings = runLive('ED210', snapshot({ experiments: [noRollout, disabled, zero] }));
    expect(findings).toHaveLength(3);
    expect(findings.every((f) => f.severity === 'error')).toBe(true);
  });

  it('does not report a healthy rollout', () => {
    expect(runLive('ED210', snapshot({ experiments: [runningDetail] }))).toHaveLength(0);
  });
});

describe('ED211', () => {
  it('reports an experiment with no metric', () => {
    const findings = runLive('ED211', snapshot({ experiments: [{ ...runningDetail, metrics: [] }] }));
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('error');
  });

  it('does not report an experiment with a metric', () => {
    expect(runLive('ED211', snapshot({ experiments: [runningDetail] }))).toHaveLength(0);
  });
});

describe('ED212', () => {
  it('reports missing results or a missing payload for a running experiment', () => {
    const nullResults = snapshot({ experiments: [runningDetail], results: { 1: null } });
    expect(runLive('ED212', nullResults)).toHaveLength(1);

    const nullPayload: ResultsRecord = {
      as_of: null,
      last_error_at: null,
      refresh_requested_at: null,
      is_final: false,
      payload: null,
    };
    const snap = snapshot({ experiments: [runningDetail], results: { 1: nullPayload } });
    expect(runLive('ED212', snap)).toHaveLength(1);
    expect(runLive('ED212', snap)[0]?.fix).toContain('/results/refresh/');
  });

  it('does not report computed results', () => {
    const snap = snapshot({ experiments: [runningDetail], results: { 1: populatedResults } });
    expect(runLive('ED212', snap)).toHaveLength(0);
  });
});

describe('ED213', () => {
  it('reports one finding per experiment with per-variant n', () => {
    const rec: ResultsRecord = {
      as_of: '2026-11-27T12:00:00Z',
      last_error_at: null,
      refresh_requested_at: null,
      is_final: false,
      payload: {
        srm_p_value: null,
        metrics: [
          {
            metric_id: 1,
            variants: {
              control: { n: 12, sum: 1, sum_squares: 1 },
              annual_first: { n: 9, sum: 1, sum_squares: 1 },
            },
            inference: {},
          },
        ],
      },
    };
    const findings = runLive('ED213', snapshot({ experiments: [runningDetail], results: { 1: rec } }));
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('info');
    expect(findings[0]?.message).toContain('control n=12, annual_first n=9');
  });

  it('does not report when every variant has at least 50 identities', () => {
    const snap = snapshot({ experiments: [runningDetail], results: { 1: populatedResults } });
    expect(runLive('ED213', snap)).toHaveLength(0);
  });
});

describe('ED214', () => {
  it('reports an SRM p-value below the warning threshold', () => {
    const rec: ResultsRecord = {
      as_of: '2026-11-27T12:00:00Z',
      last_error_at: null,
      refresh_requested_at: null,
      is_final: false,
      payload: { srm_p_value: 0.0001, metrics: [] },
    };
    const findings = runLive('ED214', snapshot({ experiments: [runningDetail], results: { 1: rec } }));
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.message).toContain('0.0001');
  });

  it('does not report null or healthy SRM values', () => {
    const nullSrm = snapshot({ experiments: [runningDetail], results: { 1: populatedResults } });
    expect(runLive('ED214', nullSrm)).toHaveLength(0);

    const healthy: ResultsRecord = {
      as_of: '2026-11-27T12:00:00Z',
      last_error_at: null,
      refresh_requested_at: null,
      is_final: false,
      payload: { srm_p_value: 0.5, metrics: [] },
    };
    expect(runLive('ED214', snapshot({ experiments: [runningDetail], results: { 1: healthy } }))).toHaveLength(0);
  });
});

describe('ED215', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-27T13:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports the winning variant with lift and CI from populated results', () => {
    const findings = runLive('ED215', snapshot({ experiments: [runningDetail], results: { 1: populatedResults } }));
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('info');
    expect(findings[0]?.message).toContain('annual_first');
    expect(findings[0]?.message).toContain('+347.8%');
    expect(findings[0]?.experiment).toEqual({ id: 1, name: 'Pricing CTA test' });
  });

  it('does not report when no variant reaches 95% chance to win', () => {
    const rec: ResultsRecord = {
      as_of: '2026-11-27T12:00:00Z',
      last_error_at: null,
      refresh_requested_at: null,
      is_final: false,
      payload: {
        srm_p_value: null,
        metrics: [
          {
            metric_id: 1,
            variants: {
              control: { n: 136, sum: 10, sum_squares: 10 },
              annual_first: { n: 164, sum: 54, sum_squares: 54 },
            },
            inference: {
              annual_first: { lift: 3.478, ci_low: 0.62, ci_high: 6.33, chance_to_win: 0.5 },
            },
          },
        ],
      },
    };
    expect(runLive('ED215', snapshot({ experiments: [runningDetail], results: { 1: rec } }))).toHaveLength(0);
  });
});

describe('ED214/ED215 SRM exclusion', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-27T13:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports ED214 only for the SRM experiment and ED215 only for the boundary experiment', () => {
    const srm = experimentCopy(11);
    const boundary = experimentCopy(12);
    const snap = snapshot({
      experiments: [srm, boundary],
      results: {
        11: resultsRecord(winningPayload(0.0001, 0.99)),
        12: resultsRecord(winningPayload(0.001, 0.95)),
      },
    });

    expect(runLive('ED214', snap).map((finding) => finding.experiment?.id)).toEqual([11]);
    expect(runLive('ED215', snap).map((finding) => finding.experiment?.id)).toEqual([12]);
  });

  it('still suppresses ED215 for the SRM experiment when ED214 is configured off', () => {
    const srm = experimentCopy(11);
    const boundary = experimentCopy(12);
    const snap = snapshot({
      experiments: [srm, boundary],
      results: {
        11: resultsRecord(winningPayload(0.0001, 0.99)),
        12: resultsRecord(winningPayload(0.001, 0.95)),
      },
    });

    const findings = runRules(null, snap, { ED214: 'off' });
    expect(findings.filter((finding) => finding.ruleId === 'ED214')).toHaveLength(0);
    expect(findings.filter((finding) => finding.ruleId === 'ED215').map((finding) => finding.experiment?.id)).toEqual([12]);
  });

  it('treats zero as an SRM p-value', () => {
    const srm = experimentCopy(11);
    const snap = snapshot({ experiments: [srm], results: { 11: resultsRecord(winningPayload(0, 0.99)) } });

    expect(runLive('ED214', snap)).toHaveLength(1);
    expect(runLive('ED215', snap)).toHaveLength(0);
  });
});

describe('ED216', () => {
  const stale: ResultsRecord = {
    as_of: '2026-11-26T12:00:00Z',
    last_error_at: null,
    refresh_requested_at: null,
    is_final: false,
    payload: null,
  };

  it('reports results older than 24h for a running experiment', () => {
    const rules = createLiveRules(() => new Date('2026-11-28T12:00:00Z'));
    const ctx: RuleContext = {
      facts: null,
      snapshot: snapshot({ experiments: [runningDetail], results: { 1: stale } }),
    };
    const findings = rules.find((rule) => rule.id === 'ED216')!.run(ctx);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('info');
    expect(findings[0]?.message).toContain('2026-11-26T12:00:00Z');
  });

  it('does not report fresh results', () => {
    const rules = createLiveRules(() => new Date('2026-11-28T12:00:00Z'));
    const fresh = { ...stale, as_of: '2026-11-28T11:00:00Z' };
    const ctx: RuleContext = {
      facts: null,
      snapshot: snapshot({ experiments: [runningDetail], results: { 1: fresh } }),
    };
    expect(rules.find((rule) => rule.id === 'ED216')!.run(ctx)).toHaveLength(0);
  });

  it('does not report when as_of is null', () => {
    const rules = createLiveRules(() => new Date('2026-11-28T12:00:00Z'));
    const ctx: RuleContext = {
      facts: null,
      snapshot: snapshot({ experiments: [runningDetail], results: { 1: { ...stale, as_of: null } } }),
    };
    expect(rules.find((rule) => rule.id === 'ED216')!.run(ctx)).toHaveLength(0);
  });
});

describe('ED215/ED216 staleness boundary', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-27T13:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports ED216 only for the >24h record and ED215 only for the exactly-24h record', () => {
    const staleId = 21;
    const boundaryId = 22;
    const snap = snapshot({
      experiments: [experimentCopy(staleId), experimentCopy(boundaryId)],
      results: {
        [staleId]: { ...resultsRecord(winningPayload(null, 0.99)), as_of: '2026-11-26T12:00:00Z' },
        [boundaryId]: { ...resultsRecord(winningPayload(null, 0.99)), as_of: '2026-11-26T13:00:00Z' },
      },
    });

    expect(runLive('ED216', snap).map((finding) => finding.experiment?.id)).toEqual([staleId]);
    expect(runLive('ED215', snap).map((finding) => finding.experiment?.id)).toEqual([boundaryId]);
  });

  it('suppresses only the stale ED216 when ED216 is configured off', () => {
    const staleId = 23;
    const boundaryId = 24;
    const snap = snapshot({
      experiments: [experimentCopy(staleId), experimentCopy(boundaryId)],
      results: {
        [staleId]: { ...resultsRecord(winningPayload(null, 0.99)), as_of: '2026-11-26T12:00:00Z' },
        [boundaryId]: { ...resultsRecord(winningPayload(null, 0.99)), as_of: '2026-11-26T13:00:00Z' },
      },
    });

    const findings = runRules(null, snap, { ED216: 'off' });
    expect(findings.filter((finding) => finding.ruleId === 'ED216')).toHaveLength(0);
    expect(
      findings
        .filter((finding) => finding.ruleId === 'ED215')
        .map((finding) => finding.experiment?.id),
    ).toEqual([boundaryId]);
  });

  it('shares one clock sample per context, then resamples for a new context', () => {
    let calls = 0;
    const rules = createLiveRules(() => {
      const value =
        calls === 0
          ? new Date('2026-11-27T13:00:00.000Z')
          : new Date('2026-11-27T13:00:00.001Z');
      calls += 1;
      return value;
    });

    const experiment = experimentCopy(31);
    const snap = snapshot({
      experiments: [experiment],
      results: {
        31: { ...resultsRecord(winningPayload(null, 0.99)), as_of: '2026-11-26T13:00:00.000Z' },
      },
    });

    const ctx: RuleContext = { facts: null, snapshot: snap };
    const ed215 = rules.find((rule) => rule.id === 'ED215')!;
    const ed216 = rules.find((rule) => rule.id === 'ED216')!;
    expect(ed215.run(ctx).map((finding) => finding.experiment?.id)).toEqual([31]);
    expect(ed216.run(ctx)).toHaveLength(0);

    const ctx2: RuleContext = { facts: null, snapshot: snap };
    expect(ed215.run(ctx2)).toHaveLength(0);
    expect(ed216.run(ctx2).map((finding) => finding.experiment?.id)).toEqual([31]);
    expect(calls).toBeGreaterThanOrEqual(2);
  });
});

describe('findingsForApiError', () => {
  it('maps unreachable to ED201 without leaking the key', () => {
    const err = apiError('unreachable', undefined, 'ETIMEDOUT');
    const findings = findingsForApiError(err, 'http://localhost:8000/api/v1/');
    expect(findings).toHaveLength(1);
    expect(findings[0]?.ruleId).toBe('ED201');
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.title).toBe('Cannot reach Flagsmith');
    expect(findings[0]?.message).toContain('localhost:8000');
    expect(findings[0]?.message).toContain('ETIMEDOUT');
    expect(JSON.stringify(findings)).not.toContain(KEY);
  });

  it('maps unauthorized to ED201 and mentions the Api-Key requirement', () => {
    const findings = findingsForApiError(apiError('unauthorized', 401), 'http://localhost:8000/api/v1/');
    expect(findings[0]?.ruleId).toBe('ED201');
    expect(findings[0]?.message).toContain('Organisation API key');
    expect(findings[0]?.message).toContain('`Api-Key`');
  });

  it('maps http to ED201', () => {
    const findings = findingsForApiError(apiError('http', 500), 'http://localhost:8000/api/v1/');
    expect(findings[0]?.ruleId).toBe('ED201');
    expect(findings[0]?.message).toContain('500');
  });

  it('maps environment-not-found to ED202', () => {
    const findings = findingsForApiError(apiError('environment-not-found', 404), 'http://localhost:8000/api/v1/');
    expect(findings[0]?.ruleId).toBe('ED202');
    expect(findings[0]?.message).toContain('environment key not found');
    expect(findings[0]?.fix).toContain('FLAGSMITH_ENVIRONMENT_KEY');
  });

  it('maps forbidden to ED202 with the experimentation fix', () => {
    const findings = findingsForApiError(apiError('forbidden', 403), 'http://localhost:8000/api/v1/');
    expect(findings[0]?.ruleId).toBe('ED202');
    expect(findings[0]?.fix).toContain('EXPERIMENTATION_ENABLED=true');
    expect(findings[0]?.fix).toContain('admin');
  });

  it('maps a non-ApiError to ED201', () => {
    const findings = findingsForApiError(new Error('boom'), 'http://localhost:8000/api/v1/');
    expect(findings[0]?.ruleId).toBe('ED201');
    expect(findings[0]?.message).toContain('boom');
  });
});
