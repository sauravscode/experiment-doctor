import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ApiError,
  createClient,
  normalizeApiUrl,
  type FetchLike,
} from '../../src/api/client.js';
import type { LiveSnapshot } from '../../src/api/types.js';

const KEY = 'org-key-super-secret-0001';
const ENV = 'ENVKEY_FIXTURE';
const MALFORMED_REASON = 'unexpected response shape from Flagsmith';
const INCOMPLETE_REASON = 'incomplete paginated response from Flagsmith';

function fixture(name: string): unknown {
  const file = path.resolve(import.meta.dirname, '../fixtures/live', `${name}.json`);
  return JSON.parse(readFileSync(file, 'utf8')) as unknown;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

type Router = (url: URL) => Response | undefined;

function fetchMock(routes: Router[]): { fetch: FetchLike; requests: URL[] } {
  const requests: URL[] = [];
  const fetch: FetchLike = async (input, init) => {
    const url = new URL(input);
    requests.push(url);
    for (const route of routes) {
      const response = route(url);
      if (response !== undefined) return response;
    }
    throw new Error(`Unexpected URL: ${url.toString()}`);
  };
  return { fetch, requests };
}

function endsWith(url: URL, suffix: string): boolean {
  return url.pathname.endsWith(suffix);
}

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    return err as ApiError;
  }
  throw new Error('expected the promise to reject');
}

describe('normalizeApiUrl', () => {
  it('appends /api/v1/ to a bare host', () => {
    expect(normalizeApiUrl('http://localhost:8000')).toBe('http://localhost:8000/api/v1/');
  });

  it('keeps an /api/v1/ URL unchanged', () => {
    expect(normalizeApiUrl('http://localhost:8000/api/v1/')).toBe('http://localhost:8000/api/v1/');
  });

  it('normalises a path-prefixed URL without a trailing slash', () => {
    expect(normalizeApiUrl('https://x.example/flagsmith/api/v1')).toBe(
      'https://x.example/flagsmith/api/v1/',
    );
  });

  it('strips trailing slashes before appending', () => {
    expect(normalizeApiUrl('http://localhost:8000///')).toBe('http://localhost:8000/api/v1/');
  });
});

const probeRoute: Router = (url) =>
  endsWith(url, `/environments/${ENV}/`) ? jsonResponse({}) : undefined;

const warehouseRoute: Router = (url) =>
  endsWith(url, `/environments/${ENV}/warehouse-connections/`)
    ? jsonResponse(fixture('warehouse-connections'))
    : undefined;

const eventsRoute: Router = (url) =>
  endsWith(url, '/warehouse-connections/1/events/') ? jsonResponse(fixture('warehouse-events')) : undefined;

const experimentsRoute: Router = (url) =>
  endsWith(url, `/environments/${ENV}/experiments/`) ? jsonResponse(fixture('experiments-list')) : undefined;

const detailRoutes: Router[] = [
  (url) =>
    endsWith(url, '/experiments/1/results/') ? jsonResponse(fixture('results-populated')) : undefined,
  (url) =>
    endsWith(url, '/experiments/3/results/') ? jsonResponse(fixture('results-null')) : undefined,
  (url) =>
    endsWith(url, '/experiments/1/') ? jsonResponse(fixture('experiment-detail-running')) : undefined,
  (url) =>
    endsWith(url, '/experiments/3/')
      ? jsonResponse(fixture('experiment-detail-paused-keyless'))
      : undefined,
];

const metricsRoute: Router = (url) =>
  endsWith(url, `/environments/${ENV}/experiment-metrics/`) ? jsonResponse(fixture('metrics-list')) : undefined;

