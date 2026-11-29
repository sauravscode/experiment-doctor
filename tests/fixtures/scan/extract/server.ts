import { Flagsmith } from '@flagsmith/nodejs';

const API_URL = 'http://localhost:8000/api/v1/';
const EVENTS_URL = 'http://localhost:8000/api/';
const FLAG_NAME = 'pricing_cta';

const flagsmith = new Flagsmith({
  environmentKey: 'ser-env-key',
  enableEvents: true,
  apiUrl: API_URL,
  eventProcessorConfig: {
    eventsApiUrl: EVENTS_URL,
  },
});

export async function run(userId: string) {
  const variant = await flagsmith.getExperimentFlag(FLAG_NAME, userId);
  await flagsmith.trackEvent('signup_completed', { identifier: userId });
  await flagsmith.close();
  return variant;
}
