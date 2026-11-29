import type { Location } from '../rules/types.js';

export type SdkKind = 'js' | 'react' | 'node' | 'unknown';

/** sdk = classification of the containing file */
export interface CallSite extends Location {
  sdk: SdkKind;
}

export interface ClientInit extends CallSite {
  enableEvents: true | false | 'missing' | 'dynamic';
  /** JS/React key `api`, Node key `apiUrl` */
  apiUrl: string | 'missing' | 'dynamic';
  /** eventProcessorConfig.eventsApiUrl */
  eventsApiUrl: string | 'missing' | 'dynamic';
}

/** name === null means the name is dynamic (not statically resolvable) */
export interface NamedCall extends CallSite {
  name: string | null;
  argCount: number;
}

export type ExperimentFlagCallKind = 'getExperimentFlag' | 'useExperiment' | 'trackExposureEvent';
export type FlagReadCallKind = 'getValue' | 'hasFeature' | 'getFlag' | 'getFeatureValue' | 'isFeatureEnabled';

export interface Dependency {
  name: string;
  range: string;
  /** POSIX path of the package.json relative to the scan root */
  packageJson: string;
  /** 1-based line of the dependency key in that package.json */
  line: number;
}

export interface CodeFacts {
  root: string;
  filesScanned: number;
  clientInits: ClientInit[];
  experimentFlagCalls: (NamedCall & { kind: ExperimentFlagCallKind })[];
  trackEventCalls: NamedCall[];
  flagReadCalls: (NamedCall & { kind: FlagReadCallKind })[];
  identifyCalls: CallSite[];
  flushCalls: (CallSite & { kind: 'flushEvents' | 'close' })[];
  dependencies: Dependency[];
}
