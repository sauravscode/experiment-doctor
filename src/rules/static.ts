import { lt, minVersion, validRange } from 'semver';
import type { Finding, Location, Rule, RuleContext } from './types.js';
import type { CodeFacts } from '../scan/types.js';

/** Flagsmith docs URLs referenced by the rule catalogue. */
export const DOCS = {
  RUN: 'https://docs.flagsmith.com/experimentation/run-an-experiment',
  METRICS: 'https://docs.flagsmith.com/experimentation/create-metrics',
  CREATE: 'https://docs.flagsmith.com/experimentation/create-an-experiment',
  ANALYSE: 'https://docs.flagsmith.com/experimentation/analyse-an-experiment',
  WAREHOUSE: 'https://docs.flagsmith.com/experimentation/connect-a-warehouse',
  SELF: 'https://docs.flagsmith.com/experimentation/self-hosting',
} as const;

function loc(file: string, line: number, column: number): Location {
  return { file, line, column };
}

function hasExperimentApiCalls(facts: CodeFacts): boolean {
  return facts.experimentFlagCalls.length + facts.trackEventCalls.length > 0;
}

/** semver.minVersion for a range, or null when the range is unparseable. */
function minVersionForRange(range: string): string | null {
  try {
    const valid = validRange(range);
    if (valid === null) return null;
    const mv = minVersion(valid);
    return mv === null ? null : mv.version;
  } catch {
    return null;
  }
}

const ED101: Rule = {
  id: 'ED101',
  title: 'Events are not enabled',
  defaultSeverity: 'error',
  docsUrl: DOCS.RUN,
  requires: 'scan',
  run(ctx: RuleContext): Finding[] {
    const facts = ctx.facts;
    if (facts === null) return [];
    if (!hasExperimentApiCalls(facts)) return [];

    const findings: Finding[] = [];
    for (const init of facts.clientInits) {
      if (init.enableEvents === true || init.enableEvents === 'dynamic') continue;
      findings.push({
        ruleId: 'ED101',
        severity: 'error',
        title: 'Events are not enabled',
        message: `Events are ${init.enableEvents === false ? 'disabled' : 'not configured'} for the Flagsmith client in ${init.file}.`,
        fix: 'Add `enableEvents: true` to the client options. The Node SDK throws when events are disabled; the JS SDK silently no-ops.',
        docsUrl: DOCS.RUN,
        location: loc(init.file, init.line, init.column),
      });
    }
    return findings;
  },
};

const ED102: Rule = {
  id: 'ED102',
  title: 'Events will be sent to Flagsmith Cloud',
  defaultSeverity: 'error',
  docsUrl: DOCS.SELF,
  requires: 'scan',
  run(ctx: RuleContext): Finding[] {
    const facts = ctx.facts;
    if (facts === null) return [];

    const findings: Finding[] = [];
    for (const init of facts.clientInits) {
      if (init.enableEvents === false) continue;
      if (init.eventsApiUrl !== 'missing') continue;
      if (init.apiUrl === 'missing' || init.apiUrl === 'dynamic') continue;

      let url: URL;
      try {
        url = new URL(init.apiUrl);
      } catch {
        continue;
      }
      if (url.hostname === 'edge.api.flagsmith.com' || url.hostname === 'api.flagsmith.com') continue;

      const eventsApiUrl = `${url.origin}/api/`;
      findings.push({
        ruleId: 'ED102',
        severity: 'error',
        title: 'Events will be sent to Flagsmith Cloud',
        message: `Client in ${init.file} points at ${init.apiUrl}; with no events URL configured, events are sent to the default https://events.api.flagsmith.com/.`,
        fix: `Set \`eventProcessorConfig: { eventsApiUrl: '${eventsApiUrl}' }\` for the Flagsmith-database warehouse (or your ingestion service URL). The SDK default is https://events.api.flagsmith.com/.`,
        docsUrl: DOCS.SELF,
        location: loc(init.file, init.line, init.column),
      });
    }
    return findings;
  },
};

const ED103: Rule = {
  id: 'ED103',
  title: 'Events URL has an extra path',
  defaultSeverity: 'warning',
  docsUrl: DOCS.SELF,
  requires: 'scan',
  run(ctx: RuleContext): Finding[] {
    const facts = ctx.facts;
    if (facts === null) return [];

    const findings: Finding[] = [];
    for (const init of facts.clientInits) {
      if (init.eventsApiUrl === 'missing' || init.eventsApiUrl === 'dynamic') continue;

      let url: URL;
      try {
        url = new URL(init.eventsApiUrl);
      } catch {
        continue;
      }

      const path = url.pathname.replace(/\/+$/, '');
      if (!path.endsWith('/v1/events') && !path.endsWith('/api/v1')) continue;

      const eventsApiUrl = `${url.origin}/api/`;
      findings.push({
        ruleId: 'ED103',
        severity: 'warning',
        title: 'Events URL has an extra path',
        message: `Events URL ${init.eventsApiUrl} in ${init.file} includes a path the SDK appends itself.`,
        fix: `The SDK appends \`v1/events\`; use \`${eventsApiUrl}\`.`,
        docsUrl: DOCS.SELF,
        location: loc(init.file, init.line, init.column),
      });
    }
    return findings;
  },
};

