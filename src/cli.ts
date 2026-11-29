#!/usr/bin/env node
import { appendFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Command, CommanderError } from 'commander';
import { VERSION } from './version.js';
import { exitCodeFor, resolveConfig } from './config.js';
import type { CliOptions, ResolvedConfig } from './config.js';
import { createClient } from './api/client.js';
import type { FetchLike } from './api/client.js';
import type { LiveSnapshot } from './api/types.js';
import { findingsForApiError } from './rules/live.js';
import { runRules } from './rules/index.js';
import type { Finding } from './rules/types.js';
import { scan } from './scan/index.js';
import type { CodeFacts } from './scan/types.js';
import { render, renderMarkdown } from './report/index.js';
import { redact } from './report/redact.js';
import { shouldUseColor } from './report/text.js';
import {
  createSdkClient,
  describePlan,
  parseSimulateArgs,
  renderSimulation,
  runSimulation,
  SimulateError,
} from './simulate/simulate.js';
import type { ParsedSimulateArgs, RawSimulateArgs, SimClient } from './simulate/simulate.js';

function collectGlob(value: string, previous: string[]): string[] {
  return previous.concat([value]);
}

/** Injectable I/O so the CLI entry points are testable without spawning processes. */
export interface CliIo {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  env: Record<string, string | undefined>;
  isTTY: boolean;
  /** Injectable fetch (defaults to the global fetch in the API client). */
  fetch?: FetchLike;
  /** Defaults to fs.appendFileSync. */
  appendFile?: (path: string, data: string) => void;
}

