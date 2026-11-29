import { describe, expect, it } from 'vitest';
import { runSimulate } from '../../src/cli.js';
import type { CliIo } from '../../src/cli.js';
import {
  parseRates,
  parseSimulateArgs,
  renderSimulation,
  runSimulation,
  SimulateError,
} from '../../src/simulate/simulate.js';
import type { SimClient } from '../../src/simulate/simulate.js';

// ---------------------------------------------------------------------------
// Fake SDK client (no network)
// ---------------------------------------------------------------------------

interface FakeClient extends SimClient {
  tracked: string[];
  closed: number;
  inFlight: number;
  maxInFlight: number;
}

function hashString(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i += 1) {
    h = (h * 31 + value.charCodeAt(i)) >>> 0;
  }
  return h;
}

function makeFakeClient(
  options: {
    assign?: (identifier: string) => string | undefined;
    delay?: () => number;
  } = {},
): FakeClient {
  const assign =
    options.assign ??
    ((identifier: string) => (hashString(identifier) % 2 === 0 ? 'control' : 'annual_first'));

  const client: FakeClient = {
    tracked: [],
    closed: 0,
    inFlight: 0,
    maxInFlight: 0,
    async getExperimentFlag(_name: string, identifier: string) {
      client.inFlight += 1;
      client.maxInFlight = Math.max(client.maxInFlight, client.inFlight);
      const delay = options.delay;
      if (delay !== undefined) {
        await new Promise<void>((resolve) => setTimeout(resolve, delay()));
      }
      try {
        const variant = assign(identifier);
        if (variant === undefined) {
          return { variant: null, experiment: null };
        }
        return { variant, experiment: { inExperiment: true } };
      } finally {
        client.inFlight -= 1;
      }
    },
    async trackEvent(_event: string, opts: { identifier: string }) {
      client.tracked.push(opts.identifier);
    },
    async close() {
      client.closed += 1;
    },
  };
  return client;
}

function indexOf(identifier: string, prefix: string): number {
  return Number(identifier.slice(prefix.length));
}

// ---------------------------------------------------------------------------
// CLI I/O helpers
// ---------------------------------------------------------------------------

interface SimIo extends CliIo {
  createClient?: (envKey: string, sdkUrl: string, eventsUrl: string) => SimClient;
}

function makeIo(
  overrides: Partial<CliIo> = {},
  createClient?: SimIo['createClient'],
): { io: SimIo; stdout: string; stderr: string } {
  let stdout = '';
  let stderr = '';
  const io: SimIo = {
    stdout: (s: string) => {
      stdout += s;
    },
    stderr: (s: string) => {
      stderr += s;
    },
    env: {},
    isTTY: false,
    ...overrides,
  };
  if (createClient !== undefined) {
    io.createClient = createClient;
  }
  return {
    io,
    get stdout() {
      return stdout;
    },
    get stderr() {
      return stderr;
    },
  };
}

// ---------------------------------------------------------------------------
// parseRates
// ---------------------------------------------------------------------------

describe('parseRates', () => {
  it('parses a valid spec', () => {
    expect(parseRates('control=0.10,annual_first=0.16')).toEqual({
      control: 0.1,
      annual_first: 0.16,
    });
  });

  it('trims whitespace around keys and values', () => {
    expect(parseRates(' control = 0.10 , annual_first = 0.16 ')).toEqual({
      control: 0.1,
      annual_first: 0.16,
    });
  });

  it('rejects values above 1 or below 0', () => {
    expect(() => parseRates('control=1.5')).toThrow(SimulateError);
    expect(() => parseRates('control=-0.1')).toThrow(SimulateError);
  });

  it('rejects non-numeric values', () => {
    expect(() => parseRates('control=abc')).toThrow(SimulateError);
  });

  it('rejects duplicate keys', () => {
    expect(() => parseRates('control=0.1,control=0.2')).toThrow(SimulateError);
  });

  it('rejects entries missing "="', () => {
    expect(() => parseRates('control')).toThrow(SimulateError);
  });

  it('rejects an empty spec', () => {
    expect(() => parseRates('')).toThrow(SimulateError);
    expect(() => parseRates('   ')).toThrow(SimulateError);
  });
});

