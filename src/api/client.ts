import type {
  ExperimentDetail,
  ExperimentSummary,
  LiveSnapshot,
  Metric,
  ResultsPayload,
  ResultsRecord,
  WarehouseConnection,
  WarehouseEvents,
} from './types.js';

/** Injectable fetch so tests can run without a network. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Normalises a user-supplied Flagsmith API URL:
 * strip trailing slashes, append `/api/v1` when missing, then ensure one
 * trailing slash (the client concatenates relative paths directly onto it).
 */
export function normalizeApiUrl(raw: string): string {
  const trimmed = raw.replace(/\/+$/, '');
  const base = trimmed.endsWith('/api/v1') ? trimmed : `${trimmed}/api/v1`;
  return `${base}/`;
}

export type ApiErrorKind =
  | 'unreachable'
  | 'unauthorized'
  | 'forbidden'
  | 'environment-not-found'
  | 'http';

export interface ApiErrorInit {
  kind: ApiErrorKind;
  method: string;
  host: string;
  path: string;
  status?: number;
  reason?: string;
}

/** An API failure. The message never contains the API key or any header. */
export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  readonly host: string;
  readonly path: string;
  readonly method: string;

  constructor(init: ApiErrorInit) {
    const detail =
      init.status !== undefined
        ? init.reason !== undefined
          ? `${init.status} (${init.reason})`
          : String(init.status)
        : (init.reason ?? 'network error');
    super(`${init.method} ${init.host}${init.path} failed: ${detail}`);
    this.name = 'ApiError';
    this.kind = init.kind;
    this.status = init.status;
    this.host = init.host;
    this.path = init.path;
    this.method = init.method;
  }
}

export interface AdminClient {
  readonly baseUrl: string;
  fetchSnapshot(environmentKey: string): Promise<LiveSnapshot>;
}

interface GetResult {
  status: number;
  body: unknown;
}

/** Safety cap for paginated list endpoints. */
const MAX_PAGES = 50;

/** Fixed diagnostic for a 2xx response whose body is not usable. */
const MALFORMED_REASON = 'unexpected response shape from Flagsmith';

/** Fixed diagnostic for a string continuation that cannot be followed. */
const INCOMPLETE_REASON = 'incomplete paginated response from Flagsmith';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isProbability(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

// --- Successful-body validators (see docs/specs/experiment-doctor.md). ---
// They only check the fields consumed by the rules; extra fields are kept.

function validWarehouseRow(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isFiniteNumber(value.id) &&
    typeof value.name === 'string' &&
    typeof value.status === 'string' &&
    isStringOrNull(value.status_detail)
  );
}

function validExperimentSummaryRow(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return isFiniteNumber(value.id) && typeof value.status === 'string';
}

function validWarehouseEvents(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (!Array.isArray(value.events)) return false;
  if (!value.events.every((event) => typeof event === 'string')) return false;
  return typeof value.is_truncated === 'boolean';
}

function validMetricRow(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (!isFiniteNumber(value.id)) return false;
  if (typeof value.name !== 'string') return false;
  if (!isRecord(value.definition)) return false;
  return typeof value.definition.event === 'string';
}

function validMultivariateOption(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (!isStringOrNull(value.key)) return false;
  if (value.string_value !== undefined && value.string_value !== null && typeof value.string_value !== 'string') {
    return false;
  }
  if (value.integer_value !== undefined && value.integer_value !== null && typeof value.integer_value !== 'number') {
    return false;
  }
  if (
    value.boolean_value !== undefined &&
    value.boolean_value !== null &&
    typeof value.boolean_value !== 'boolean'
  ) {
    return false;
  }
  return true;
}

function validFeature(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (typeof value.name !== 'string') return false;
  if (!Array.isArray(value.multivariate_options)) return false;
  return value.multivariate_options.every(validMultivariateOption);
}

function validMetricLink(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return isFiniteNumber(value.metric);
}

function validRollout(value: unknown): boolean {
  if (value === null) return true;
  if (!isRecord(value)) return false;
  return typeof value.enabled === 'boolean' && isFiniteNumber(value.rollout_percentage);
}

function validExperimentDetail(value: unknown, requestedId: number): boolean {
  if (!isRecord(value)) return false;
  if (value.id !== requestedId) return false;
  if (typeof value.name !== 'string') return false;
  if (typeof value.status !== 'string') return false;
  if (!validFeature(value.feature)) return false;
  if (!Array.isArray(value.metrics) || !value.metrics.every(validMetricLink)) return false;
  if (value.experiment_rollout === undefined) return false;
  return validRollout(value.experiment_rollout);
}

function validVariantStats(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return isFiniteNumber(value.n);
}

