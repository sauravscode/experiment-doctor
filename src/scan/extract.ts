import ts from 'typescript';
import type {
  ClientInit,
  CodeFacts,
  ExperimentFlagCallKind,
  FlagReadCallKind,
  NamedCall,
  SdkKind,
} from './types.js';
import { resolveString, topLevelConsts } from './literals.js';

export type { SdkKind, CallSite, ClientInit, NamedCall, CodeFacts } from './types.js';

/** CodeFacts without the fields supplied by {@link ../index.js}. */
export type FileFacts = Omit<CodeFacts, 'root' | 'filesScanned' | 'dependencies'>;

interface ExtractContext {
  sf: ts.SourceFile;
  relPath: string;
  sdk: SdkKind;
  consts: Map<string, string>;
  facts: FileFacts;
}

/** 1-based line/column of a node's start, with the POSIX scan-relative path. */
function loc(ctx: ExtractContext, node: ts.Node): { file: string; line: number; column: number } {
  const pos = ctx.sf.getLineAndCharacterOfPosition(node.getStart(ctx.sf));
  return { file: ctx.relPath, line: pos.line + 1, column: pos.character + 1 };
}

/**
 * The text of an object-literal member name when it is a plain Identifier or
 * StringLiteral, else null. Numeric and computed names are not matched.
 */
function memberNameText(member: ts.ObjectLiteralElementLike): string | null {
  if (
    ts.isPropertyAssignment(member) ||
    ts.isShorthandPropertyAssignment(member) ||
    ts.isMethodDeclaration(member)
  ) {
    const name = member.name;
    if (ts.isIdentifier(name) || ts.isStringLiteral(name)) {
      return name.text;
    }
  }
  return null;
}

function propertyNamed(obj: ts.ObjectLiteralExpression, name: string): ts.ObjectLiteralElementLike | undefined {
  return obj.properties.find((member) => memberNameText(member) === name);
}

function hasSpread(obj: ts.ObjectLiteralExpression): boolean {
  return obj.properties.some((member) => ts.isSpreadAssignment(member));
}

/** True when the object has a direct `identity` property assignment or shorthand. */
function hasIdentityProperty(obj: ts.ObjectLiteralExpression): boolean {
  const member = propertyNamed(obj, 'identity');
  if (member === undefined) return false;
  return ts.isPropertyAssignment(member) || ts.isShorthandPropertyAssignment(member);
}

function readEnableEvents(obj: ts.ObjectLiteralExpression): ClientInit['enableEvents'] {
  const prop = propertyNamed(obj, 'enableEvents');
  if (prop !== undefined) {
    if (ts.isPropertyAssignment(prop)) {
      if (prop.initializer.kind === ts.SyntaxKind.TrueKeyword) {
        return true;
      }
      if (prop.initializer.kind === ts.SyntaxKind.FalseKeyword) {
        return false;
      }
      return 'dynamic';
    }
    // ShorthandPropertyAssignment or MethodDeclaration cannot be a boolean literal.
    return 'dynamic';
  }
  return hasSpread(obj) ? 'dynamic' : 'missing';
}

function readStringKey(
  obj: ts.ObjectLiteralExpression,
  name: string,
  consts: Map<string, string>,
): ClientInit['apiUrl'] {
  const prop = propertyNamed(obj, name);
  if (prop !== undefined) {
    if (ts.isPropertyAssignment(prop)) {
      return resolveString(prop.initializer, consts) ?? 'dynamic';
    }
    // ShorthandPropertyAssignment or MethodDeclaration is never a literal.
    return 'dynamic';
  }
  return hasSpread(obj) ? 'dynamic' : 'missing';
}