const ED104: Rule = {
  id: 'ED104',
  title: 'Reserved event name',
  defaultSeverity: 'error',
  docsUrl: DOCS.RUN,
  requires: 'scan',
  run(ctx: RuleContext): Finding[] {
    const facts = ctx.facts;
    if (facts === null) return [];

    const findings: Finding[] = [];
    for (const call of facts.trackEventCalls) {
      if (call.name === null) continue;
      if (!call.name.startsWith('$')) continue;
      findings.push({
        ruleId: 'ED104',
        severity: 'error',
        title: 'Reserved event name',
        message: `Event name \`${call.name}\` in ${call.file} uses the reserved \`$\` prefix.`,
        fix: 'Rename the event; `$` is reserved (`$flag_exposure`). The Node SDK throws and the server rejects it.',
        docsUrl: DOCS.RUN,
        location: loc(call.file, call.line, call.column),
      });
    }
    return findings;
  },
};

const ED105: Rule = {
  id: 'ED105',
  title: 'No Flagsmith client initialisation found',
  defaultSeverity: 'info',
  docsUrl: DOCS.RUN,
  requires: 'scan',
  run(ctx: RuleContext): Finding[] {
    const facts = ctx.facts;
    if (facts === null) return [];

    const hasUsage =
      facts.clientInits.length > 0 ||
      facts.experimentFlagCalls.length > 0 ||
      facts.trackEventCalls.length > 0 ||
      facts.flagReadCalls.length > 0 ||
      facts.identifyCalls.length > 0 ||
      facts.flushCalls.length > 0 ||
      facts.dependencies.length > 0;

    if (!hasUsage) {
      return [
        {
          ruleId: 'ED105',
          severity: 'info',
          title: 'No Flagsmith client initialisation found',
          message: 'No Flagsmith SDK usage found',
          fix: 'The client options (enableEvents, apiUrl, eventsApiUrl) could not be verified because no Flagsmith SDK usage was found.',
          docsUrl: DOCS.RUN,
        },
      ];
    }

    if (hasExperimentApiCalls(facts) && facts.clientInits.length === 0) {
      return [
        {
          ruleId: 'ED105',
          severity: 'info',
          title: 'No Flagsmith client initialisation found',
          message:
            'Experiment API calls were found, but no Flagsmith client initialisation was found, so client options (enableEvents, apiUrl, eventsApiUrl) could not be verified.',
          fix: 'Add an explicit client initialisation (`new Flagsmith({...})` or `flagsmith.init({...})`); the client options (enableEvents, apiUrl, eventsApiUrl) could not be verified otherwise.',
          docsUrl: DOCS.RUN,
        },
      ];
    }

    return [];
  },
};

const ED106: Rule = {
  id: 'ED106',
  title: 'Dynamic name cannot be verified',
  defaultSeverity: 'info',
  requires: 'scan',
  run(ctx: RuleContext): Finding[] {
    const facts = ctx.facts;
    if (facts === null) return [];

    const findings: Finding[] = [];
    const record = (file: string, line: number, column: number): void => {
      findings.push({
        ruleId: 'ED106',
        severity: 'info',
        title: 'Dynamic name cannot be verified',
        message: `The name at ${file}:${line}:${column} is dynamic and cannot be verified.`,
        fix: 'Use a string literal or a same-file top-level `const` so the name can be checked.',
        location: loc(file, line, column),
      });
    };

    for (const call of facts.experimentFlagCalls) {
      if (call.name === null) record(call.file, call.line, call.column);
    }
    for (const call of facts.trackEventCalls) {
      if (call.name === null) record(call.file, call.line, call.column);
    }
    return findings;
  },
};

const ED107: Rule = {
  id: 'ED107',
  title: 'Experiment flags read without identify()',
  defaultSeverity: 'warning',
  docsUrl: DOCS.RUN,
  requires: 'scan',
  run(ctx: RuleContext): Finding[] {
    const facts = ctx.facts;
    if (facts === null) return [];

    const first = facts.experimentFlagCalls.find((call) => call.sdk === 'js' || call.sdk === 'react');
    if (first === undefined) return [];
    if (facts.identifyCalls.length > 0) return [];

    return [
      {
        ruleId: 'ED107',
        severity: 'warning',
        title: 'Experiment flags read without identify()',
        message: `Experiment flags are read in ${first.file} but identify() is never called.`,
        fix: 'Call `flagsmith.identify(userId)` before reading experiment flags; exposures are skipped for anonymous users.',
        docsUrl: DOCS.RUN,
        location: loc(first.file, first.line, first.column),
      },
    ];
  },
};