function validInference(value: unknown): boolean {
  if (value === null) return true;
  if (!isRecord(value)) return false;
  return (
    isFiniteNumber(value.lift) &&
    isFiniteNumber(value.ci_low) &&
    isFiniteNumber(value.ci_high) &&
    isProbability(value.chance_to_win)
  );
}

function validResultsPayload(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (!(value.srm_p_value === null || isProbability(value.srm_p_value))) return false;
  if (!Array.isArray(value.metrics)) return false;

  for (const metric of value.metrics) {
    if (!isRecord(metric)) return false;
    if (!isFiniteNumber(metric.metric_id)) return false;
    if (!isRecord(metric.variants)) return false;
    for (const variant of Object.values(metric.variants)) {
      if (!validVariantStats(variant)) return false;
    }
    if (!isRecord(metric.inference)) return false;
    for (const inference of Object.values(metric.inference)) {
      if (!validInference(inference)) return false;
    }
  }

  return true;
}

/**
 * Parses a results envelope. Returns `{ record: null }` when results are not
 * computed yet, or `null` when the body is malformed (the caller throws).
 */
function parseResultsEnvelope(value: unknown): { record: ResultsRecord | null } | null {
  if (!isRecord(value)) return null;

  const results = value.results;
  if (results === null) {
    return { record: null };
  }
  if (results === undefined) {
    // `{}` is the only permitted envelope without a results key.
    return Object.keys(value).length === 0 ? { record: null } : null;
  }

  if (!isRecord(results)) return null;
  if (!('payload' in results)) return null;

  const payload = results.payload;
  if (payload !== null && !validResultsPayload(payload)) return null;

  const asOf = results.as_of;
  if (asOf !== undefined && asOf !== null && typeof asOf !== 'string') return null;

  const record = {
    ...results,
    as_of: asOf === undefined || asOf === null ? null : asOf,
    payload: payload as ResultsPayload | null,
  } as unknown as ResultsRecord;

  return { record };
}