function readEventsApiUrl(
  obj: ts.ObjectLiteralExpression,
  consts: Map<string, string>,
): ClientInit['eventsApiUrl'] {
  const prop = propertyNamed(obj, 'eventProcessorConfig');
  if (prop === undefined) {
    return hasSpread(obj) ? 'dynamic' : 'missing';
  }
  if (!ts.isPropertyAssignment(prop)) {
    // ShorthandPropertyAssignment / MethodDeclaration has no statically-known object.
    return 'dynamic';
  }
  const initializer = prop.initializer;
  if (!ts.isObjectLiteralExpression(initializer)) {
    return 'dynamic';
  }
  return readStringKey(initializer, 'eventsApiUrl', consts);
}

function clientInitStates(
  obj: ts.ObjectLiteralExpression,
  consts: Map<string, string>,
  apiKey: 'api' | 'apiUrl',
): Pick<ClientInit, 'enableEvents' | 'apiUrl' | 'eventsApiUrl'> {
  return {
    enableEvents: readEnableEvents(obj),
    apiUrl: readStringKey(obj, apiKey, consts),
    eventsApiUrl: readEventsApiUrl(obj, consts),
  };
}

/** `new Flagsmith({ environmentKey: ... })` — node-style client init. */
function maybeNodeInit(ctx: ExtractContext, node: ts.NewExpression): void {
  if (!ts.isIdentifier(node.expression)) {
    return;
  }
  const options = node.arguments?.[0];
  if (options === undefined || !ts.isObjectLiteralExpression(options)) {
    return;
  }
  if (propertyNamed(options, 'environmentKey') === undefined) {
    return;
  }
  ctx.facts.clientInits.push({
    ...loc(ctx, node),
    sdk: ctx.sdk,
    ...clientInitStates(options, ctx.consts, 'apiUrl'),
  });
}

/** `flagsmith.init({ environmentID: ... })` — js-style client init. */
function maybeInitCall(ctx: ExtractContext, node: ts.CallExpression): void {
  const callee = node.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'init') {
    return;
  }
  const options = node.arguments[0];
  if (options === undefined || !ts.isObjectLiteralExpression(options)) {
    return;
  }
  if (propertyNamed(options, 'environmentID') === undefined) {
    return;
  }
  ctx.facts.clientInits.push({
    ...loc(ctx, node),
    sdk: ctx.sdk,
    ...clientInitStates(options, ctx.consts, 'api'),
  });
  if ((ctx.sdk === 'js' || ctx.sdk === 'react') && hasIdentityProperty(options)) {
    ctx.facts.identifyCalls.push({ ...loc(ctx, node), sdk: ctx.sdk });
  }
}

/** `<FlagsmithProvider options={{ environmentID: ... }} ...>` — react init. */
function maybeReactInit(ctx: ExtractContext, node: ts.JsxAttribute): void {
  if (!ts.isIdentifier(node.name) || node.name.text !== 'options') {
    return;
  }
  const element = node.parent.parent;
  if (!ts.isJsxOpeningElement(element) && !ts.isJsxSelfClosingElement(element)) {
    return;
  }
  if (!ts.isIdentifier(element.tagName) || element.tagName.text !== 'FlagsmithProvider') {
    return;
  }
  const initializer = node.initializer;
  if (initializer === undefined || !ts.isJsxExpression(initializer)) {
    return;
  }
  const options = initializer.expression;
  if (options === undefined || !ts.isObjectLiteralExpression(options)) {
    return;
  }
  if (propertyNamed(options, 'environmentID') === undefined) {
    return;
  }
  ctx.facts.clientInits.push({
    ...loc(ctx, element),
    sdk: ctx.sdk,
    ...clientInitStates(options, ctx.consts, 'api'),
  });
  if ((ctx.sdk === 'js' || ctx.sdk === 'react') && hasIdentityProperty(options)) {
    ctx.facts.identifyCalls.push({ ...loc(ctx, element), sdk: ctx.sdk });
  }
}

const EXPERIMENT_CALL_KINDS = new Map<string, ExperimentFlagCallKind>([
  ['getExperimentFlag', 'getExperimentFlag'],
  ['trackExposureEvent', 'trackExposureEvent'],
]);

