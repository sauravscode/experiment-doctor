// No flagsmith import: this file is classified as unknown.
export function log() {
  foo.trackEvent('orphan_event');
  foo.getExperimentFlag('pricing_cta');
  useExperiment('pricing_cta');
  bar.close();
  baz.identify('user-2');
  baz.getValue('other');
}
