import flagsmith from 'flagsmith';

const API = 'http://localhost:8000/api/v1/';
const EVENTS = 'http://localhost:8000/api/';

flagsmith.init({
  environmentID: 'ser-js-env',
  enableEvents: true,
  api: API,
  eventProcessorConfig: { eventsApiUrl: EVENTS },
});

flagsmith.identify('user-1');
flagsmith.getValue('pricing_cta');