const FLAG_READ_KINDS = new Map<string, FlagReadCallKind>([
  ['getValue', 'getValue'],
  ['hasFeature', 'hasFeature'],
  ['getFlag', 'getFlag'],
  ['getFeatureValue', 'getFeatureValue'],
  ['isFeatureEnabled', 'isFeatureEnabled'],
]);

function baseNamedCall(ctx: ExtractContext, node: ts.CallExpression): NamedCall {
  return {
    ...loc(ctx, node),
    sdk: ctx.sdk,
    name: resolveString(node.arguments[0], ctx.consts),
    argCount: node.arguments.length,
  };
}

/** Method calls matched by property name, plus the bare `useExperiment` hook. */
function maybeMethodCall(ctx: ExtractContext, node: ts.CallExpression): void {
  const callee = node.expression;

  if (ts.isPropertyAccessExpression(callee)) {
    const name = callee.name.text;

    const experimentKind = EXPERIMENT_CALL_KINDS.get(name);
    if (experimentKind !== undefined) {
      // getExperimentFlag / trackExposureEvent are recorded in every file.
      ctx.facts.experimentFlagCalls.push({ ...baseNamedCall(ctx, node), kind: experimentKind });
      return;
    }

    if (name === 'trackEvent') {
      const firstArg = node.arguments[0];
      if (firstArg !== undefined && ts.isObjectLiteralExpression(firstArg)) {
        // An object literal in argument zero is an unrelated telemetry API
        // shape (e.g. appInsights.trackEvent({ name })); skip it.
        return;
      }
      // trackEvent is recorded in every file.
      ctx.facts.trackEventCalls.push(baseNamedCall(ctx, node));
      return;
    }

    if (name === 'close') {
      // `close` counts only in files classified as the Node SDK.
      if (ctx.sdk === 'node') {
        ctx.facts.flushCalls.push({ ...loc(ctx, node), sdk: ctx.sdk, kind: 'close' });
      }
      return;
    }

    if (name === 'flushEvents') {
      if (ctx.sdk !== 'unknown') {
        ctx.facts.flushCalls.push({ ...loc(ctx, node), sdk: ctx.sdk, kind: 'flushEvents' });
      }
      return;
    }

    if (name === 'identify') {
      if (ctx.sdk !== 'unknown') {
        ctx.facts.identifyCalls.push({ ...loc(ctx, node), sdk: ctx.sdk });
      }
      return;
    }

    const readKind = FLAG_READ_KINDS.get(name);
    if (readKind !== undefined) {
      if (ctx.sdk !== 'unknown') {
        ctx.facts.flagReadCalls.push({ ...baseNamedCall(ctx, node), kind: readKind });
      }
      return;
    }

    return;
  }

  if (ts.isIdentifier(callee) && callee.text === 'useExperiment') {
    // Bare useExperiment() call, recorded in every file.
    ctx.facts.experimentFlagCalls.push({
      ...loc(ctx, node),
      sdk: ctx.sdk,
      kind: 'useExperiment',
      name: resolveString(node.arguments[0], ctx.consts),
      argCount: node.arguments.length,
    });
  }
}

/**
 * Walk a parsed source file once and extract every Flagsmith SDK usage fact.
 * Results appear in source order (pre-order traversal).
 */
export function extractFile(sf: ts.SourceFile, relPath: string, sdk: SdkKind): FileFacts {
  const ctx: ExtractContext = {
    sf,
    relPath,
    sdk,
    consts: topLevelConsts(sf),
    facts: {
      clientInits: [],
      experimentFlagCalls: [],
      trackEventCalls: [],
      flagReadCalls: [],
      identifyCalls: [],
      flushCalls: [],
    },
  };

  const visit = (node: ts.Node): void => {
    if (ts.isNewExpression(node)) {
      maybeNodeInit(ctx, node);
    } else if (ts.isCallExpression(node)) {
      maybeInitCall(ctx, node);
      maybeMethodCall(ctx, node);
    } else if (ts.isJsxAttribute(node)) {
      maybeReactInit(ctx, node);
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return ctx.facts;
}
