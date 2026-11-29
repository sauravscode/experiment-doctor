import type {
  ExperimentDetail,
  ExperimentMetricLink,
  LiveSnapshot,
  Metric,
  ResultsPayload,
  ResultsRecord,
} from '../api/types.js';
import { ApiError } from '../api/client.js';
import { levenshtein } from './levenshtein.js';
import { DOCS } from './static.js';
import type { Finding, Location, Rule, RuleContext, Severity } from './types.js';

function loc(file: string, line: number, column: number): Location {
  return { file, line, column };
}

function experimentRef(experiment: ExperimentDetail): { id: number; name: string } {
  return { id: experiment.id, name: experiment.name };
}

function metricFor(snapshot: LiveSnapshot, metricId: number): Metric | undefined {
  return snapshot.metrics.find((metric) => metric.id === metricId);
}

function eventForLink(snapshot: LiveSnapshot, link: ExperimentMetricLink): string | null {
  return metricFor(snapshot, link.metric)?.definition.event ?? null;
}

/**
 * Shared by ED214 and ED215: a present, validated payload shows a sample ratio
 * mismatch when the SRM p-value is below Flagsmith's warning threshold.
 */
function hasSampleRatioMismatch(payload: ResultsPayload): boolean {
  return payload.srm_p_value !== null && payload.srm_p_value < 0.001;
}

function makeFinding(
  ruleId: string,
  severity: Severity,
  title: string,
  message: string,
  fix: string,
  extra: { docsUrl?: string; location?: Location; experiment?: { id: number; name: string } } = {},
): Finding {
  const finding: Finding = { ruleId, severity, title, message, fix };
  if (extra.docsUrl !== undefined) finding.docsUrl = extra.docsUrl;
  if (extra.location !== undefined) finding.location = extra.location;
  if (extra.experiment !== undefined) finding.experiment = extra.experiment;
  return finding;
}

/**
 * Maps a client/ApiError to the ED201/ED202 findings described in the rule
 * catalogue. The API key is never included (ApiError messages already carry
 * only host, path and status/reason).
 */
export function findingsForApiError(err: unknown, apiUrl: string): Finding[] {
  if (err instanceof ApiError) {
    if (err.kind === 'environment-not-found') {
      return [
        makeFinding(
          'ED202',
          'error',
          'Experimentation API unavailable',
          `environment key not found: ${err.message}`,
          "Check FLAGSMITH_ENVIRONMENT_KEY — it must be the environment's client-side key (Environment.api_key).",
          { docsUrl: DOCS.SELF },
        ),
      ];
    }

    if (err.kind === 'forbidden') {
      return [
        makeFinding(
          'ED202',
          'error',
          'Experimentation API unavailable',
          `Experimentation API unavailable: ${err.message}`,
          'Set EXPERIMENTATION_ENABLED=true on the API container and ensure the key is an admin Organisation API key. The environment key may not belong to this organisation.',
          { docsUrl: DOCS.SELF },
        ),
      ];
    }

    const note =
      err.kind === 'unauthorized'
        ? ' The key must be an Organisation API key, sent as `Api-Key`.'
        : '';
    return [
      makeFinding(
        'ED201',
        'error',
        'Cannot reach Flagsmith',
        `${err.message}${note}`,
        'Check FLAGSMITH_API_URL and the Organisation API key.',
      ),
    ];
  }

  const reason = err instanceof Error ? err.message : String(err);
  return [
    makeFinding(
      'ED201',
      'error',
      'Cannot reach Flagsmith',
      `Cannot reach Flagsmith at ${apiUrl}: ${reason}`,
      'Check FLAGSMITH_API_URL and the Organisation API key.',
    ),
  ];
}

function valueLabel(value: string | number | boolean | null): string {
  return value === null ? 'unknown' : String(value);
}

