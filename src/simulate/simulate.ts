import { Flag, Flagsmith } from '@flagsmith/nodejs';
import { mulberry32 } from './prng.js';

/** Usage/validation problems for the `simulate` command. The CLI maps these to exit code 2. */
export class SimulateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SimulateError';
  }
}

/**
 * The subset of the Flagsmith Node SDK the simulator needs. It is intentionally
 * narrow so unit tests can inject a fake client without touching the network.
 */
export interface SimClient {
  getExperimentFlag(
    name: string,
    identifier: string,
  ): Promise<{
    variant?: string | null;
    experiment?: { inExperiment?: boolean } | null;
  }>;
  trackEvent(event: string, opts: { identifier: string }): unknown;
  close(): Promise<unknown>;
}

export interface SimulateOptions {
  flag: string;
  event: string;
  users: number;
  rates: Record<string, number>;
  defaultRate?: number;
  prefix: string;
  seed: number;
}

export interface ParsedSimulateArgs {
  options: SimulateOptions;
  environmentKey: string;
  sdkApiUrl: string;
  eventsUrl: string;
  yes: boolean;
}

/** The raw values handed to the CLI `simulate` command (all strings or booleans). */
export interface RawSimulateArgs {
  flag?: string;
  event?: string;
  users?: string;
  rates?: string;
  defaultRate?: string;
  prefix?: string;
  seed?: string;
  environmentKey?: string;
  sdkApiUrl?: string;
  eventsUrl?: string;
  yes?: boolean;
}

export interface VariantStats {
  enrolled: number;
  converted: number;
}

export interface SimulationResult {
  byVariant: Record<string, VariantStats>;
  notEnrolled: number;
  users: number;
}

function nonEmpty(value: string | undefined): string | undefined {
  return value !== undefined && value !== '' ? value : undefined;
}