describe('fetchSnapshot happy path', () => {
  it('builds a LiveSnapshot from the M0 fixtures', async () => {
    const { fetch, requests } = fetchMock([
      probeRoute,
      warehouseRoute,
      eventsRoute,
      experimentsRoute,
      ...detailRoutes,
      metricsRoute,
    ]);
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const snapshot = await client.fetchSnapshot(ENV);

    expect(snapshot.apiUrl).toBe('http://localhost:8000/api/v1/');
    expect(snapshot.environmentKey).toBe(ENV);
    expect(snapshot.warehouses).toHaveLength(1);
    expect(snapshot.warehouses[0]).toMatchObject({ id: 1, status: 'connected' });
    expect(snapshot.warehouseEvents).toEqual(fixture('warehouse-events'));
    expect(snapshot.experiments.map((e) => [e.id, e.name, e.status])).toEqual([
      [3, 'Checkout test', 'paused'],
      [1, 'Pricing CTA test', 'running'],
    ]);
    expect(snapshot.metrics).toHaveLength(1);
    expect(snapshot.metrics[0]?.definition.event).toBe('signup_completed');
    expect(Object.keys(snapshot.results).map(Number).sort((a, b) => a - b)).toEqual([1, 3]);
    expect(snapshot.results[1]).not.toBeNull();
    expect(snapshot.results[3]).toBeNull();

    // The environment probe is always the first request.
    expect(requests[0]?.pathname).toBe(`/api/v1/environments/${ENV}/`);
  });

  it('treats {} as an empty results envelope', async () => {
    const { fetch } = fetchMock([
      probeRoute,
      (url) =>
        endsWith(url, `/environments/${ENV}/warehouse-connections/`) ? jsonResponse([]) : undefined,
      experimentsRoute,
      (url) =>
        endsWith(url, '/experiments/3/results/') ? jsonResponse({}) : undefined,
      (url) =>
        endsWith(url, '/experiments/1/results/') ? jsonResponse(fixture('results-populated')) : undefined,
      (url) =>
        endsWith(url, '/experiments/3/')
          ? jsonResponse(fixture('experiment-detail-paused-keyless'))
          : undefined,
      (url) =>
        endsWith(url, '/experiments/1/') ? jsonResponse(fixture('experiment-detail-running')) : undefined,
      metricsRoute,
    ]);
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const snapshot = await client.fetchSnapshot(ENV);
    expect(snapshot.results[3]).toBeNull();
    expect(snapshot.results[1]).not.toBeNull();
  });

  it('accepts an explicit null payload before computation', async () => {
    const { fetch } = fetchMock([
      probeRoute,
      (url) =>
        endsWith(url, `/environments/${ENV}/warehouse-connections/`) ? jsonResponse([]) : undefined,
      experimentsRoute,
      (url) =>
        endsWith(url, '/experiments/3/results/') ? jsonResponse(fixture('results-null')) : undefined,
      (url) =>
        endsWith(url, '/experiments/1/results/')
          ? jsonResponse({
              results: {
                as_of: null,
                last_error_at: null,
                refresh_requested_at: null,
                is_final: false,
                payload: null,
              },
            })
          : undefined,
      (url) =>
        endsWith(url, '/experiments/3/')
          ? jsonResponse(fixture('experiment-detail-paused-keyless'))
          : undefined,
      (url) =>
        endsWith(url, '/experiments/1/') ? jsonResponse(fixture('experiment-detail-running')) : undefined,
      metricsRoute,
    ]);
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const snapshot = await client.fetchSnapshot(ENV);
    expect(snapshot.results[1]).toMatchObject({ as_of: null, payload: null });
    expect(snapshot.results[3]).toBeNull();
  });

  it('sends the Api-Key header, Accept header and a timeout signal', async () => {
    let captured: RequestInit | undefined;
    const fetch: FetchLike = async (_input, init) => {
      captured = init;
      return jsonResponse({});
    };
    const client = createClient({
      apiUrl: 'http://localhost:8000/api/v1/',
      apiKey: KEY,
      fetch,
      timeoutMs: 4000,
    });

    const snapshot = await client.fetchSnapshot(ENV);
    expect(snapshot.warehouses).toEqual([]);

    expect(captured).toBeDefined();
    const headers = captured!.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Api-Key ${KEY}`);
    expect(headers.Accept).toBe('application/json');
    expect(captured!.signal).toBeInstanceOf(AbortSignal);
  });
});

describe('pagination', () => {
  it('follows an absolute same-origin next URL and merges pages', async () => {
    const { fetch } = fetchMock([
      probeRoute,
      (url) =>
        endsWith(url, `/environments/${ENV}/warehouse-connections/`) ? jsonResponse([]) : undefined,
      (url) => {
        if (!endsWith(url, `/environments/${ENV}/experiments/`)) return undefined;
        if (url.search.includes('page=2')) {
          return jsonResponse(fixture('variants/experiments-list-page2'));
        }
        return jsonResponse(fixture('experiments-list-page1'));
      },
      ...detailRoutes,
      metricsRoute,
    ]);
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const snapshot = await client.fetchSnapshot(ENV);
    expect(snapshot.experiments.map((e) => e.id)).toEqual([3, 1]);
  });

  it('accepts a plain-array response shape (warehouse list)', async () => {
    const { fetch } = fetchMock([
      probeRoute,
      warehouseRoute,
      eventsRoute,
      experimentsRoute,
      ...detailRoutes,
      metricsRoute,
    ]);
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const snapshot = await client.fetchSnapshot(ENV);
    // warehouse-connections.json is a plain JSON array, not {results:[...]}.
    expect(Array.isArray(snapshot.warehouses)).toBe(true);
    expect(snapshot.warehouses).toHaveLength(1);
  });

  it('rejects a non-empty next continuation on the 50th page', async () => {
    let experimentRequests = 0;
    const { fetch, requests } = fetchMock([
      probeRoute,
      (url) =>
        endsWith(url, `/environments/${ENV}/warehouse-connections/`) ? jsonResponse([]) : undefined,
      (url) => {
        if (!endsWith(url, `/environments/${ENV}/experiments/`)) return undefined;
        experimentRequests += 1;
        const page = Number(new URLSearchParams(url.search).get('page') ?? '1');
        return jsonResponse({
          count: 999,
          next: `http://localhost:8000/api/v1/environments/${ENV}/experiments/?page=${page + 1}&page_size=1`,
          results: [],
        });
      },
      (url) =>
        endsWith(url, `/environments/${ENV}/experiment-metrics/`)
          ? jsonResponse({ count: 0, next: null, results: [] })
          : undefined,
    ]);
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const err = await rejection(client.fetchSnapshot(ENV));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe('http');
    expect(err.method).toBe('GET');
    expect(err.host).toBe('localhost:8000');
    expect(err.path).toContain('?page=50&page_size=1');
    expect(err.status).toBe(200);
    expect(err.message).toContain(INCOMPLETE_REASON);
    expect(err.message).not.toContain('page=51');
    expect(experimentRequests).toBe(50);
    expect(requests.every((url) => url.origin === 'http://localhost:8000')).toBe(true);
  });

  it('accepts a terminal page 50', async () => {
    let experimentRequests = 0;
    const { fetch } = fetchMock([
      probeRoute,
      (url) =>
        endsWith(url, `/environments/${ENV}/warehouse-connections/`) ? jsonResponse([]) : undefined,
      (url) => {
        if (!endsWith(url, `/environments/${ENV}/experiments/`)) return undefined;
        experimentRequests += 1;
        const page = Number(new URLSearchParams(url.search).get('page') ?? '1');
        if (page === 50) {
          return jsonResponse({ count: 999, next: null, results: [] });
        }
        return jsonResponse({
          count: 999,
          next: `http://localhost:8000/api/v1/environments/${ENV}/experiments/?page=${page + 1}&page_size=1`,
          results: [],
        });
      },
      (url) =>
        endsWith(url, `/environments/${ENV}/experiment-metrics/`)
          ? jsonResponse({ count: 0, next: null, results: [] })
          : undefined,
    ]);
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const snapshot = await client.fetchSnapshot(ENV);
    expect(experimentRequests).toBe(50);
    expect(snapshot.experiments).toEqual([]);
    expect(snapshot.metrics).toEqual([]);
  });

  const unusableNextCases: { name: string; next: string; status?: number; marker?: string }[] = [
    { name: 'an absolute cross-origin next URL', next: 'https://evil.example/steal', marker: 'evil.example' },
    { name: 'an unparseable next URL', next: 'http://[', marker: 'http://[' },
    { name: 'a protocol-relative next URL', next: '//evil.example/x', marker: 'evil.example' },
    { name: 'a same-host different-port next URL', next: 'http://localhost:9999/x', status: 206, marker: '9999' },
  ];

  for (const { name, next, status, marker } of unusableNextCases) {
    it(`rejects ${name}`, async () => {
      const { fetch, requests } = fetchMock([
        probeRoute,
        (url) =>
          endsWith(url, `/environments/${ENV}/warehouse-connections/`) ? jsonResponse([]) : undefined,
        (url) => {
          if (!endsWith(url, `/environments/${ENV}/experiments/`)) return undefined;
          return jsonResponse({ count: 999, next, results: [] }, status ?? 200);
        },
        (url) =>
          endsWith(url, `/environments/${ENV}/experiment-metrics/`)
            ? jsonResponse({ count: 0, next: null, results: [] })
            : undefined,
      ]);
      const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

      const err = await rejection(client.fetchSnapshot(ENV));
      expect(err).toBeInstanceOf(ApiError);
      expect(err.kind).toBe('http');
      expect(err.method).toBe('GET');
      expect(err.host).toBe('localhost:8000');
      expect(err.path).toContain(`/environments/${ENV}/experiments/`);
      expect(err.status).toBe(status ?? 200);
      expect(err.message).toContain(INCOMPLETE_REASON);
      if (marker !== undefined) expect(err.message).not.toContain(marker);
      expect(requests.every((url) => url.origin === 'http://localhost:8000')).toBe(true);
      expect(requests.filter((url) => url.pathname.endsWith('/experiments/'))).toHaveLength(1);
    });
  }
});