function parseBody(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

export function createClient(opts: {
  apiUrl: string;
  apiKey: string;
  fetch?: FetchLike;
  /** default 15000 */
  timeoutMs?: number;
}): AdminClient {
  const fetchImpl: FetchLike = opts.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = opts.timeoutMs ?? 15000;
  const baseUrl = normalizeApiUrl(opts.apiUrl);
  const baseOrigin = new URL(baseUrl).origin;
  const apiKey = opts.apiKey;

  function errorFor(
    kind: ApiErrorKind,
    method: string,
    url: URL,
    status?: number,
    reason?: string,
  ): ApiError {
    return new ApiError({
      kind,
      method,
      host: url.host,
      path: `${url.pathname}${url.search}`,
      status,
      reason,
    });
  }

  async function get(url: URL): Promise<GetResult> {
    let response: Response;
    try {
      response = await fetchImpl(url.toString(), {
        method: 'GET',
        headers: { Authorization: `Api-Key ${apiKey}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw errorFor('unreachable', 'GET', url, undefined, reason);
    }

    return { status: response.status, body: await parseBody(response) };
  }

  /**
   * Fetches a paginated (or plain-array) list endpoint. A non-empty `next`
   * string is followed only while it parses as an absolute URL on the same
   * origin as the configured API URL, so the API key is never sent to another
   * host. Follows at most MAX_PAGES pages per list.
   */
  async function getAll<T>(
    path: string,
    validate: (value: unknown) => boolean,
    mapStatus: (status: number) => ApiErrorKind = () => 'http',
  ): Promise<T[]> {
    const out: T[] = [];
    let url: URL | null = new URL(path, baseUrl);

    for (let page = 0; page < MAX_PAGES && url !== null; page += 1) {
      if (url.origin !== baseOrigin) break;

      const { status, body } = await get(url);
      if (status < 200 || status >= 300) {
        throw errorFor(mapStatus(status), 'GET', url, status);
      }

      if (Array.isArray(body)) {
        for (const item of body as unknown[]) {
          if (!validate(item)) throw malformed(url, status);
          out.push(item as T);
        }
        break;
      }

      if (!isRecord(body)) throw malformed(url, status);

      const results = body.results;
      if (Array.isArray(results)) {
        for (const item of results as unknown[]) {
          if (!validate(item)) throw malformed(url, status);
          out.push(item as T);
        }

        const next = body.next;
        if (typeof next !== 'string' || next.length === 0) break;
        if (page === MAX_PAGES - 1) {
          throw errorFor('http', 'GET', url, status, INCOMPLETE_REASON);
        }

        let candidate: URL;
        try {
          candidate = new URL(next);
        } catch {
          throw errorFor('http', 'GET', url, status, INCOMPLETE_REASON);
        }
        if (candidate.origin !== baseOrigin) {
          throw errorFor('http', 'GET', url, status, INCOMPLETE_REASON);
        }

        url = candidate;
        continue;
      } else if (results === null) {
        // An explicit `results: null` is only a valid empty terminal page
        // when there is no continuation to follow.
        if (body.next !== null && body.next !== undefined) throw malformed(url, status);
      } else if (results === undefined) {
        // `{}` is the only permitted missing-results object (used by the
        // header-test mock); anything else with no results array is rejected.
        if (Object.keys(body).length !== 0) throw malformed(url, status);
      } else {
        throw malformed(url, status);
      }

      break;
    }

    return out;
  }

  function malformed(url: URL, status: number): ApiError {
    return errorFor('http', 'GET', url, status, MALFORMED_REASON);
  }

  async function fetchSnapshot(environmentKey: string): Promise<LiveSnapshot> {
    const env = encodeURIComponent(environmentKey);

    // 1. Probe: only this endpoint distinguishes an unknown environment key (404)
    //    from experimentation-disabled / non-admin (403).
    const probeUrl = new URL(`environments/${env}/`, baseUrl);
    const probe = await get(probeUrl);
    if (probe.status === 404) throw errorFor('environment-not-found', 'GET', probeUrl, probe.status);
    if (probe.status === 403) throw errorFor('forbidden', 'GET', probeUrl, probe.status);
    if (probe.status === 401) throw errorFor('unauthorized', 'GET', probeUrl, probe.status);
    if (probe.status < 200 || probe.status >= 300) throw errorFor('http', 'GET', probeUrl, probe.status);

    // 2. Warehouse connections (a plain JSON array on 2.295.2).
    const warehouses = await getAll<WarehouseConnection>(
      `environments/${env}/warehouse-connections/`,
      validWarehouseRow,
      (status) => (status === 403 ? 'forbidden' : 'http'),
    );

    // 3. Events for the first warehouse, only when one exists.
    let warehouseEvents: LiveSnapshot['warehouseEvents'] = null;
    if (warehouses.length > 0) {
      const firstId = warehouses[0]!.id;
      const eventsUrl = new URL(
        `environments/${env}/warehouse-connections/${firstId}/events/`,
        baseUrl,
      );
      const eventsRes = await get(eventsUrl);
      if (eventsRes.status >= 200 && eventsRes.status < 300) {
        if (!validWarehouseEvents(eventsRes.body)) throw malformed(eventsUrl, eventsRes.status);
        warehouseEvents = eventsRes.body as WarehouseEvents;
      } else if (eventsRes.status === 400 || eventsRes.status === 429 || eventsRes.status === 503) {
        warehouseEvents = 'unsupported';
      } else {
        throw errorFor('http', 'GET', eventsUrl, eventsRes.status);
      }
    }

    // 4. Experiments list (all pages); completed experiments are dropped here.
    const summaries = await getAll<ExperimentSummary>(
      `environments/${env}/experiments/`,
      validExperimentSummaryRow,
    );
    const kept = summaries.filter((summary) => summary.status !== 'completed');

    // 5. Detail + results for each kept experiment, in list order.
    const experiments: ExperimentDetail[] = [];
    const results: Record<number, ResultsRecord | null> = {};
    for (const summary of kept) {
      const detailUrl = new URL(`environments/${env}/experiments/${summary.id}/`, baseUrl);
      const detailRes = await get(detailUrl);
      if (detailRes.status < 200 || detailRes.status >= 300) {
        throw errorFor('http', 'GET', detailUrl, detailRes.status);
      }
      if (!validExperimentDetail(detailRes.body, summary.id)) {
        throw malformed(detailUrl, detailRes.status);
      }
      experiments.push(detailRes.body as ExperimentDetail);

      const resultsUrl = new URL(
        `environments/${env}/experiments/${summary.id}/results/`,
        baseUrl,
      );
      const resultsRes = await get(resultsUrl);
      if (resultsRes.status < 200 || resultsRes.status >= 300) {
        throw errorFor('http', 'GET', resultsUrl, resultsRes.status);
      }
      const parsed = parseResultsEnvelope(resultsRes.body);
      if (parsed === null) throw malformed(resultsUrl, resultsRes.status);
      results[summary.id] = parsed.record;
    }

    // 6. All environment metrics (for definition.event resolution).
    const metrics = await getAll<Metric>(`environments/${env}/experiment-metrics/`, validMetricRow);

    return {
      apiUrl: baseUrl,
      environmentKey,
      warehouses,
      warehouseEvents,
      experiments,
      metrics,
      results,
    };
  }

  return { baseUrl, fetchSnapshot };
}