function parseInteger(raw: string, name: string, min: number, max: number): number {
  if (!/^-?\d+$/.test(raw.trim())) {
    throw new SimulateError(`${name} must be an integer, got "${raw}"`);
  }
  const value = Number(raw.trim());
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new SimulateError(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function parseNumber(raw: string, name: string): number {
  const value = Number(raw.trim());
  if (!Number.isFinite(value)) {
    throw new SimulateError(`${name} must be a number, got "${raw}"`);
  }
  return value;
}

/**
 * Parse `--rates`, e.g. `control=0.10,annual_first=0.16`.
 *
 * Every key must be non-empty, every value must be a finite number in [0, 1]
 * and duplicate keys are rejected.
 */
export function parseRates(spec: string): Record<string, number> {
  if (spec.trim() === '') {
    throw new SimulateError('--rates must not be empty; expected "control=0.10,annual_first=0.16"');
  }

  const rates: Record<string, number> = {};
  for (const rawEntry of spec.split(',')) {
    const entry = rawEntry.trim();
    if (entry === '') {
      throw new SimulateError(
        '--rates contains an empty entry; expected "control=0.10,annual_first=0.16"',
      );
    }

    const equals = entry.indexOf('=');
    if (equals === -1) {
      throw new SimulateError(`--rates entry "${entry}" is missing "="; expected "variant=rate"`);
    }

    const key = entry.slice(0, equals).trim();
    const valueText = entry.slice(equals + 1).trim();
    if (key === '') {
      throw new SimulateError(`--rates entry "${entry}" has an empty variant key`);
    }
    if (valueText === '') {
      throw new SimulateError(`--rates entry "${entry}" has no rate value`);
    }

    const value = Number(valueText);
    if (!Number.isFinite(value)) {
      throw new SimulateError(`--rates value "${valueText}" for variant "${key}" is not a number`);
    }
    if (value < 0 || value > 1) {
      throw new SimulateError(
        `--rates value "${valueText}" for variant "${key}" must be between 0 and 1`,
      );
    }
    if (Object.prototype.hasOwnProperty.call(rates, key)) {
      throw new SimulateError(`--rates lists variant "${key}" more than once`);
    }
    rates[key] = value;
  }

  return rates;
}

/**
 * Validate and normalise the `simulate` command-line options plus environment.
 * Errors are {@link SimulateError}s that name the offending option.
 */
export function parseSimulateArgs(
  raw: RawSimulateArgs,
  env: Record<string, string | undefined>,
): ParsedSimulateArgs {
  const flag = nonEmpty(raw.flag);
  if (flag === undefined) {
    throw new SimulateError('--flag is required (the experiment flag name)');
  }

  const event = nonEmpty(raw.event);
  if (event === undefined) {
    throw new SimulateError('--event is required (the event name to track)');
  }
  if (event.startsWith('$')) {
    throw new SimulateError('--event must not start with "$" (reserved for Flagsmith)');
  }

  const ratesSpec = raw.rates;
  if (ratesSpec === undefined || ratesSpec.trim() === '') {
    throw new SimulateError('--rates is required; expected "control=0.10,annual_first=0.16"');
  }
  const rates = parseRates(ratesSpec);

  let users = 400;
  const usersRaw = raw.users;
  if (usersRaw !== undefined) {
    users = parseInteger(usersRaw, '--users', 1, 5000);
  }

  let defaultRate: number | undefined;
  const defaultRateRaw = raw.defaultRate;
  if (defaultRateRaw !== undefined) {
    defaultRate = parseNumber(defaultRateRaw, '--default-rate');
    if (defaultRate < 0 || defaultRate > 1) {
      throw new SimulateError('--default-rate must be between 0 and 1');
    }
  }

  const prefix = nonEmpty(raw.prefix) ?? 'sim-';

  let seed = 42;
  const seedRaw = raw.seed;
  if (seedRaw !== undefined) {
    seed = parseInteger(seedRaw, '--seed', Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
  }

  const environmentKey = nonEmpty(raw.environmentKey) ?? nonEmpty(env.FLAGSMITH_ENVIRONMENT_KEY);
  if (environmentKey === undefined) {
    throw new SimulateError('FLAGSMITH_ENVIRONMENT_KEY (or --environment-key) is required');
  }

  const sdkApiUrl = nonEmpty(raw.sdkApiUrl) ?? 'http://localhost:8000/api/v1/';
  const eventsUrl = nonEmpty(raw.eventsUrl) ?? 'http://localhost:8000/api/';

  return {
    options: {
      flag,
      event,
      users,
      rates,
      prefix,
      seed,
      ...(defaultRate !== undefined ? { defaultRate } : {}),
    },
    environmentKey,
    sdkApiUrl,
    eventsUrl,
    yes: raw.yes === true,
  };
}

function sortVariantKeys(keys: readonly string[]): string[] {
  return [...keys].sort((a, b) => {
    if (a === 'control') return b === 'control' ? 0 : -1;
    if (b === 'control') return 1;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

function maskKey(key: string): string {
  if (key.length <= 4) return '****';
  return `${key.slice(0, 4)}…`;
}

/**
 * A human-readable description of what `--yes` would send. The environment key
 * is never printed in full.
 */
export function describePlan(
  options: SimulateOptions,
  connection: { environmentKey: string; sdkApiUrl: string; eventsUrl: string },
): string {
  const rates = sortVariantKeys(Object.keys(options.rates))
    .map((variant) => `${variant}=${options.rates[variant]}`)
    .join(',');
  const lines = [
    'expdoctor simulate would send the following synthetic traffic:',
    '',
    `  Flag:       ${options.flag}`,
    `  Event:      ${options.event}`,
    `  Users:      ${options.users} (identifiers ${options.prefix}1..${options.prefix}${options.users})`,
    `  Rates:      ${rates}`,
    `  Seed:       ${options.seed}`,
    `  SDK API:    ${connection.sdkApiUrl}`,
    `  Events URL: ${connection.eventsUrl}`,
    `  Env key:    ${maskKey(connection.environmentKey)}`,
  ];
  if (options.defaultRate !== undefined) {
    lines.push(`  Default:    ${options.defaultRate}`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Run the simulated traffic. Conversion decisions are all drawn from the PRNG
 * up front, so the outcome is identical regardless of the order in which the
 * SDK calls complete.
 */
export async function runSimulation(
  client: SimClient,
  o: SimulateOptions,
  concurrency = 10,
): Promise<SimulationResult> {
  const rng = mulberry32(o.seed);
  const draws: number[] = new Array<number>(o.users);
  for (let i = 0; i < o.users; i += 1) {
    draws[i] = rng();
  }

  const byVariant: Record<string, VariantStats> = {};
  let notEnrolled = 0;

  const statsFor = (variant: string): VariantStats => {
    let stats = byVariant[variant];
    if (stats === undefined) {
      stats = { enrolled: 0, converted: 0 };
      byVariant[variant] = stats;
    }
    return stats;
  };

  let next = 0;
  let firstError: unknown = undefined;

  const worker = async (): Promise<void> => {
    for (;;) {
      if (firstError !== undefined) return;
      const index = next;
      next += 1;
      if (index >= o.users) return;

      const identifier = `${o.prefix}${index + 1}`;
      // Pre-filled above, so the `?? 0` fallback never happens in practice.
      const decision = draws[index] ?? 0;

      try {
        const flag = await client.getExperimentFlag(o.flag, identifier);
        if (!flag.experiment?.inExperiment) {
          notEnrolled += 1;
          continue;
        }

        const variant = flag.variant ?? 'control';
        const rate = o.rates[variant] ?? o.defaultRate;
        if (rate === undefined) {
          firstError = new SimulateError(
            `variant "${variant}" is not in --rates; add it or pass --default-rate`,
          );
          return;
        }

        const stats = statsFor(variant);
        stats.enrolled += 1;
        if (decision < rate) {
          await client.trackEvent(o.event, { identifier });
          stats.converted += 1;
        }
      } catch (err) {
        firstError = err;
        return;
      }
    }
  };

  const workerCount = Math.max(1, Math.min(concurrency, o.users));
  const workers: Promise<void>[] = [];
  for (let i = 0; i < workerCount; i += 1) {
    workers.push(worker());
  }

  try {
    await Promise.all(workers);
  } finally {
    // Always flush buffered events, even when a validation or SDK error stopped
    // the simulation early.
    await client.close();
  }

  if (firstError !== undefined) {
    throw firstError;
  }

  return { byVariant, notEnrolled, users: o.users };
}

/** Render the per-variant results table for the console. */
export function renderSimulation(result: SimulationResult, o: SimulateOptions): string {
  const keys = sortVariantKeys(Object.keys(result.byVariant));
  // The variant column is as wide as the longest variant key.
  const width = Math.max('Variant'.length, ...keys.map((key) => key.length));
  const lines: string[] = [
    'SYNTHETIC TRAFFIC — generated by expdoctor simulate (not real users)',
    '',
    `${'Variant'.padEnd(width)}  Enrolled  Converted  Observed rate  Target rate`,
    `${'-'.repeat(width)}  --------  ---------  -------------  -----------`,
  ];

  for (const key of keys) {
    const stats = result.byVariant[key];
    if (stats === undefined) continue;
    const observed =
      stats.enrolled === 0 ? '—' : `${((stats.converted / stats.enrolled) * 100).toFixed(1)}%`;
    const targetRate = o.rates[key] ?? o.defaultRate;
    const target = targetRate === undefined ? '—' : `${(targetRate * 100).toFixed(1)}%`;
    lines.push(
      `${key.padEnd(width)}  ${String(stats.enrolled).padStart(8)}  ${String(
        stats.converted,
      ).padStart(9)}  ${observed.padStart(13)}  ${target.padStart(11)}`,
    );
  }

  lines.push('');
  lines.push(`Not enrolled: ${result.notEnrolled}`);
  lines.push('');
  lines.push(
    'Next: click "Refresh results" in the Flagsmith dashboard (or run `expdoctor check`) — results need ≥50 identities per variant.',
  );
  return `${lines.join('\n')}\n`;
}

/**
 * Build the real Flagsmith Node SDK client, narrowed to the {@link SimClient}
 * shape used by the simulator.
 */
export function createSdkClient(
  environmentKey: string,
  sdkApiUrl: string,
  eventsUrl: string,
): SimClient {
  const client = new Flagsmith({
    environmentKey,
    apiUrl: sdkApiUrl,
    enableEvents: true,
    eventProcessorConfig: { eventsApiUrl: eventsUrl },
  });

  return {
    async getExperimentFlag(name, identifier) {
      const flag = await client.getExperimentFlag(name, identifier);
      if (flag instanceof Flag) {
        return {
          variant: flag.variant ?? null,
          experiment: flag.experiment ? { inExperiment: flag.experiment.inExperiment } : null,
        };
      }
      return { variant: null, experiment: null };
    },
    trackEvent(event, opts) {
      return client.trackEvent(event, opts);
    },
    async close() {
      await client.close();
    },
  };
}