describe('completed experiments', () => {
  it('skips completed experiments and never fetches their detail', async () => {
    const { fetch, requests } = fetchMock([
      probeRoute,
      (url) =>
        endsWith(url, `/environments/${ENV}/warehouse-connections/`) ? jsonResponse([]) : undefined,
      (url) =>
        endsWith(url, `/environments/${ENV}/experiments/`)
          ? jsonResponse(fixture('variants/experiments-list-completed'))
          : undefined,
      (url) =>
        endsWith(url, '/experiments/1/results/') ? jsonResponse(fixture('results-populated')) : undefined,
      (url) =>
        endsWith(url, '/experiments/1/') ? jsonResponse(fixture('experiment-detail-running')) : undefined,
      (url) =>
        endsWith(url, `/environments/${ENV}/experiment-metrics/`)
          ? jsonResponse({ count: 0, next: null, results: [] })
          : undefined,
    ]);
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const snapshot = await client.fetchSnapshot(ENV);
    expect(snapshot.experiments.map((e) => e.id)).toEqual([1]);
    // The completed experiment (id 9) must never be probed via detail/results.
    expect(requests.some((url) => url.pathname.includes('/experiments/9/'))).toBe(false);
  });
});

describe('error mapping', () => {
  it('maps a 404 probe to environment-not-found without leaking the key', async () => {
    const { fetch } = fetchMock([
      (url) =>
        endsWith(url, `/environments/${ENV}/`)
          ? jsonResponse(fixture('error-404-environment'), 404)
          : undefined,
    ]);
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const err = await rejection(client.fetchSnapshot(ENV));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe('environment-not-found');
    expect(err.status).toBe(404);
    expect(err.host).toBe('localhost:8000');
    expect(err.message).toContain('404');
    expect(err.message).toContain('localhost:8000');
    expect(err.message).not.toContain(KEY);
  });

  it('maps 403 on warehouse-connections to forbidden', async () => {
    const { fetch } = fetchMock([
      probeRoute,
      (url) =>
        endsWith(url, `/environments/${ENV}/warehouse-connections/`)
          ? jsonResponse(fixture('error-403-experimentation-disabled'), 403)
          : undefined,
    ]);
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const err = await rejection(client.fetchSnapshot(ENV));
    expect(err.kind).toBe('forbidden');
    expect(err.status).toBe(403);
    expect(err.message).not.toContain(KEY);
  });

  it('maps 401 to unauthorized', async () => {
    const { fetch } = fetchMock([
      (url) =>
        endsWith(url, `/environments/${ENV}/`) ? jsonResponse(fixture('error-401'), 401) : undefined,
    ]);
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const err = await rejection(client.fetchSnapshot(ENV));
    expect(err.kind).toBe('unauthorized');
    expect(err.status).toBe(401);
    expect(err.message).not.toContain(KEY);
  });

  it('maps a rejected fetch to unreachable', async () => {
    const fetch: FetchLike = async () => {
      throw new Error('connect ECONNREFUSED');
    };
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const err = await rejection(client.fetchSnapshot(ENV));
    expect(err.kind).toBe('unreachable');
    expect(err.status).toBeUndefined();
    expect(err.message).toContain('connect ECONNREFUSED');
    expect(err.message).not.toContain(KEY);
  });

  it('treats 400/503 from the events endpoint as unsupported', async () => {
    const { fetch } = fetchMock([
      probeRoute,
      warehouseRoute,
      (url) =>
        endsWith(url, '/warehouse-connections/1/events/')
          ? jsonResponse({ detail: 'not available' }, 503)
          : undefined,
      experimentsRoute,
      ...detailRoutes,
      metricsRoute,
    ]);
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const snapshot = await client.fetchSnapshot(ENV);
    expect(snapshot.warehouseEvents).toBe('unsupported');
  });

  it('does not request events when no warehouse exists', async () => {
    const { fetch, requests } = fetchMock([
      probeRoute,
      (url) =>
        endsWith(url, `/environments/${ENV}/warehouse-connections/`) ? jsonResponse([]) : undefined,
      experimentsRoute,
      ...detailRoutes,
      metricsRoute,
    ]);
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const snapshot: LiveSnapshot = await client.fetchSnapshot(ENV);
    expect(snapshot.warehouseEvents).toBeNull();
    expect(requests.some((url) => url.pathname.includes('/events/'))).toBe(false);
  });
});

