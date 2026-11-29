import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createProgram, runCheck, runScan } from '../src/cli.js';
import type { CliIo } from '../src/cli.js';
import type { FetchLike } from '../src/api/client.js';
import { VERSION } from '../src/version.js';

const brokenShop = fileURLToPath(new URL('../examples/broken-shop', import.meta.url));
const demoShop = fileURLToPath(new URL('../examples/demo-shop', import.meta.url));

// ---------------------------------------------------------------------------
// createProgram
// ---------------------------------------------------------------------------

describe('createProgram', () => {
  it('builds the expdoctor program with the scaffold version', () => {
    const program = createProgram();

    expect(program.name()).toBe('expdoctor');
    expect(program.version()).toBe(VERSION);
    expect(program.version()).toBe('0.1.0');
  });

  it('registers the scan, check and simulate subcommands', () => {
    const program = createProgram();

    expect(program.commands.map((command) => command.name())).toEqual([
      'scan',
      'check',
      'simulate',
    ]);
  });

  it('gives scan a --format option and check a --no-scan option', () => {
    const program = createProgram();
    const scan = program.commands.find((command) => command.name() === 'scan');
    const check = program.commands.find((command) => command.name() === 'check');

    expect(scan?.options.some((option) => option.flags.includes('--format'))).toBe(true);
    expect(check?.options.some((option) => option.flags.includes('--no-scan'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Test helpers for runScan / runCheck
// ---------------------------------------------------------------------------

interface IoBox {
  io: CliIo;
  stdout: string;
  stderr: string;
}

function makeIo(overrides: Partial<CliIo> = {}): IoBox {
  let stdout = '';
  let stderr = '';
  const io: CliIo = {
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

function makeTempDir(): string {
  return mkdtempSync(join(tmpdir(), 'expdoctor-cli-'));
}

function fixture(name: string): unknown {
  const file = join(import.meta.dirname, 'fixtures/live', `${name}.json`);
  return JSON.parse(readFileSync(file, 'utf8')) as unknown;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

type Router = (url: URL) => Response | undefined;

function fetchMock(routes: Router[]): FetchLike {
  return async (input) => {
    const url = new URL(input);
    for (const route of routes) {
      const response = route(url);
      if (response !== undefined) return response;
    }
    throw new Error(`Unexpected URL: ${url.toString()}`);
  };
}

function endsWith(url: URL, suffix: string): boolean {
  return url.pathname.endsWith(suffix);
}

const ENV = 'ENVKEY_FIXTURE';
const LIVE_API_URL = 'http://localhost:8000';
const LIVE_API_KEY = 'org-key-super-secret-0001';

function liveRoutes(): Router[] {
  return [
    (url) =>
      endsWith(url, `/environments/${ENV}/`) ? jsonResponse({}) : undefined,
    (url) =>
      endsWith(url, `/environments/${ENV}/warehouse-connections/`)
        ? jsonResponse(fixture('warehouse-connections'))
        : undefined,
    (url) =>
      endsWith(url, '/warehouse-connections/1/events/')
        ? jsonResponse(fixture('warehouse-events'))
        : undefined,
    (url) =>
      endsWith(url, `/environments/${ENV}/experiments/`)
        ? jsonResponse(fixture('experiments-list'))
        : undefined,
    (url) =>
      endsWith(url, '/experiments/1/results/')
        ? jsonResponse(fixture('results-populated'))
        : undefined,
    (url) =>
      endsWith(url, '/experiments/3/results/')
        ? jsonResponse(fixture('results-null'))
        : undefined,
    (url) =>
      endsWith(url, '/experiments/1/')
        ? jsonResponse(fixture('experiment-detail-running'))
        : undefined,
    (url) =>
      endsWith(url, '/experiments/3/')
        ? jsonResponse(fixture('experiment-detail-paused-keyless'))
        : undefined,
    (url) =>
      endsWith(url, `/environments/${ENV}/experiment-metrics/`)
        ? jsonResponse(fixture('metrics-list'))
        : undefined,
  ];
}

// ---------------------------------------------------------------------------
// runScan
// ---------------------------------------------------------------------------

describe('runScan', () => {
  it('scans examples/broken-shop to exactly the golden rule set and exits 1', async () => {
    const box = makeIo({});
    const code = await runScan(brokenShop, { format: 'json', failOn: 'error', ignore: [] }, box.io);

    expect(code).toBe(1);
    const parsed = JSON.parse(box.stdout) as {
      findings: { ruleId: string }[];
    };
    expect(parsed.findings.map((finding) => finding.ruleId).sort()).toEqual([
      'ED102',
      'ED104',
      'ED106',
      'ED108',
      'ED109',
      'ED110',
    ]);
  });

  it('scans examples/demo-shop clean and prints No problems found.', async () => {
    const box = makeIo({});
    const code = await runScan(demoShop, { format: 'text', failOn: 'error', ignore: [] }, box.io);

    expect(code).toBe(0);
    expect(box.stdout).toContain('No problems found.');
  });

  it('honours --fail-on: broken-shop passes at never', async () => {
    const box = makeIo({});
    const code = await runScan(brokenShop, { format: 'json', failOn: 'never', ignore: [] }, box.io);

    expect(code).toBe(0);
  });

  it('honours --fail-on for a warning-only codebase', async () => {
    const dir = makeTempDir();
    writeFileSync(
      join(dir, 'src.js'),
      "import { Flagsmith } from '@flagsmith/nodejs';\n" +
        "const f = new Flagsmith({ environmentKey: 'k', enableEvents: true, apiUrl: process.env.U, eventProcessorConfig: { eventsApiUrl: process.env.E } });\n" +
        "f.trackEvent('x', { identifier: 'u' });\n",
      'utf8',
    );

    const atError = await runScan(dir, { format: 'json', failOn: 'error' }, makeIo({}).io);
    expect(atError).toBe(0);

    const atWarning = await runScan(dir, { format: 'json', failOn: 'warning' }, makeIo({}).io);
    expect(atWarning).toBe(1);
  });

  it('exits 2 with a clear message for an invalid --format', async () => {
    const box = makeIo({});
    const code = await runScan('.', { format: 'xml' }, box.io);

    expect(code).toBe(2);
    expect(box.stderr).toContain('Invalid --format');
    expect(box.stderr).toContain('xml');
  });

  it('exits 2 when the scan root does not exist', async () => {
    const missing = join(makeTempDir(), 'nope');
    const box = makeIo({});
    const code = await runScan(missing, {}, box.io);

    expect(code).toBe(2);
    expect(box.stderr).toContain('does not exist');
  });

  it('exits 2 when .expdoctor.json has an unknown key', async () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, '.expdoctor.json'), '{"unknown":true}', 'utf8');

    const box = makeIo({});
    const code = await runScan(dir, {}, box.io);

    expect(code).toBe(2);
    expect(box.stderr).toContain('unknown key "unknown"');
  });

  it('masks an env organisation key in a pre-resolution diagnostic', async () => {
    const dir = makeTempDir();
    const secret = 'abcde';
    writeFileSync(join(dir, '.expdoctor.json'), JSON.stringify({ [secret]: true }), 'utf8');

    const box = makeIo({ env: { FLAGSMITH_API_KEY: secret } });
    const code = await runScan(dir, {}, box.io);

    expect(code).toBe(2);
    expect(box.stderr).toContain('unknown key "***"');
    expect(box.stderr).not.toContain(secret);
  });

  it('masks a CLI-supplied organisation key in a pre-resolution diagnostic', async () => {
    const dir = makeTempDir();
    const secret = 'abcde';
    writeFileSync(join(dir, '.expdoctor.json'), JSON.stringify({ [secret]: true }), 'utf8');

    const box = makeIo({});
    const code = await runScan(dir, { apiKey: secret }, box.io);

    expect(code).toBe(2);
    expect(box.stderr).toContain('unknown key "***"');
    expect(box.stderr).not.toContain(secret);
  });

  it('masks both CLI and env organisation keys when only one is resolved', async () => {
    const dir = makeTempDir();
    const cliKey = 'cli-secret-1234';
    const envKey = 'env-secret-1234';
    writeFileSync(join(dir, '.expdoctor.json'), JSON.stringify({ [envKey]: true }), 'utf8');

    const box = makeIo({ env: { FLAGSMITH_API_KEY: envKey } });
    const code = await runScan(dir, { apiKey: cliKey }, box.io);

    expect(code).toBe(2);
    expect(box.stderr).toContain('unknown key "***"');
    expect(box.stderr).not.toContain(envKey);
  });

  it('emits no ANSI escapes for text output on a non-TTY', async () => {
    const box = makeIo({ isTTY: false });
    const code = await runScan(demoShop, { format: 'text' }, box.io);

    expect(code).toBe(0);
    expect(/\u001b\[/.test(box.stdout)).toBe(false);
  });

  it('emits no ANSI escapes when NO_COLOR is set even on a TTY', async () => {
    const box = makeIo({ isTTY: true, env: { NO_COLOR: '' } });
    const code = await runScan(demoShop, { format: 'text' }, box.io);

    expect(code).toBe(0);
    expect(/\u001b\[/.test(box.stdout)).toBe(false);
  });

  it('appends the markdown report to GITHUB_STEP_SUMMARY in github format', async () => {
    let appended: { path: string; data: string } | undefined;
    const box = makeIo({
      env: { GITHUB_STEP_SUMMARY: '/tmp/step-summary.md' },
      appendFile: (path, data) => {
        appended = { path, data };
      },
    });
    const code = await runScan(
      brokenShop,
      { format: 'github', failOn: 'error', ignore: [] },
      box.io,
    );

    expect(code).toBe(1);
    expect(box.stdout).toContain('::error ');
    expect(appended?.path).toBe('/tmp/step-summary.md');
    expect(appended?.data).toContain('## Experiment Doctor report');
  });
});

// ---------------------------------------------------------------------------
// runCheck
// ---------------------------------------------------------------------------

describe('runCheck', () => {
  it('exits 2 and names every missing environment variable', async () => {
    const box = makeIo({});
    const code = await runCheck('.', { scan: false }, box.io);

    expect(code).toBe(2);
    expect(box.stderr).toContain('FLAGSMITH_API_URL');
    expect(box.stderr).toContain('FLAGSMITH_API_KEY');
    expect(box.stderr).toContain('FLAGSMITH_ENVIRONMENT_KEY');
  });

  it('prints static findings plus ED201 and exits 2 on a network error, never leaking the key', async () => {
    const box = makeIo({
      env: {
        FLAGSMITH_API_URL: LIVE_API_URL,
        FLAGSMITH_API_KEY: LIVE_API_KEY,
        FLAGSMITH_ENVIRONMENT_KEY: ENV,
      },
      fetch: async () => {
        throw new Error('connect ECONNREFUSED');
      },
    });

    const code = await runCheck(
      brokenShop,
      { format: 'json', failOn: 'error', scan: true, ignore: [] },
      box.io,
    );

    expect(code).toBe(2);
    const parsed = JSON.parse(box.stdout) as {
      findings: { ruleId: string; message: string }[];
    };
    expect(parsed.findings.map((finding) => finding.ruleId)).toContain('ED201');
    expect(parsed.findings.map((finding) => finding.ruleId)).toContain('ED102');
    expect(box.stdout).not.toContain(LIVE_API_KEY);
    expect(box.stderr).not.toContain(LIVE_API_KEY);
  });

  it('joins static findings with live ED205/ED206 and exits 1 against the M0 fixtures', async () => {
    const box = makeIo({
      env: {
        FLAGSMITH_API_URL: LIVE_API_URL,
        FLAGSMITH_API_KEY: LIVE_API_KEY,
        FLAGSMITH_ENVIRONMENT_KEY: ENV,
      },
      fetch: fetchMock(liveRoutes()),
    });

    const code = await runCheck(
      brokenShop,
      { format: 'json', failOn: 'error', scan: true, ignore: [] },
      box.io,
    );

    expect(code).toBe(1);
    const parsed = JSON.parse(box.stdout) as {
      findings: { ruleId: string; message: string }[];
    };
    const ids = parsed.findings.map((finding) => finding.ruleId);
    expect(ids).toContain('ED205');
    expect(ids).toContain('ED206');

    const ed206 = parsed.findings.find((finding) => finding.ruleId === 'ED206');
    expect(ed206?.message).toContain('Did you mean "signupCompleted"');
  });

  it('runs live checks only with --no-scan: no ED1xx findings and no ED206', async () => {
    const box = makeIo({
      env: {
        FLAGSMITH_API_URL: LIVE_API_URL,
        FLAGSMITH_API_KEY: LIVE_API_KEY,
        FLAGSMITH_ENVIRONMENT_KEY: ENV,
      },
      fetch: fetchMock(liveRoutes()),
    });

    const code = await runCheck(
      brokenShop,
      { format: 'json', failOn: 'error', scan: false },
      box.io,
    );

    expect(code).toBe(1);
    const parsed = JSON.parse(box.stdout) as {
      findings: { ruleId: string }[];
    };
    const ids = parsed.findings.map((finding) => finding.ruleId);
    expect(ids.some((id) => /^ED1/.test(id))).toBe(false);
    expect(ids).not.toContain('ED206');
    expect(ids).toContain('ED205');
  });

  it('treats malformed live data as ED201 and exits 2 without a stack trace', async () => {
    const nullDetail: Router = (url) =>
      endsWith(url, '/experiments/1/') ? jsonResponse(null) : undefined;

    const box = makeIo({
      env: {
        FLAGSMITH_API_URL: LIVE_API_URL,
        FLAGSMITH_API_KEY: LIVE_API_KEY,
        FLAGSMITH_ENVIRONMENT_KEY: ENV,
      },
      fetch: fetchMock([nullDetail, ...liveRoutes()]),
    });

    const code = await runCheck(
      brokenShop,
      { format: 'json', failOn: 'never', scan: true, ignore: [] },
      box.io,
    );

    expect(code).toBe(2);
    const parsed = JSON.parse(box.stdout) as {
      findings: { ruleId: string; message: string }[];
    };
    expect(parsed.findings.map((finding) => finding.ruleId).sort()).toEqual([
      'ED102',
      'ED104',
      'ED106',
      'ED108',
      'ED109',
      'ED110',
      'ED201',
    ]);

    const ed201 = parsed.findings.find((finding) => finding.ruleId === 'ED201');
    expect(ed201?.message).toContain('unexpected response shape from Flagsmith');
    expect(box.stdout).not.toContain('TypeError');
    expect(box.stderr).not.toContain('TypeError');
    expect(box.stdout).not.toContain('    at ');
    expect(box.stderr).not.toContain('    at ');
  });

  it('treats an unusable experiments-list continuation as ED201 and exits 2 without leaking the key', async () => {
    const unusableContinuation: Router = (url) =>
      endsWith(url, `/environments/${ENV}/experiments/`)
        ? jsonResponse({ count: 999, next: 'https://evil.example/steal', results: [] })
        : undefined;

    const box = makeIo({
      env: {
        FLAGSMITH_API_URL: LIVE_API_URL,
        FLAGSMITH_API_KEY: LIVE_API_KEY,
        FLAGSMITH_ENVIRONMENT_KEY: ENV,
      },
      fetch: fetchMock([unusableContinuation, ...liveRoutes()]),
    });

    const code = await runCheck(
      brokenShop,
      { format: 'json', failOn: 'never', scan: true, ignore: [] },
      box.io,
    );

    expect(code).toBe(2);
    const parsed = JSON.parse(box.stdout) as {
      findings: { ruleId: string; message: string }[];
    };
    expect(parsed.findings.map((finding) => finding.ruleId).sort()).toEqual([
      'ED102',
      'ED104',
      'ED106',
      'ED108',
      'ED109',
      'ED110',
      'ED201',
    ]);

    const ed201 = parsed.findings.find((finding) => finding.ruleId === 'ED201');
    expect(ed201?.message).toContain('incomplete paginated response from Flagsmith');
    expect(box.stdout).not.toContain('evil.example');
    expect(box.stdout).not.toContain(LIVE_API_KEY);
    expect(box.stderr).not.toContain(LIVE_API_KEY);
  });

  it('reports only ED201 for malformed live data with --no-scan', async () => {
    const nullDetail: Router = (url) =>
      endsWith(url, '/experiments/1/') ? jsonResponse(null) : undefined;

    const box = makeIo({
      env: {
        FLAGSMITH_API_URL: LIVE_API_URL,
        FLAGSMITH_API_KEY: LIVE_API_KEY,
        FLAGSMITH_ENVIRONMENT_KEY: ENV,
      },
      fetch: fetchMock([nullDetail, ...liveRoutes()]),
    });

    const code = await runCheck(brokenShop, { format: 'json', scan: false }, box.io);

    expect(code).toBe(2);
    const parsed = JSON.parse(box.stdout) as { findings: { ruleId: string }[] };
    expect(parsed.findings.map((finding) => finding.ruleId)).toEqual(['ED201']);
  });
});