// ---------------------------------------------------------------------------
// parseSimulateArgs
// ---------------------------------------------------------------------------

describe('parseSimulateArgs', () => {
  const env = { FLAGSMITH_ENVIRONMENT_KEY: 'env-key-1234' };

  it('applies defaults when only required options are given', () => {
    const parsed = parseSimulateArgs(
      { flag: 'pricing_cta', event: 'signup_completed', rates: 'control=0.5' },
      env,
    );

    expect(parsed.options.flag).toBe('pricing_cta');
    expect(parsed.options.event).toBe('signup_completed');
    expect(parsed.options.users).toBe(400);
    expect(parsed.options.prefix).toBe('sim-');
    expect(parsed.options.seed).toBe(42);
    expect(parsed.options.defaultRate).toBeUndefined();
    expect(parsed.options.rates).toEqual({ control: 0.5 });
    expect(parsed.environmentKey).toBe('env-key-1234');
    expect(parsed.sdkApiUrl).toBe('http://localhost:8000/api/v1/');
    expect(parsed.eventsUrl).toBe('http://localhost:8000/api/');
    expect(parsed.yes).toBe(false);
  });

  it('rejects --users values 0, 5001 and abc', () => {
    const base = { flag: 'f', event: 'e', rates: 'a=0.5' };
    expect(() => parseSimulateArgs({ ...base, users: '0' }, env)).toThrow(SimulateError);
    expect(() => parseSimulateArgs({ ...base, users: '5001' }, env)).toThrow(SimulateError);
    expect(() => parseSimulateArgs({ ...base, users: 'abc' }, env)).toThrow(SimulateError);
  });

  it('rejects an event name starting with $', () => {
    expect(() =>
      parseSimulateArgs({ flag: 'f', event: '$signup', rates: 'a=0.5' }, env),
    ).toThrow(SimulateError);
  });

  it('rejects a missing environment key', () => {
    expect(() => parseSimulateArgs({ flag: 'f', event: 'e', rates: 'a=0.5' }, {})).toThrow(
      /FLAGSMITH_ENVIRONMENT_KEY/,
    );
  });

  it('falls back to FLAGSMITH_ENVIRONMENT_KEY from the environment', () => {
    const parsed = parseSimulateArgs(
      { flag: 'f', event: 'e', rates: 'a=0.5' },
      { FLAGSMITH_ENVIRONMENT_KEY: 'env-from-env' },
    );
    expect(parsed.environmentKey).toBe('env-from-env');
  });

  it('prefers --environment-key over the environment variable', () => {
    const parsed = parseSimulateArgs(
      { flag: 'f', event: 'e', rates: 'a=0.5', environmentKey: 'env-from-flag' },
      env,
    );
    expect(parsed.environmentKey).toBe('env-from-flag');
  });

  it('rejects missing --flag, --event and --rates', () => {
    expect(() => parseSimulateArgs({}, env)).toThrow(/--flag/);
    expect(() => parseSimulateArgs({ flag: 'f' }, env)).toThrow(/--event/);
    expect(() => parseSimulateArgs({ flag: 'f', event: 'e' }, env)).toThrow(/--rates/);
  });
});

// ---------------------------------------------------------------------------
// runSimulation
// ---------------------------------------------------------------------------