describe('malformed successful responses', () => {
  const cases: { name: string; route: Router; path: string }[] = [
    {
      name: 'a null experiment detail',
      route: (url) => (endsWith(url, '/experiments/1/') ? jsonResponse(null) : undefined),
      path: '/experiments/1/',
    },
    {
      name: 'an experiment detail missing its feature',
      route: (url) =>
        endsWith(url, '/experiments/1/')
          ? jsonResponse({ id: 1, name: 'Pricing CTA test', status: 'running', metrics: [], experiment_rollout: null })
          : undefined,
      path: '/experiments/1/',
    },
    {
      name: 'an experiment detail missing multivariate options',
      route: (url) =>
        endsWith(url, '/experiments/1/')
          ? jsonResponse({
              id: 1,
              name: 'Pricing CTA test',
              status: 'running',
              feature: { name: 'pricing_cta' },
              metrics: [],
              experiment_rollout: null,
            })
          : undefined,
      path: '/experiments/1/',
    },
    {
      name: 'an experiment detail missing its rollout',
      route: (url) =>
        endsWith(url, '/experiments/1/')
          ? jsonResponse({
              id: 1,
              name: 'Pricing CTA test',
              status: 'running',
              feature: { name: 'pricing_cta', multivariate_options: [] },
              metrics: [],
            })
          : undefined,
      path: '/experiments/1/',
    },
    {
      name: 'an array results envelope',
      route: (url) =>
        endsWith(url, '/experiments/1/results/') ? jsonResponse({ results: [] }) : undefined,
      path: '/experiments/1/results/',
    },
    {
      name: 'a result record with a malformed nested inference',
      route: (url) =>
        endsWith(url, '/experiments/1/results/')
          ? jsonResponse({
              results: {
                as_of: null,
                payload: {
                  srm_p_value: null,
                  metrics: [
                    {
                      metric_id: 1,
                      variants: { control: { n: 100 } },
                      inference: { annual_first: { lift: 'not a number' } },
                    },
                  ],
                },
              },
            })
          : undefined,
      path: '/experiments/1/results/',
    },
    {
      name: 'a primitive list body',
      route: (url) =>
        endsWith(url, `/environments/${ENV}/experiments/`) ? jsonResponse('nope') : undefined,
      path: '/environments/ENVKEY_FIXTURE/experiments/',
    },
    {
      name: 'a list object without results',
      route: (url) =>
        endsWith(url, `/environments/${ENV}/experiments/`) ? jsonResponse({ count: 2 }) : undefined,
      path: '/environments/ENVKEY_FIXTURE/experiments/',
    },
    {
      name: 'null list results paired with a continuation',
      route: (url) =>
        endsWith(url, `/environments/${ENV}/experiments/`)
          ? jsonResponse({
              results: null,
              next: 'http://localhost:8000/api/v1/environments/ENVKEY_FIXTURE/experiments/?page=2',
            })
          : undefined,
      path: '/environments/ENVKEY_FIXTURE/experiments/',
    },
    {
      name: 'null list results paired with an empty continuation',
      route: (url) =>
        endsWith(url, `/environments/${ENV}/experiments/`)
          ? jsonResponse({ results: null, next: '' })
          : undefined,
      path: '/environments/ENVKEY_FIXTURE/experiments/',
    },
    {
      name: 'a null list row',
      route: (url) =>
        endsWith(url, `/environments/${ENV}/experiments/`) ? jsonResponse({ results: [null] }) : undefined,
      path: '/environments/ENVKEY_FIXTURE/experiments/',
    },
    {
      name: 'malformed warehouse events',
      route: (url) =>
        endsWith(url, '/warehouse-connections/1/events/')
          ? jsonResponse({ events: 'not-an-array', is_truncated: false })
          : undefined,
      path: '/warehouse-connections/1/events/',
    },
    {
      name: 'a metric row with a malformed definition',
      route: (url) =>
        endsWith(url, `/environments/${ENV}/experiment-metrics/`)
          ? jsonResponse({ results: [{ id: 1, name: 'Signup completed', definition: {} }] })
          : undefined,
      path: '/experiment-metrics/',
    },
  ];

  for (const { name, route, path } of cases) {
    it(`rejects ${name}`, async () => {
      const { fetch } = fetchMock([
        route,
        probeRoute,
        warehouseRoute,
        eventsRoute,
        experimentsRoute,
        ...detailRoutes,
        metricsRoute,
      ]);
      const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

      const err = await rejection(client.fetchSnapshot(ENV));
      expect(err).toBeInstanceOf(ApiError);
      expect(err.kind).toBe('http');
      expect(err.status).toBe(200);
      expect(err.path).toContain(path);
      expect(err.message).toContain(MALFORMED_REASON);
    });
  }

  it('rejects invalid JSON with a 200 status', async () => {
    const { fetch } = fetchMock([
      (url) =>
        endsWith(url, `/environments/${ENV}/experiments/`)
          ? new Response('{"results":', { status: 200, headers: { 'Content-Type': 'application/json' } })
          : undefined,
      probeRoute,
      warehouseRoute,
      eventsRoute,
      experimentsRoute,
      ...detailRoutes,
      metricsRoute,
    ]);
    const client = createClient({ apiUrl: 'http://localhost:8000', apiKey: KEY, fetch });

    const err = await rejection(client.fetchSnapshot(ENV));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe('http');
    expect(err.status).toBe(200);
    expect(err.path).toContain('/environments/ENVKEY_FIXTURE/experiments/');
    expect(err.message).toContain(MALFORMED_REASON);
  });
});
