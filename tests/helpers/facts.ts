import type {
  CallSite,
  ClientInit,
  CodeFacts,
  Dependency,
  ExperimentFlagCallKind,
  FlagReadCallKind,
  NamedCall,
} from '../../src/scan/types.js';

/** Builds a CodeFacts with every array empty. */
export function emptyFacts(overrides: Partial<CodeFacts> = {}): CodeFacts {
  return {
    root: '/repo',
    filesScanned: 0,
    clientInits: [],
    experimentFlagCalls: [],
    trackEventCalls: [],
    flagReadCalls: [],
    identifyCalls: [],
    flushCalls: [],
    dependencies: [],
    ...overrides,
  };
}

export function site(file: string, line = 1, column = 1, sdk: CallSite['sdk'] = 'js'): CallSite {
  return { file, line, column, sdk };
}

export function init(overrides: Partial<ClientInit> = {}): ClientInit {
  return {
    file: 'src/app.js',
    line: 1,
    column: 1,
    sdk: 'js',
    enableEvents: true,
    apiUrl: 'missing',
    eventsApiUrl: 'missing',
    ...overrides,
  };
}

export function expCall(
  overrides: Partial<NamedCall & { kind: ExperimentFlagCallKind }> = {},
): NamedCall & { kind: ExperimentFlagCallKind } {
  return {
    file: 'src/app.js',
    line: 1,
    column: 1,
    sdk: 'js',
    name: 'pricing_cta',
    argCount: 1,
    kind: 'getExperimentFlag',
    ...overrides,
  };
}

export function trackCall(overrides: Partial<NamedCall> = {}): NamedCall {
  return {
    file: 'src/app.js',
    line: 1,
    column: 1,
    sdk: 'js',
    name: 'signup_completed',
    argCount: 1,
    ...overrides,
  };
}

export function readCall(
  overrides: Partial<NamedCall & { kind: FlagReadCallKind }> = {},
): NamedCall & { kind: FlagReadCallKind } {
  return {
    file: 'src/app.js',
    line: 1,
    column: 1,
    sdk: 'js',
    name: 'pricing_cta',
    argCount: 1,
    kind: 'getValue',
    ...overrides,
  };
}

export function identifyCall(overrides: Partial<CallSite> = {}): CallSite {
  return {
    file: 'src/app.js',
    line: 1,
    column: 1,
    sdk: 'js',
    ...overrides,
  };
}

export function flushCall(
  overrides: Partial<CallSite & { kind: 'flushEvents' | 'close' }> = {},
): CallSite & { kind: 'flushEvents' | 'close' } {
  return {
    file: 'src/app.js',
    line: 1,
    column: 1,
    sdk: 'node',
    kind: 'close',
    ...overrides,
  };
}

export function dep(overrides: Partial<Dependency> = {}): Dependency {
  return {
    name: '@flagsmith/nodejs',
    range: '^9.4.0',
    packageJson: 'package.json',
    line: 10,
    ...overrides,
  };
}
