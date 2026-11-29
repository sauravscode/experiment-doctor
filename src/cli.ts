#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { VERSION } from './version.js';

const NOT_IMPLEMENTED = 'Not implemented yet\n';

function notImplemented(): void {
  process.stderr.write(NOT_IMPLEMENTED);
  process.exitCode = 2;
}

function collectGlob(value: string, previous: string[]): string[] {
  return previous.concat([value]);
}

export function createProgram(): Command {
  const program = new Command();

  program
    .name('expdoctor')
    .description('A pre-flight checker for self-hosted Flagsmith experiments.')
    .version(VERSION);

  const scan = program
    .command('scan [path]')
    .description('Statically analyse JS/TS files and package.json files (default: ".").')
    .option('--format <format>', 'Output format', 'text')
    .option('--fail-on <level>', 'Fail level (error, warning or never)', 'error')
    .option('--ignore <glob>', 'Path glob to ignore (repeatable)', collectGlob, [])
    .option('--config <file>', 'Path to a .expdoctor.json config file');
  scan.action(notImplemented);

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
  check.action(notImplemented);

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
  simulate.action(notImplemented);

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
  await createProgram().parseAsync(process.argv);
}