describe('runSimulation', () => {
  it('is deterministic for the same seed despite random completion order', async () => {
    const options = {
      flag: 'pricing_cta',
      event: 'signup_completed',
      users: 40,
      rates: { control: 0.5, annual_first: 0.5 },
      prefix: 'sim-',
      seed: 42,
    };

    const run = async () => {
      const client = makeFakeClient({ delay: () => Math.random() * 5 });
      const result = await runSimulation(client, options);
      return { result, tracked: [...client.tracked].sort() };
    };

    const first = await run();
    const second = await run();
    expect(first.result).toEqual(second.result);
    expect(first.tracked).toEqual(second.tracked);
  });

  it('produces different traffic for a different seed', async () => {
    const options = (seed: number) => ({
      flag: 'pricing_cta',
      event: 'signup_completed',
      users: 100,
      rates: { control: 0.5, annual_first: 0.5 },
      prefix: 'sim-',
      seed,
    });

    const first = makeFakeClient();
    const second = makeFakeClient();
    await runSimulation(first, options(1));
    await runSimulation(second, options(2));

    expect([...first.tracked].sort()).not.toEqual([...second.tracked].sort());
  });

  it('counts users who are not enrolled in the experiment', async () => {
    const client = makeFakeClient({
      assign: (identifier) => (indexOf(identifier, 'sim-') % 2 === 0 ? undefined : 'control'),
    });

    const result = await runSimulation(client, {
      flag: 'f',
      event: 'e',
      users: 10,
      rates: { control: 0.5 },
      prefix: 'sim-',
      seed: 42,
    });

    expect(result.notEnrolled).toBe(5);
    expect(result.byVariant.control?.enrolled).toBe(5);
    expect(client.closed).toBe(1);
  });

  it('throws SimulateError for an unknown variant without --default-rate and still closes', async () => {
    const client = makeFakeClient({ assign: () => 'annual_first' });

    await expect(
      runSimulation(client, {
        flag: 'f',
        event: 'e',
        users: 5,
        rates: { control: 0.5 },
        prefix: 'sim-',
        seed: 42,
      }),
    ).rejects.toThrow(SimulateError);

    expect(client.closed).toBe(1);
  });

  it('uses --default-rate for variants not listed in --rates', async () => {
    const client = makeFakeClient({
      assign: (identifier) => (indexOf(identifier, 'sim-') % 2 === 0 ? 'control' : 'annual_first'),
    });

    const result = await runSimulation(client, {
      flag: 'f',
      event: 'e',
      users: 10,
      rates: { control: 1 },
      defaultRate: 0,
      prefix: 'sim-',
      seed: 42,
    });

    expect(result.byVariant.control?.enrolled).toBe(5);
    expect(result.byVariant.control?.converted).toBe(5);
    expect(result.byVariant.annual_first?.enrolled).toBe(5);
    expect(result.byVariant.annual_first?.converted).toBe(0);
    expect(client.closed).toBe(1);
  });

  it('never exceeds the concurrency limit', async () => {
    const client = makeFakeClient({ delay: () => Math.random() * 5 });

    await runSimulation(client, {
      flag: 'f',
      event: 'e',
      users: 60,
      rates: { control: 0.5, annual_first: 0.5 },
      prefix: 'sim-',
      seed: 42,
    });

    expect(client.maxInFlight).toBeLessThanOrEqual(10);
    expect(client.closed).toBe(1);
  });

  it('calls close() exactly once on success', async () => {
    const client = makeFakeClient();

    await runSimulation(client, {
      flag: 'f',
      event: 'e',
      users: 5,
      rates: { control: 0.5, annual_first: 0.5 },
      prefix: 'sim-',
      seed: 42,
    });

    expect(client.closed).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// renderSimulation
// ---------------------------------------------------------------------------

describe('renderSimulation', () => {
  it('sorts control first and uses an em dash when a variant has no enrolments', () => {
    const result = {
      byVariant: {
        annual_first: { enrolled: 5, converted: 1 },
        control: { enrolled: 0, converted: 0 },
      },
      notEnrolled: 3,
      users: 8,
    };

    const output = renderSimulation(result, {
      flag: 'f',
      event: 'e',
      users: 8,
      rates: { control: 0.5, annual_first: 0.2 },
      prefix: 'sim-',
      seed: 42,
    });

    expect(output.indexOf('control')).toBeLessThan(output.indexOf('annual_first'));
    expect(output).toContain('—');
    expect(output).toContain('Not enrolled: 3');
  });
});

// ---------------------------------------------------------------------------
// runSimulate (CLI wiring)
// ---------------------------------------------------------------------------

describe('runSimulate', () => {
  it('without --yes, prints the plan, returns 2 and never creates a client', async () => {
    let created = false;
    const box = makeIo(
      { env: { FLAGSMITH_ENVIRONMENT_KEY: 'env-key-1234' } },
      () => {
        created = true;
        throw new Error('should not be called');
      },
    );

    const code = await runSimulate(
      {
        flag: 'pricing_cta',
        event: 'signup_completed',
        rates: 'control=0.10,annual_first=0.16',
        yes: false,
      },
      box.io,
    );

    expect(code).toBe(2);
    expect(box.stdout).toContain('expdoctor simulate would send the following synthetic traffic:');
    expect(box.stdout).toContain('Re-run with --yes to send this synthetic traffic.');
    expect(box.stdout).not.toContain('env-key-1234');
    expect(box.stdout).toContain('env-…');
    expect(created).toBe(false);
  });

  it('masks the organisation key in the dry-run plan on stdout', async () => {
    let created = false;
    const box = makeIo(
      {
        env: {
          FLAGSMITH_API_KEY: 'orgkey_ZZ9',
          FLAGSMITH_ENVIRONMENT_KEY: 'env-key-1234',
        },
      },
      () => {
        created = true;
        throw new Error('should not be called');
      },
    );

    const code = await runSimulate(
      {
        flag: 'pricing_cta',
        event: 'signup_completed',
        rates: 'control=0.10,annual_first=0.16',
        prefix: 'id-orgkey_ZZ9-',
        users: '1',
        yes: false,
      },
      box.io,
    );

    expect(code).toBe(2);
    expect(box.stdout).toContain('identifiers id-***-1..id-***-1');
    expect(box.stdout).not.toContain('orgkey_ZZ9');
    expect(box.stdout).toContain('Re-run with --yes to send this synthetic traffic.');
    expect(created).toBe(false);
  });

  it('with --yes, runs the simulation, prints the table and returns 0', async () => {
    const client = makeFakeClient();
    let gotEnvKey = '';
    let gotSdkUrl = '';
    let gotEventsUrl = '';
    const box = makeIo({}, (envKey, sdkUrl, eventsUrl) => {
      gotEnvKey = envKey;
      gotSdkUrl = sdkUrl;
      gotEventsUrl = eventsUrl;
      return client;
    });

    const code = await runSimulate(
      {
        flag: 'pricing_cta',
        event: 'signup_completed',
        rates: 'control=0.5,annual_first=0.5',
        users: '20',
        seed: '7',
        environmentKey: 'env-key-1234',
        yes: true,
      },
      box.io,
    );

    expect(code).toBe(0);
    expect(box.stdout).toContain('SYNTHETIC TRAFFIC');
    expect(gotEnvKey).toBe('env-key-1234');
    expect(gotSdkUrl).toBe('http://localhost:8000/api/v1/');
    expect(gotEventsUrl).toBe('http://localhost:8000/api/');
    expect(client.closed).toBe(1);
  });

  it('masks the organisation key in the confirmed-run table on stdout', async () => {
    const client = makeFakeClient({ assign: () => 'arm-orgkey_ZZ9' });
    const box = makeIo(
      {
        env: {
          FLAGSMITH_API_KEY: 'orgkey_ZZ9',
          FLAGSMITH_ENVIRONMENT_KEY: 'env-key-1234',
        },
      },
      () => client,
    );

    const code = await runSimulate(
      {
        flag: 'pricing_cta',
        event: 'signup_completed',
        rates: 'arm-orgkey_ZZ9=0',
        users: '1',
        prefix: 'id-orgkey_ZZ9-',
        environmentKey: 'env-key-1234',
        yes: true,
      },
      box.io,
    );

    expect(code).toBe(0);
    expect(box.stdout).toContain('SYNTHETIC TRAFFIC');
    expect(box.stdout).toContain('arm-***');
    expect(box.stdout).not.toContain('orgkey_ZZ9');
  });

  it('returns 2 with a clear error when a variant is missing from --rates', async () => {
    const client = makeFakeClient({ assign: () => 'annual_first' });
    const box = makeIo({}, () => client);

    const code = await runSimulate(
      {
        flag: 'f',
        event: 'e',
        rates: 'control=0.5',
        users: '3',
        environmentKey: 'env-key-1234',
        yes: true,
      },
      box.io,
    );

    expect(code).toBe(2);
    expect(box.stderr).toContain('variant "annual_first" is not in --rates');
    expect(client.closed).toBe(1);
  });
});
