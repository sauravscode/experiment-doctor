// Flagsmith Admin API response types. Field names are exactly as observed live
// in M0 (image 2.295.2); see docs/specs/experiment-doctor.md §Flagsmith API facts
// and tests/fixtures/live/*.json.

export type WarehouseType = 'flagsmith' | 'snowflake' | 'clickhouse' | 'databricks' | 'postgres';
export type WarehouseStatus = 'created' | 'pending_connection' | 'connected' | 'errored';

export interface WarehouseConnection {
  id: number;
  warehouse_type: WarehouseType | string;
  status: WarehouseStatus | string;
  status_detail: string | null;
  name: string;
  config: Record<string, unknown>;
  created_at: string;
  total_events_received: number | null;
  unique_events_count: number | null;
  last_event_received_at: string | null;
}

export interface WarehouseEvents {
  events: string[];
  is_truncated: boolean;
}

export type ExperimentStatus = 'created' | 'running' | 'paused' | 'completed';

export interface MultivariateOption {
  id: number;
  uuid: string;
  type: string;
  integer_value: number | null;
  string_value: string | null;
  boolean_value: boolean | null;
  default_percentage_allocation: number;
  /** null/"" when the variation was created through the API without a key */
  key: string | null;
}

export interface ExperimentFeature {
  id: number;
  name: string;
  type: string;
  initial_value: string | null;
  /** does not include control (control is implicit) */
  multivariate_options: MultivariateOption[];
}

export interface ExperimentMetricLink {
  id: number;
  /** id of the Metric */
  metric: number;
  metric_name: string;
  aggregation: string;
  direction: string;
  expected_direction: string;
  created_at: string;
}

export interface ExperimentRollout {
  enabled: boolean;
  rollout_percentage: number;
  feature_state_value: { type: string; value: unknown };
  multivariate_feature_state_values: { multivariate_feature_option: number; percentage_allocation: number }[];
  audience: { match: string; segments: unknown[] } | null;
}

/** List items have this shape (no experiment_rollout). */
export interface ExperimentSummary {
  id: number;
  name: string;
  hypothesis: string;
  status: ExperimentStatus | string;
  feature: ExperimentFeature;
  metrics: ExperimentMetricLink[];
  created_at: string;
  updated_at: string;
  started_at: string | null;
  ended_at: string | null;
}

/** GET environments/{envKey}/experiments/{id}/ */
export interface ExperimentDetail extends ExperimentSummary {
  experiment_rollout: ExperimentRollout | null;
}

export interface Metric {
  id: number;
  name: string;
  description: string;
  aggregation: 'count' | 'sum' | 'mean' | 'occurrence' | string;
  direction: 'up' | 'down' | 'informational' | string;
  definition: { version: number; event: string };
  experiments: { id: number; name: string; status: string }[];
  created_at: string;
  updated_at: string;
}

export interface VariantStats {
  n: number;
  sum: number;
  sum_squares: number;
}

export interface VariantInference {
  /** relative fraction: 0.25 = +25% */
  lift: number;
  ci_low: number;
  ci_high: number;
  /** 0..1 */
  chance_to_win: number;
}

export interface MetricResult {
  metric_id: number;
  /** keyed by variant key, includes "control" */
  variants: Record<string, VariantStats>;
  /** keyed by non-control variant key */
  inference: Record<string, VariantInference | null>;
  conversions_timeseries?: unknown;
}

export interface ResultsPayload {
  srm_p_value: number | null;
  metrics: MetricResult[];
  exposures_timeseries?: unknown;
}

export interface ResultsRecord {
  as_of: string | null;
  last_error_at: string | null;
  refresh_requested_at: string | null;
  is_final: boolean;
  payload: ResultsPayload | null;
}

export interface LiveSnapshot {
  apiUrl: string;
  environmentKey: string;
  warehouses: WarehouseConnection[];
  /** list, 'unsupported' (HTTP 400/503 from the events endpoint), or null (no connection, not fetched) */
  warehouseEvents: WarehouseEvents | 'unsupported' | null;
  /** non-completed experiments, each fetched via the detail endpoint */
  experiments: ExperimentDetail[];
  /** all environment metrics (for definition.event) */
  metrics: Metric[];
  /** by experiment id; null = results not computed yet */
  results: Record<number, ResultsRecord | null>;
}