export function createLiveRules(now: () => Date = () => new Date()): Rule[] {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const referenceTimes = new WeakMap<RuleContext, number>();

  /** One clock sample per `runRules` invocation, shared by ED215 and ED216. */
  function referenceTime(ctx: RuleContext): number {
    const cached = referenceTimes.get(ctx);
    if (cached !== undefined) return cached;
    const sampled = now().getTime();
    referenceTimes.set(ctx, sampled);
    return sampled;
  }

  /** True when a present record's parseable `as_of` is strictly older than 24h. */
  function isStale(record: ResultsRecord, ctx: RuleContext): boolean {
    if (record.as_of === null) return false;
    const asOf = Date.parse(record.as_of);
    if (Number.isNaN(asOf)) return false;
    return referenceTime(ctx) - asOf > DAY_MS;
  }

  const ED111: Rule = {
    id: 'ED111',
    title: 'Experiment flag read without recording exposure',
    defaultSeverity: 'warning',
    docsUrl: DOCS.RUN,
    requires: 'scan+live',
    run(ctx: RuleContext): Finding[] {
      const facts = ctx.facts;
      const snapshot = ctx.snapshot;
      if (facts === null || snapshot === null) return [];

      const findings: Finding[] = [];
      for (const experiment of snapshot.experiments) {
        const featureName = experiment.feature.name;
        if (facts.experimentFlagCalls.some((call) => call.name === featureName)) continue;
        const firstRead = facts.flagReadCalls.find((call) => call.name === featureName);
        if (firstRead === undefined) continue;

        findings.push(
          makeFinding(
            'ED111',
            'warning',
            'Experiment flag read without recording exposure',
            `Flag \`${featureName}\` is read with a normal flag read in ${firstRead.file}:${firstRead.line} but never through an experiment call, so no exposure is recorded.`,
            'Use `getExperimentFlag()` / `useExperiment()` or call `trackExposureEvent()`.',
            { docsUrl: DOCS.RUN, location: loc(firstRead.file, firstRead.line, firstRead.column), experiment: experimentRef(experiment) },
          ),
        );
      }
      return findings;
    },
  };

  const ED203: Rule = {
    id: 'ED203',
    title: 'No warehouse connected',
    defaultSeverity: 'error',
    docsUrl: DOCS.WAREHOUSE,
    requires: 'live',
    run(ctx: RuleContext): Finding[] {
      const snapshot = ctx.snapshot;
      if (snapshot === null) return [];
      if (snapshot.warehouses.length > 0) return [];

      return [
        makeFinding(
          'ED203',
          'error',
          'No warehouse connected',
          'No warehouse is connected to this environment.',
          'Environment Settings > Warehouse > enable (self-hosted: "Flagsmith database"). The ingestion service rejects events otherwise.',
          { docsUrl: DOCS.WAREHOUSE },
        ),
      ];
    },
  };

  const ED204: Rule = {
    id: 'ED204',
    title: 'Warehouse not connected',
    defaultSeverity: 'warning',
    docsUrl: DOCS.WAREHOUSE,
    requires: 'live',
    run(ctx: RuleContext): Finding[] {
      const snapshot = ctx.snapshot;
      if (snapshot === null) return [];

      const findings: Finding[] = [];
      for (const warehouse of snapshot.warehouses) {
        let severity: Severity | null = null;
        if (warehouse.status === 'errored') severity = 'error';
        else if (warehouse.status === 'created' || warehouse.status === 'pending_connection') severity = 'warning';
        if (severity === null) continue;

        const detail = warehouse.status_detail === null ? '' : ` — ${warehouse.status_detail}`;
        findings.push(
          makeFinding(
            'ED204',
            severity,
            'Warehouse not connected',
            `Warehouse "${warehouse.name}" is not connected (status: ${warehouse.status}${detail}).`,
            'Fix the credentials, or wait (the first event can take hours on external warehouses).',
            { docsUrl: DOCS.WAREHOUSE },
          ),
        );
      }
      return findings;
    },
  };

  const ED205: Rule = {
    id: 'ED205',
    title: 'Variation has no key',
    defaultSeverity: 'error',
    docsUrl: DOCS.RUN,
    requires: 'live',
    run(ctx: RuleContext): Finding[] {
      const snapshot = ctx.snapshot;
      if (snapshot === null) return [];

      const findings: Finding[] = [];
      for (const experiment of snapshot.experiments) {
        for (const option of experiment.feature.multivariate_options) {
          if (option.key !== null && option.key !== '') continue;
          const value = option.string_value ?? option.integer_value ?? option.boolean_value;
          findings.push(
            makeFinding(
              'ED205',
              'error',
              'Variation has no key',
              `Variation "${valueLabel(value)}" on experiment "${experiment.name}" has no key.`,
              'Set a key on the variation (variations created through the API without a key are not counted).',
              { docsUrl: DOCS.RUN, experiment: experimentRef(experiment) },
            ),
          );
        }
      }
      return findings;
    },
  };

  const ED206: Rule = {
    id: 'ED206',
    title: 'Metric event never tracked in code',
    defaultSeverity: 'error',
    docsUrl: DOCS.METRICS,
    requires: 'scan+live',
    run(ctx: RuleContext): Finding[] {
      const facts = ctx.facts;
      const snapshot = ctx.snapshot;
      if (facts === null || snapshot === null) return [];

      const hasDynamicTrack = facts.trackEventCalls.some((call) => call.name === null);
      const findings: Finding[] = [];

      for (const experiment of snapshot.experiments) {
        for (const link of experiment.metrics) {
          const metric = metricFor(snapshot, link.metric);
          if (metric === undefined) continue;
          const event = metric.definition.event;

          if (facts.trackEventCalls.some((call) => call.name === event)) continue;

          let best: { name: string; file: string; line: number; column: number; distance: number } | undefined;
          for (const call of facts.trackEventCalls) {
            if (call.name === null) continue;
            const distance = levenshtein(call.name, event);
            const caseInsensitive = call.name.toLowerCase() === event.toLowerCase();
            if (!caseInsensitive && distance > 2) continue;
            if (best === undefined || distance < best.distance) {
              best = { name: call.name, file: call.file, line: call.line, column: call.column, distance };
            }
          }

          const severity: Severity = hasDynamicTrack ? 'warning' : 'error';
          let message = `Metric event \`${event}\` (metric "${metric.name}", experiment "${experiment.name}") is never tracked in code; unmatched events are silently ignored.`;
          if (hasDynamicTrack) message += ' A dynamic event name may match.';
          let location: Location | undefined;
          if (best !== undefined) {
            message += ` Did you mean "${best.name}" at ${best.file}:${best.line}?`;
            location = loc(best.file, best.line, best.column);
          }

          findings.push(
            makeFinding(
              'ED206',
              severity,
              'Metric event never tracked in code',
              message,
              'Rename the code event or metric event so they match exactly; unmatched events are silently ignored.',
              { docsUrl: DOCS.METRICS, location, experiment: experimentRef(experiment) },
            ),
          );
        }
      }
      return findings;
    },
  };

  const ED207: Rule = {
    id: 'ED207',
    title: 'Metric event never received',
    defaultSeverity: 'warning',
    docsUrl: DOCS.RUN,
    requires: 'live',
    run(ctx: RuleContext): Finding[] {
      const snapshot = ctx.snapshot;
      if (snapshot === null) return [];

      const findings: Finding[] = [];
      if (snapshot.warehouseEvents === 'unsupported') {
        if (snapshot.experiments.some((experiment) => experiment.status === 'running')) {
          findings.push(
            makeFinding(
              'ED207',
              'info',
              'Metric event never received',
              'event listing not supported for this warehouse; skipped',
              'Check that the app runs the code path, events are flushed, and the events URL points at this instance.',
              { docsUrl: DOCS.RUN },
            ),
          );
        }
        return findings;
      }

      if (snapshot.warehouseEvents === null || snapshot.warehouseEvents.is_truncated) return findings;

      const received = snapshot.warehouseEvents.events;
      for (const experiment of snapshot.experiments) {
        if (experiment.status !== 'running') continue;
        for (const link of experiment.metrics) {
          const event = eventForLink(snapshot, link);
          if (event === null || received.includes(event)) continue;
          findings.push(
            makeFinding(
              'ED207',
              'warning',
              'Metric event never received',
              `Metric event \`${event}\` for experiment "${experiment.name}" has not been received by the warehouse.`,
              'Check that the app runs the code path, events are flushed, and the events URL points at this instance.',
              { docsUrl: DOCS.RUN, experiment: experimentRef(experiment) },
            ),
          );
        }
      }
      return findings;
    },
  };

  const ED208: Rule = {
    id: 'ED208',
    title: 'Code reads an experiment flag that has no active experiment',
    defaultSeverity: 'warning',
    docsUrl: DOCS.CREATE,
    requires: 'scan+live',
    run(ctx: RuleContext): Finding[] {
      const facts = ctx.facts;
      const snapshot = ctx.snapshot;
      if (facts === null || snapshot === null) return [];

      const featureNames = new Set(snapshot.experiments.map((experiment) => experiment.feature.name));
      const findings: Finding[] = [];
      for (const call of facts.experimentFlagCalls) {
        if (call.name === null || featureNames.has(call.name)) continue;
        findings.push(
          makeFinding(
            'ED208',
            'warning',
            'Code reads an experiment flag that has no active experiment',
            `\`${call.name}\` is read as an experiment flag in ${call.file}:${call.line} but no non-completed experiment exists for it.`,
            'Create/start the experiment, or use a normal flag read.',
            { docsUrl: DOCS.CREATE, location: loc(call.file, call.line, call.column) },
          ),
        );
      }
      return findings;
    },
  };

  const ED209: Rule = {
    id: 'ED209',
    title: 'Experiment not running',
    defaultSeverity: 'info',
    docsUrl: DOCS.CREATE,
    requires: 'live',
    run(ctx: RuleContext): Finding[] {
      const snapshot = ctx.snapshot;
      if (snapshot === null) return [];

      const findings: Finding[] = [];
      for (const experiment of snapshot.experiments) {
        let severity: Severity | null = null;
        if (experiment.status === 'created') severity = 'info';
        else if (experiment.status === 'paused') severity = 'warning';
        if (severity === null) continue;

        findings.push(
          makeFinding(
            'ED209',
            severity,
            'Experiment not running',
            `Experiment "${experiment.name}" is ${experiment.status}.`,
            `POST ${snapshot.apiUrl}environments/${encodeURIComponent(snapshot.environmentKey)}/experiments/${experiment.id}/start/ (or the Start button in the dashboard).`,
            { docsUrl: DOCS.CREATE, experiment: experimentRef(experiment) },
          ),
        );
      }
      return findings;
    },
  };

  const ED210: Rule = {
    id: 'ED210',
    title: 'Experiment enrols nobody',
    defaultSeverity: 'error',
    docsUrl: DOCS.CREATE,
    requires: 'live',
    run(ctx: RuleContext): Finding[] {
      const snapshot = ctx.snapshot;
      if (snapshot === null) return [];

      const findings: Finding[] = [];
      for (const experiment of snapshot.experiments) {
        if (experiment.status !== 'running') continue;
        const rollout = experiment.experiment_rollout;
        const fails =
          rollout === null || rollout.enabled === false || rollout.rollout_percentage === 0;
        if (!fails) continue;

        const reason =
          rollout === null ? 'has no rollout configured' : rollout.enabled === false ? 'has its rollout disabled' : 'has a 0% rollout';
        findings.push(
          makeFinding(
            'ED210',
            'error',
            'Experiment enrols nobody',
            `Experiment "${experiment.name}" is running but ${reason}.`,
            'Edit the rollout percentage (allowed while running).',
            { docsUrl: DOCS.CREATE, experiment: experimentRef(experiment) },
          ),
        );
      }
      return findings;
    },
  };

  const ED211: Rule = {
    id: 'ED211',
    title: 'Experiment has no metric',
    defaultSeverity: 'error',
    docsUrl: DOCS.CREATE,
    requires: 'live',
    run(ctx: RuleContext): Finding[] {
      const snapshot = ctx.snapshot;
      if (snapshot === null) return [];

      const findings: Finding[] = [];
      for (const experiment of snapshot.experiments) {
        if (experiment.metrics.length > 0) continue;
        findings.push(
          makeFinding(
            'ED211',
            'error',
            'Experiment has no metric',
            `Experiment "${experiment.name}" has no primary metric.`,
            'Experiments need a primary metric; create a new experiment with one (metrics cannot be changed after creation).',
            { docsUrl: DOCS.CREATE, experiment: experimentRef(experiment) },
          ),
        );
      }
      return findings;
    },
  };

  const ED212: Rule = {
    id: 'ED212',
    title: 'Results not computed yet',
    defaultSeverity: 'info',
    docsUrl: DOCS.ANALYSE,
    requires: 'live',
    run(ctx: RuleContext): Finding[] {
      const snapshot = ctx.snapshot;
      if (snapshot === null) return [];

      const findings: Finding[] = [];
      for (const experiment of snapshot.experiments) {
        if (experiment.status !== 'running') continue;
        const record = snapshot.results[experiment.id];
        if (record !== undefined && record !== null && record.payload !== null) continue;

        findings.push(
          makeFinding(
            'ED212',
            'info',
            'Results not computed yet',
            `Results for experiment "${experiment.name}" have not been computed yet.`,
            `Click "Refresh results" in the dashboard or POST ${snapshot.apiUrl}environments/${encodeURIComponent(snapshot.environmentKey)}/experiments/${experiment.id}/results/refresh/ (max once per 5 min).`,
            { docsUrl: DOCS.ANALYSE, experiment: experimentRef(experiment) },
          ),
        );
      }
      return findings;
    },
  };

  const ED213: Rule = {
    id: 'ED213',
    title: 'Collecting data',
    defaultSeverity: 'info',
    docsUrl: DOCS.ANALYSE,
    requires: 'live',
    run(ctx: RuleContext): Finding[] {
      const snapshot = ctx.snapshot;
      if (snapshot === null) return [];

      const findings: Finding[] = [];
      for (const experiment of snapshot.experiments) {
        const record = snapshot.results[experiment.id];
        if (record === undefined || record === null || record.payload === null) continue;

        const firstMetric = record.payload.metrics.find((metric) =>
          Object.values(metric.variants).some((variant) => variant.n < 50),
        );
        if (firstMetric === undefined) continue;

        const parts = Object.entries(firstMetric.variants).map(
          ([key, variant]) => `${key} n=${variant.n}`,
        );
        findings.push(
          makeFinding(
            'ED213',
            'info',
            'Collecting data',
            `Experiment "${experiment.name}" is still collecting data (${parts.join(', ')}).`,
            'Keep the experiment running; results show from 50 identities per variant.',
            { docsUrl: DOCS.ANALYSE, experiment: experimentRef(experiment) },
          ),
        );
      }
      return findings;
    },
  };

  const ED214: Rule = {
    id: 'ED214',
    title: 'Sample ratio mismatch',
    defaultSeverity: 'error',
    docsUrl: DOCS.ANALYSE,
    requires: 'live',
    run(ctx: RuleContext): Finding[] {
      const snapshot = ctx.snapshot;
      if (snapshot === null) return [];

      const findings: Finding[] = [];
      for (const experiment of snapshot.experiments) {
        const record = snapshot.results[experiment.id];
        if (record === undefined || record === null || record.payload === null) continue;
        if (!hasSampleRatioMismatch(record.payload)) continue;
        const pValue = record.payload.srm_p_value;

        findings.push(
          makeFinding(
            'ED214',
            'error',
            'Sample ratio mismatch',
            `Experiment "${experiment.name}" has a sample ratio mismatch (SRM p-value ${pValue}).`,
            'Traffic did not split as configured; do not act on results. Check that the same identifier is used everywhere and for bots/caching.',
            { docsUrl: DOCS.ANALYSE, experiment: experimentRef(experiment) },
          ),
        );
      }
      return findings;
    },
  };

  function signedPercent(value: number): string {
    const percent = (value * 100).toFixed(1);
    return value < 0 ? `${percent}%` : `+${percent}%`;
  }

  const ED215: Rule = {
    id: 'ED215',
    title: 'Winner ready to ship',
    defaultSeverity: 'info',
    docsUrl: DOCS.ANALYSE,
    requires: 'live',
    run(ctx: RuleContext): Finding[] {
      const snapshot = ctx.snapshot;
      if (snapshot === null) return [];

      const findings: Finding[] = [];
      for (const experiment of snapshot.experiments) {
        const record = snapshot.results[experiment.id];
        if (record === undefined || record === null || record.payload === null) continue;
        if (experiment.status === 'running' && isStale(record, ctx)) continue;
        if (hasSampleRatioMismatch(record.payload)) continue;

        const firstLink = experiment.metrics[0];
        if (firstLink === undefined) continue;
        const metricResult = record.payload.metrics.find(
          (metric) => metric.metric_id === firstLink.metric,
        );
        if (metricResult === undefined) continue;

        for (const [key, inference] of Object.entries(metricResult.inference)) {
          if (inference === null || inference.chance_to_win < 0.95) continue;
          const chance = `${(inference.chance_to_win * 100).toFixed(1)}%`;
          const ci = `[${signedPercent(inference.ci_low)}, ${signedPercent(inference.ci_high)}]`;
          findings.push(
            makeFinding(
              'ED215',
              'info',
              'Winner ready to ship',
              `Variant "${key}" in experiment "${experiment.name}" has a ${chance} chance to beat control (lift ${signedPercent(inference.lift)}, CI ${ci}).`,
              'End the experiment, set the flag so everyone gets the winner, then remove the losing variations.',
              { docsUrl: DOCS.ANALYSE, experiment: experimentRef(experiment) },
            ),
          );
        }
      }
      return findings;
    },
  };

  const ED216: Rule = {
    id: 'ED216',
    title: 'Results are stale',
    defaultSeverity: 'info',
    docsUrl: DOCS.ANALYSE,
    requires: 'live',
    run(ctx: RuleContext): Finding[] {
      const snapshot = ctx.snapshot;
      if (snapshot === null) return [];

      const findings: Finding[] = [];
      for (const experiment of snapshot.experiments) {
        if (experiment.status !== 'running') continue;
        const record = snapshot.results[experiment.id];
        if (record === undefined || record === null || record.as_of === null) continue;
        if (!isStale(record, ctx)) continue;

        findings.push(
          makeFinding(
            'ED216',
            'info',
            'Results are stale',
            `Results for experiment "${experiment.name}" are stale (as of ${record.as_of}).`,
            'Refresh results.',
            { docsUrl: DOCS.ANALYSE, experiment: experimentRef(experiment) },
          ),
        );
      }
      return findings;
    },
  };

  return [
    ED111,
    ED203,
    ED204,
    ED205,
    ED206,
    ED207,
    ED208,
    ED209,
    ED210,
    ED211,
    ED212,
    ED213,
    ED214,
    ED215,
    ED216,
  ];
}