function defaultIo(): CliIo {
  return {
    stdout: (s: string) => process.stdout.write(s),
    stderr: (s: string) => process.stderr.write(s),
    env: process.env as Record<string, string | undefined>,
    isTTY: process.stdout.isTTY === true,
  };
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function appendStepSummary(
  io: CliIo,
  path: string,
  data: string,
): void {
  if (io.appendFile !== undefined) {
    io.appendFile(path, data);
  } else {
    appendFileSync(path, data);
  }
}

/** Writes a diagnostic to stderr after masking known organisation secrets. */
function makeDiagnosticWriter(
  io: CliIo,
  secrets: readonly (string | undefined)[],
): (s: string) => void {
  return (s: string) => io.stderr(redact(s, secrets));
}

function writeReport(
  cfg: ResolvedConfig,
  findings: Finding[],
  io: CliIo,
  secrets: readonly (string | undefined)[],
): void {
  const color = cfg.format === 'text' && shouldUseColor(io.env, io.isTTY);
  // Annotation paths must be relative to the workspace (cwd in GitHub Actions).
  const pathPrefix = path.relative(process.cwd(), cfg.root).split(path.sep).join('/');
  io.stdout(render(cfg.format, { root: cfg.displayRoot, findings }, { color, secrets, pathPrefix }));

  const summaryPath = io.env.GITHUB_STEP_SUMMARY;
  if (cfg.format === 'github' && summaryPath !== undefined && summaryPath !== '') {
    appendStepSummary(
      io,
      summaryPath,
      `${renderMarkdown({ root: cfg.displayRoot, findings }, { secrets })}\n`,
    );
  }
}

/** Run the static `scan` command. Returns the process exit code (0, 1 or 2). */
export async function runScan(
  pathArg: string | undefined,
  opts: CliOptions,
  io: CliIo,
): Promise<0 | 1 | 2> {
  const secrets = [opts.apiKey, io.env.FLAGSMITH_API_KEY];
  const stderr = makeDiagnosticWriter(io, secrets);

  let cfg: ResolvedConfig;
  try {
    cfg = resolveConfig(pathArg, opts, io.env);
  } catch (err) {
    stderr(`expdoctor: ${errorMessage(err)}\n`);
    return 2;
  }

  let facts: CodeFacts;
  try {
    facts = await scan(cfg.root, {
      ignore: cfg.ignore,
      onSkip: io.env.EXPDOCTOR_DEBUG
        ? (file: string, reason: string) => stderr(`debug: skipped ${file}: ${reason}\n`)
        : undefined,
    });
  } catch (err) {
    stderr(`expdoctor: ${errorMessage(err)}\n`);
    return 2;
  }

  const findings = runRules(facts, null, cfg.rules);
  writeReport(cfg, findings, io, secrets);
  return exitCodeFor(findings, cfg.failOn);
}

/** Run the live `check` command: static scan plus Flagsmith Admin API checks. */
export async function runCheck(
  pathArg: string | undefined,
  opts: CliOptions & { scan?: boolean },
  io: CliIo,
): Promise<0 | 1 | 2> {
  const secrets = [opts.apiKey, io.env.FLAGSMITH_API_KEY];
  const stderr = makeDiagnosticWriter(io, secrets);

  let cfg: ResolvedConfig;
  try {
    cfg = resolveConfig(pathArg, opts, io.env);
  } catch (err) {
    stderr(`expdoctor: ${errorMessage(err)}\n`);
    return 2;
  }

  const missing: string[] = [];
  if (cfg.apiUrl === undefined) missing.push('FLAGSMITH_API_URL (or --api-url)');
  if (cfg.apiKey === undefined) missing.push('FLAGSMITH_API_KEY (or --api-key)');
  if (cfg.environmentKey === undefined) missing.push('FLAGSMITH_ENVIRONMENT_KEY (or --environment-key)');
  if (missing.length > 0) {
    stderr(`expdoctor: check needs ${missing.join(', ')}\n`);
    return 2;
  }

  const apiUrl = cfg.apiUrl!;
  const apiKey = cfg.apiKey!;
  const environmentKey = cfg.environmentKey!;

  let facts: CodeFacts | null = null;
  if (opts.scan !== false) {
    try {
      facts = await scan(cfg.root, {
        ignore: cfg.ignore,
        onSkip: io.env.EXPDOCTOR_DEBUG
          ? (file: string, reason: string) => stderr(`debug: skipped ${file}: ${reason}\n`)
          : undefined,
      });
    } catch (err) {
      stderr(`expdoctor: ${errorMessage(err)}\n`);
      return 2;
    }
  }

  let snapshot: LiveSnapshot | null = null;
  let connectionFailed = false;
  let extra: Finding[] = [];
  try {
    snapshot = await createClient({ apiUrl, apiKey, fetch: io.fetch }).fetchSnapshot(environmentKey);
  } catch (err) {
    connectionFailed = true;
    extra = findingsForApiError(err, apiUrl);
  }

  const findings = runRules(facts, snapshot, cfg.rules, extra);
  writeReport(cfg, findings, io, secrets);
  return connectionFailed ? 2 : exitCodeFor(findings, cfg.failOn);
}

/** Run the `simulate` command. Returns 0 on success and 2 for usage, config or
 * connection failures. A dry run (no --yes) also returns 2 after printing the plan. */
export async function runSimulate(
  raw: RawSimulateArgs,
  io: CliIo & {
    createClient?: (envKey: string, sdkUrl: string, eventsUrl: string) => SimClient;
  },
): Promise<0 | 2> {
  const secrets = [io.env.FLAGSMITH_API_KEY];
  const stderr = makeDiagnosticWriter(io, secrets);
  const stdout = (s: string) => io.stdout(redact(s, secrets));

  let parsed: ParsedSimulateArgs;
  try {
    parsed = parseSimulateArgs(raw, io.env);
  } catch (err) {
    stderr(`expdoctor: ${errorMessage(err)}\n`);
    return 2;
  }

  const { options, environmentKey, sdkApiUrl, eventsUrl, yes } = parsed;

  if (!yes) {
    stdout(describePlan(options, { environmentKey, sdkApiUrl, eventsUrl }));
    stdout('\nRe-run with --yes to send this synthetic traffic.\n');
    return 2;
  }

  try {
    const client = (io.createClient ?? createSdkClient)(environmentKey, sdkApiUrl, eventsUrl);
    const result = await runSimulation(client, options);
    stdout(renderSimulation(result, options));
    return 0;
  } catch (err) {
    if (err instanceof SimulateError) {
      stderr(`expdoctor: ${errorMessage(err)}\n`);
    } else {
      stderr(`expdoctor: simulate failed: ${errorMessage(err)}\n`);
    }
    return 2;
  }
}

export function createProgram(): Command {
  const program = new Command();
  // Throw CommanderError on help/version/usage errors instead of process.exit.
  // Subcommands inherit this callback when they are created below.
  program.exitOverride();

  program
    .name('expdoctor')
    .description('A pre-flight checker for self-hosted Flagsmith experiments.')
    .version(VERSION)
    .addHelpText(
      'after',
      '\nExamples:\n' +
        '  $ expdoctor scan ./my-app\n' +
        '  $ FLAGSMITH_API_URL=http://localhost:8000 FLAGSMITH_API_KEY=... FLAGSMITH_ENVIRONMENT_KEY=... expdoctor check ./my-app\n' +
        '  $ expdoctor scan . --format github --fail-on warning\n',
    );

  const scan = program
    .command('scan [path]')
    .description('Statically analyse JS/TS files and package.json files (default: ".").')
    .option('--format <format>', 'Output format', 'text')
    .option('--fail-on <level>', 'Fail level (error, warning or never)', 'error')
    .option('--ignore <glob>', 'Path glob to ignore (repeatable)', collectGlob, [])
    .option('--config <file>', 'Path to a .expdoctor.json config file');
  scan.action(async (path: string | undefined, options: CliOptions) => {
    process.exitCode = await runScan(path, options, defaultIo());
  });

  const check = program
    .command('check [path]')
    .description('Statically analyse a codebase and check a live Flagsmith instance.')
    .option('--format <format>', 'Output format', 'text')
    .option('--fail-on <level>', 'Fail level (error, warning or never)', 'error')
    .option('--ignore <glob>', 'Path glob to ignore (repeatable)', collectGlob, [])
    .option('--config <file>', 'Path to a .expdoctor.json config file')
    .option('--api-url <url>', 'Flagsmith API URL')
    .option('--api-key <key>', 'Flagsmith Organisation API key')
    .option('--environment-key <key>', 'Flagsmith environment (client-side) key')
    .option('--no-scan', 'Run live checks only, skipping the static scan');
  check.action(
    async (
      path: string | undefined,
      options: CliOptions & { scan?: boolean },
    ) => {
      process.exitCode = await runCheck(path, options, defaultIo());
    },
  );

  const simulate = program
    .command('simulate')
    .description('Generate deterministic synthetic traffic through the Flagsmith SDK.')
    .option('--flag <name>', 'Experiment flag name')
    .option('--event <name>', 'Event name to track')
    .option('--users <n>', 'Number of synthetic users')
    .option('--rates <spec>', 'Variant conversion rates, e.g. control=0.10,annual_first=0.16')
    .option('--default-rate <p>', 'Conversion rate for variants not listed in --rates')
    .option('--prefix <s>', 'Identifier prefix for synthetic users')
    .option('--seed <n>', 'PRNG seed for deterministic traffic')
    .option('--environment-key <key>', 'Flagsmith environment (client-side) key')
    .option('--sdk-api-url <url>', 'Flagsmith SDK API URL')
    .option('--events-url <url>', 'Flagsmith events URL')
    .option('--yes', 'Confirm that simulated traffic may be sent');
  simulate.action(async (options: RawSimulateArgs) => {
    process.exitCode = await runSimulate(options, defaultIo());
  });

  return program;
}

function isExecutedDirectly(): boolean {
  const argv1 = process.argv[1];
  if (argv1 === undefined) {
    return false;
  }
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(argv1);
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) {
  try {
    await createProgram().parseAsync(process.argv);
  } catch (err) {
    if (err instanceof CommanderError) {
      const code = err.code;
      if (code === 'commander.helpDisplayed' || code === 'commander.version' || code === 'commander.help') {
        process.exitCode = 0;
      } else {
        process.exitCode = 2;
      }
    } else {
      throw err;
    }
  }
}