const ED108: Rule = {
  id: 'ED108',
  title: 'getExperimentFlag missing identifier (Node)',
  defaultSeverity: 'error',
  docsUrl: DOCS.RUN,
  requires: 'scan',
  run(ctx: RuleContext): Finding[] {
    const facts = ctx.facts;
    if (facts === null) return [];

    const findings: Finding[] = [];
    for (const call of facts.experimentFlagCalls) {
      if (call.kind !== 'getExperimentFlag') continue;
      if (call.sdk !== 'node') continue;
      if (call.argCount >= 2) continue;

      const flagName = call.name ?? '<flag>';
      findings.push({
        ruleId: 'ED108',
        severity: 'error',
        title: 'getExperimentFlag missing identifier (Node)',
        message: `\`getExperimentFlag('${flagName}')\` in ${call.file} is missing the user identifier.`,
        fix: `Pass the user identifier: \`getExperimentFlag('${flagName}', userId)\`.`,
        docsUrl: DOCS.RUN,
        location: loc(call.file, call.line, call.column),
      });
    }
    return findings;
  },
};

const ED109: Rule = {
  id: 'ED109',
  title: 'Events may be lost on exit (Node)',
  defaultSeverity: 'warning',
  docsUrl: DOCS.RUN,
  requires: 'scan',
  run(ctx: RuleContext): Finding[] {
    const facts = ctx.facts;
    if (facts === null) return [];

    const first = facts.clientInits.find((init) => init.sdk === 'node' && init.enableEvents === true);
    if (first === undefined) return [];
    if (facts.flushCalls.some((call) => call.sdk === 'node')) return [];

    return [
      {
        ruleId: 'ED109',
        severity: 'warning',
        title: 'Events may be lost on exit (Node)',
        message: `Events are enabled in ${first.file} but no \`close()\` or \`flushEvents()\` call was found before exit.`,
        fix: 'Call `await flagsmith.close()` (or `flushEvents()`) before the process exits; buffered events are dropped.',
        docsUrl: DOCS.RUN,
        location: loc(first.file, first.line, first.column),
      },
    ];
  },
};

const ED110: Rule = {
  id: 'ED110',
  title: 'Flagsmith SDK too old for Experimentation',
  defaultSeverity: 'error',
  docsUrl: DOCS.RUN,
  requires: 'scan',
  run(ctx: RuleContext): Finding[] {
    const facts = ctx.facts;
    if (facts === null) return [];

    const findings: Finding[] = [];
    for (const dep of facts.dependencies) {
      const isJsPackage = dep.name === '@flagsmith/flagsmith' || dep.name === 'flagsmith';
      const isNodePackage = dep.name === '@flagsmith/nodejs' || dep.name === 'flagsmith-nodejs';
      if (!isJsPackage && !isNodePackage) continue;

      let fires = false;
      let minimum = '12.4.0';
      if (dep.name === 'flagsmith-nodejs') {
        fires = true;
        minimum = '9.1.0';
      } else if (isJsPackage) {
        minimum = '12.4.0';
        const min = minVersionForRange(dep.range);
        fires = min !== null && lt(min, '12.4.0');
      } else {
        minimum = '9.1.0';
        const min = minVersionForRange(dep.range);
        fires = min !== null && lt(min, '9.1.0');
      }
      if (!fires) continue;

      const command = isJsPackage
        ? 'npm install @flagsmith/flagsmith@^12.4.0'
        : 'npm install @flagsmith/nodejs@^9.1.0';
      const renameNote = dep.name === 'flagsmith-nodejs' ? ' (the old name flagsmith-nodejs was renamed before 9.0.0)' : '';

      const message =
        dep.name === 'flagsmith-nodejs'
          ? `Dependency flagsmith-nodejs@${dep.range} in ${dep.packageJson} uses the pre-rename package name; Experimentation needs @flagsmith/nodejs 9.1.0 or later.`
          : `Dependency ${dep.name}@${dep.range} in ${dep.packageJson} allows versions below ${minimum}, the minimum for Experimentation.`;

      findings.push({
        ruleId: 'ED110',
        severity: 'error',
        title: 'Flagsmith SDK too old for Experimentation',
        message,
        fix: `${command}${renameNote}.`,
        docsUrl: DOCS.RUN,
        location: loc(dep.packageJson, dep.line, 1),
      });
    }
    return findings;
  },
};

export const staticRules: Rule[] = [
  ED101,
  ED102,
  ED103,
  ED104,
  ED105,
  ED106,
  ED107,
  ED108,
  ED109,
  ED110,
];
