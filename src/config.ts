import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Finding } from './rules/types.js';
import type { RuleOverrides } from './rules/index.js';
import { ALL_RULE_IDS } from './rules/index.js';

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export type OutputFormat = 'text' | 'json' | 'markdown' | 'github';
export type FailOn = 'error' | 'warning' | 'never';

export interface CliOptions {
  format?: string;
  failOn?: string;
  ignore?: string[];
  config?: string;
  apiUrl?: string;
  apiKey?: string;
  environmentKey?: string;
}

export interface ResolvedConfig {
  /** absolute scan root */
  root: string;
  /** the path argument as the user gave it, POSIX-style, default '.' */
  displayRoot: string;
  format: OutputFormat;
  failOn: FailOn;
  /** config-file ignore first, then CLI --ignore */
  ignore: string[];
  rules: RuleOverrides;
  apiUrl?: string;
  apiKey?: string;
  environmentKey?: string;
}

const FORMATS: readonly string[] = ['text', 'json', 'markdown', 'github'];
const FAIL_ON_LEVELS: readonly string[] = ['error', 'warning', 'never'];
const RULE_VALUES: readonly string[] = ['off', 'error', 'warning', 'info'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toPosixPath(path: string): string {
  return path.replace(/\\/g, '/');
}

function nonEmpty(value: string | undefined): string | undefined {
  return value !== undefined && value !== '' ? value : undefined;
}

export function loadConfigFile(path: string): { ignore: string[]; rules: RuleOverrides } {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new ConfigError(`Could not read config file ${path}: ${detail}`);
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ConfigError(`Config file ${path} is not valid JSON`);
  }

  if (!isRecord(data)) {
    throw new ConfigError(`Config file ${path} must contain a JSON object`);
  }

  const ignore: string[] = [];
  const rules: RuleOverrides = {};

  for (const [key, value] of Object.entries(data)) {
    if (key === 'ignore') {
      if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
        throw new ConfigError(`Config file ${path}: "ignore" must be an array of strings`);
      }
      ignore.push(...(value as string[]));
      continue;
    }

    if (key === 'rules') {
      if (!isRecord(value)) {
        throw new ConfigError(`Config file ${path}: "rules" must be an object`);
      }
      for (const [ruleId, ruleValue] of Object.entries(value)) {
        if (!ALL_RULE_IDS.includes(ruleId)) {
          throw new ConfigError(`Config file ${path}: unknown rule id "${ruleId}"`);
        }
        if (typeof ruleValue !== 'string' || !RULE_VALUES.includes(ruleValue)) {
          throw new ConfigError(`Config file ${path}: invalid value "${String(ruleValue)}" for rule ${ruleId}`);
        }
        rules[ruleId] = ruleValue as 'off' | 'error' | 'warning' | 'info';
      }
      continue;
    }

    throw new ConfigError(`Config file ${path}: unknown key "${key}"`);
  }

  return { ignore, rules };
}

export function resolveConfig(
  pathArg: string | undefined,
  opts: CliOptions,
  env: Record<string, string | undefined> = process.env,
): ResolvedConfig {
  const root = resolve(pathArg ?? '.');

  let configPath: string | null = null;
  if (opts.config !== undefined) {
    if (!existsSync(opts.config)) {
      throw new ConfigError(`Config file ${opts.config} does not exist`);
    }
    configPath = opts.config;
  } else {
    const defaultPath = resolve(root, '.expdoctor.json');
    if (existsSync(defaultPath)) configPath = defaultPath;
  }

  const fileConfig: { ignore: string[]; rules: RuleOverrides } =
    configPath === null ? { ignore: [], rules: {} } : loadConfigFile(configPath);

  const formatValue = opts.format ?? 'text';
  if (!FORMATS.includes(formatValue)) {
    throw new ConfigError(`Invalid --format "${formatValue}"; expected one of: text, json, markdown, github`);
  }

  const failOnValue = opts.failOn ?? 'error';
  if (!FAIL_ON_LEVELS.includes(failOnValue)) {
    throw new ConfigError(`Invalid --fail-on "${failOnValue}"; expected one of: error, warning, never`);
  }

  const apiUrl = nonEmpty(opts.apiUrl) ?? nonEmpty(env.FLAGSMITH_API_URL);
  const apiKey = nonEmpty(opts.apiKey) ?? nonEmpty(env.FLAGSMITH_API_KEY);
  const environmentKey = nonEmpty(opts.environmentKey) ?? nonEmpty(env.FLAGSMITH_ENVIRONMENT_KEY);

  const resolved: ResolvedConfig = {
    root,
    displayRoot: toPosixPath(pathArg ?? '.'),
    format: formatValue as OutputFormat,
    failOn: failOnValue as FailOn,
    ignore: [...fileConfig.ignore, ...(opts.ignore ?? [])],
    rules: fileConfig.rules,
  };
  if (apiUrl !== undefined) resolved.apiUrl = apiUrl;
  if (apiKey !== undefined) resolved.apiKey = apiKey;
  if (environmentKey !== undefined) resolved.environmentKey = environmentKey;

  return resolved;
}

export function exitCodeFor(findings: Finding[], failOn: FailOn): 0 | 1 {
  if (failOn === 'never') return 0;
  if (failOn === 'error') {
    return findings.some((finding) => finding.severity === 'error') ? 1 : 0;
  }
  return findings.some((finding) => finding.severity === 'error' || finding.severity === 'warning') ? 1 : 0;
}
