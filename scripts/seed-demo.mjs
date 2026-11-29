#!/usr/bin/env node
/**
 * Seed a self-hosted Flagsmith instance with a complete demo experiment.
 *
 * Idempotent by name: re-running the script finds existing resources instead
 * of creating duplicates, so it is safe to run before every demo.
 *
 * Usage:
 *   FLAGSMITH_API_KEY=<org-api-key> npm run seed            # clean demo
 *   FLAGSMITH_API_KEY=<org-api-key> npm run seed -- --broken # keyless-variation demo
 *
 * Both modes share one project ("Experiment Doctor Demo"): a self-hosted
 * organisation on the free plan allows only one project. Clean mode repairs
 * every keyless variation on pricing_cta (the doctor's ED205 fix); broken mode
 * creates a keyless "monthly_first" variation so the doctor can flag ED205.
 *
 * Environment:
 *   FLAGSMITH_API_URL  base Flagsmith URL (default http://localhost:8000)
 *   FLAGSMITH_API_KEY  Organisation API key (required; never printed)
 */

const rawApiUrl = process.env.FLAGSMITH_API_URL ?? 'http://localhost:8000';
const apiKey = process.env.FLAGSMITH_API_KEY;

const broken = process.argv.includes('--broken');

if (!apiKey) {
  writeError(
    'FLAGSMITH_API_KEY is required.\n' +
      'Create one in the Flagsmith UI at http://localhost:8000:\n' +
      '  Organisation Settings -> API Keys -> Create API Key (admin).\n' +
      'Then re-run with:\n' +
      '  FLAGSMITH_API_KEY=<your-organisation-api-key> npm run seed' +
      (broken ? ' -- --broken' : ''),
  );
  process.exit(1);
}

/** Replace every literal occurrence of the Organisation API key in output. */
function redact(text) {
  return apiKey ? String(text).split(apiKey).join('***') : text;
}

/** Write one line to stderr with the Organisation API key redacted. */
function writeError(message) {
  process.stderr.write(redact(`${message}\n`));
}

/** Write one line to stdout with the Organisation API key redacted. */
function log(message) {
  process.stdout.write(redact(`${message}\n`));
}

/** Normalise the admin base URL to `<origin>/api/v1/`. */
function apiBase(raw) {
  let base = raw.trim().replace(/\/+$/, '');
  if (!base.endsWith('/api/v1')) {
    base += '/api/v1';
  }
  return `${base}/`;
}

/** Fixed placeholder used when a request URL cannot be parsed safely. */
const INVALID_URL_PLACEHOLDER = '<invalid URL>';

/** Parse and validate FLAGSMITH_API_URL once, before any request is sent. */
let base;
let allowedOrigin;
{
  const normalized = apiBase(rawApiUrl);
  try {
    const parsed = new URL(normalized);
    const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    if (!isHttp || parsed.username !== '' || parsed.password !== '') {
      throw new Error('FLAGSMITH_API_URL must be HTTP(S) and credential-free');
    }
    base = normalized;
    allowedOrigin = parsed.origin;
  } catch {
    writeError('FLAGSMITH_API_URL must be a valid HTTP(S) URL without embedded credentials.');
    process.exit(1);
  }
}

class SeedError extends Error {
  constructor(method, url, status, body) {
    super(`${method} ${url} -> ${status ?? 'network error'}`);
    this.name = 'SeedError';
    this.method = method;
    this.url = url;
    this.status = status;
    this.body = body;
  }
}

/** Build a diagnostic-only URL: origin + pathname (no credentials, query, fragment). */
function displayUrl(resolved) {
  return `${resolved.origin}${resolved.pathname}`;
}

/** Perform one Admin API request. Never returns or leaks the API key. */
async function api(method, path, body) {
  let resolved;
  try {
    resolved = new URL(path, base);
  } catch {
    throw new SeedError(method, INVALID_URL_PLACEHOLDER, null, 'invalid request URL');
  }

  const isHttp = resolved.protocol === 'http:' || resolved.protocol === 'https:';
  const hasCredentials = resolved.username !== '' || resolved.password !== '';
  if (!isHttp || hasCredentials || resolved.origin !== allowedOrigin) {
    throw new SeedError(
      method,
      displayUrl(resolved),
      null,
      'refusing to send the API key to a different origin than FLAGSMITH_API_URL',
    );
  }

  const headers = {
    Authorization: `Api-Key ${apiKey}`,
    Accept: 'application/json',
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response;
  try {
    response = await fetch(resolved.href, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });
  } catch {
    throw new SeedError(method, displayUrl(resolved), null, 'network error');
  }

  if (response.status >= 300 && response.status < 400) {
    throw new SeedError(method, displayUrl(resolved), response.status, 'the seed requires the direct API URL');
  }

  const text = await response.text();
  let json = null;
  try {
    json = text.length > 0 ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, ok: response.ok, json, displayUrl: displayUrl(resolved) };
}

/** A request that must succeed, or return one of the allowed statuses (e.g. 409). */
async function expectOk(method, path, body, allowedStatuses = []) {
  const { status, ok, json, displayUrl } = await api(method, path, body);
  if (ok || allowedStatuses.includes(status)) {
    return json;
  }
  throw new SeedError(method, displayUrl, status, 'unexpected HTTP status');
}

/** Fetch every page of a paginated endpoint (also accepts a plain JSON array). */
async function getAllPages(path) {
  const items = [];
  let url = path;
  for (let page = 0; url !== null && page < 50; page++) {
    const { ok, status, json, displayUrl } = await api('GET', url);
    if (!ok) {
      throw new SeedError('GET', displayUrl, status, 'unexpected HTTP status');
    }
    if (Array.isArray(json)) {
      items.push(...json);
      break;
    }
    if (json && Array.isArray(json.results)) {
      items.push(...json.results);
      url = json.next ?? null;
      continue;
    }
    throw new SeedError('GET', displayUrl, status, 'unexpected response shape');
  }
  return items;
}

/** Fetch a plain JSON array endpoint (projects and warehouse connections). */
async function getArray(path) {
  const { ok, status, json, displayUrl } = await api('GET', path);
  if (!ok) {
    throw new SeedError('GET', displayUrl, status, 'unexpected HTTP status');
  }
  if (!Array.isArray(json)) {
    throw new SeedError('GET', displayUrl, status, 'expected a JSON array');
  }
  return json;
}

async function main() {
  // 1. Organisation — the API key is organisation-scoped, so use the first one.
  const organisations = await getAllPages('organisations/');
  const organisation = organisations[0];
  if (!organisation) {
    writeError('No organisation found. Create one in the Flagsmith UI (http://localhost:8000), then re-run.');
    process.exit(1);
  }
  log(`— organisation "${organisation.name ?? organisation.id}" (id ${organisation.id})`);

  // 2. Project. Both modes share one project — a self-hosted organisation on the
  //    free plan allows only one.
  const projectName = 'Experiment Doctor Demo';
  const projects = await getArray('projects/');
  let project = projects.find((p) => p.organisation === organisation.id && p.name === projectName);
  if (project) {
    log(`— project "${projectName}" (id ${project.id}) exists`);
  } else {
    try {
      project = await expectOk('POST', 'projects/', { name: projectName, organisation: organisation.id });
    } catch (error) {
      if (error instanceof SeedError && error.status === 403) {
        throw new SeedError(
          error.method,
          error.url,
          error.status,
          'Flagsmith refused to create a project (HTTP 403). ' +
            'A self-hosted organisation on the free plan allows one project; reuse or delete the existing project, or use an organisation that has none.',
        );
      }
      throw error;
    }
    log(`✓ project "${projectName}" (id ${project.id}) — created`);
  }
  const projectId = project.id;

  // 3. Environment. Environments are not auto-created by the API.
  const environments = await getAllPages(`environments/?project=${projectId}`);
  let environment = environments.find((env) => env.name === 'Development');
  if (environment) {
    log('— environment "Development" exists');
  } else {
    environment = await expectOk('POST', 'environments/', { name: 'Development', project: projectId });
    log('✓ environment "Development" — created');
  }
  const environmentKey = environment.api_key;

  // 4. Feature — MULTIVARIATE with an implicit control value.
  const features = await getAllPages(`projects/${projectId}/features/`);
  let feature = features.find((f) => f.name === 'pricing_cta');
  if (feature) {
    log('— feature "pricing_cta" exists');
  } else {
    feature = await expectOk('POST', `projects/${projectId}/features/`, {
      name: 'pricing_cta',
      type: 'MULTIVARIATE',
      initial_value: 'control',
      default_enabled: true,
    });
    log('✓ feature "pricing_cta" — created');
  }
  const featureId = feature.id;

  // 5. Multivariate variations. In broken mode the keyless variation is created
  //    BEFORE the experiment, because an experiment must list every option. In
  //    clean mode every keyless variation is repaired (the doctor's ED205 fix).
  async function getCurrentFeature() {
    const currentFeatures = await getAllPages(`projects/${projectId}/features/`);
    return currentFeatures.find((f) => f.id === featureId);
  }

  async function ensureMvOption(payload, findBy) {
    const currentFeature = await getCurrentFeature();
    const existing = currentFeature?.multivariate_options?.find(findBy);
    if (existing) {
      return { option: existing, created: false };
    }
    const created = await expectOk(
      'POST',
      `projects/${projectId}/features/${featureId}/mv-options/`,
      payload,
    );
    return { option: created, created: true };
  }

  const annual = await ensureMvOption(
    { type: 'unicode', string_value: 'annual_first', key: 'annual_first', default_percentage_allocation: 0, feature: featureId },
    (option) => option.key === 'annual_first',
  );
  log(
    annual.created
      ? '✓ variation "annual_first" (key "annual_first") — created'
      : '— variation "annual_first" (key "annual_first") exists',
  );

  // Re-read so every option (including any keyless one) is considered below.
  const featureBeforeRepairs = await getCurrentFeature();

  if (broken) {
    const monthly = await ensureMvOption(
      // `key` is deliberately omitted: the API stores it as null, which the doctor flags as ED205.
      { type: 'unicode', string_value: 'monthly_first', default_percentage_allocation: 0, feature: featureId },
      (option) => option.string_value === 'monthly_first',
    );
    if (monthly.created) {
      log('✓ variation "monthly_first" (no key) — created');
    } else if (monthly.option.key) {
      log(`— variation "monthly_first" exists (key "${monthly.option.key}")`);
      log('  note: the keyless defect is already repaired — ED205 will not appear until the key is cleared in the UI');
    } else {
      log('— variation "monthly_first" (no key) exists');
    }
  } else {
    for (const option of featureBeforeRepairs?.multivariate_options ?? []) {
      if (option.key === null || option.key === '') {
        const repairedKey =
          typeof option.string_value === 'string' && option.string_value.length > 0
            ? option.string_value
            : `variant_${option.id}`;
        await expectOk(
          'PUT',
          `projects/${projectId}/features/${featureId}/mv-options/${option.id}/`,
          {
            type: option.type,
            string_value: option.string_value,
            key: repairedKey,
            default_percentage_allocation: option.default_percentage_allocation,
            feature: featureId,
          },
        );
        log(`✓ variation "${option.string_value}" — repaired: key set to "${repairedKey}" (fixes ED205)`);
      }
    }
  }

  // 6. Warehouse — the self-hosted "Flagsmith database" ingestion target.
  const warehouses = await getArray(`environments/${environmentKey}/warehouse-connections/`);
  if (warehouses.length > 0) {
    log('— warehouse connection ("Flagsmith database") exists');
  } else {
    const createdWarehouse = await expectOk(
      'POST',
      `environments/${environmentKey}/warehouse-connections/`,
      { warehouse_type: 'postgres', config: { source: 'flagsmith_database' } },
      [409], // 409 = a connection already exists (race between re-runs)
    );
    log(
      createdWarehouse && createdWarehouse.detail
        ? '— warehouse connection ("Flagsmith database") already exists'
        : '✓ warehouse connection ("Flagsmith database") — created',
    );
  }

  // 7. Metric — the primary metric, driven by the signup_completed event.
  const metrics = await getAllPages(`environments/${environmentKey}/experiment-metrics/`);
  let metric = metrics.find((m) => m.name === 'Signup completed');
  if (metric) {
    log('— metric "Signup completed" exists');
  } else {
    metric = await expectOk('POST', `environments/${environmentKey}/experiment-metrics/`, {
      name: 'Signup completed',
      aggregation: 'occurrence',
      direction: 'up',
      definition: { version: 1, event: 'signup_completed' },
    });
    log('✓ metric "Signup completed" — created');
  }
  const metricId = metric.id;

  // 8. Experiment — every multivariate option must be allocated explicitly;
  //    control receives the remainder. Re-read after step 5 so every current
  //    option is listed (2 arms → 50; 3 arms → 33/33).
  const experimentName = 'Pricing CTA test';
  const allocationOptions = (await getCurrentFeature())?.multivariate_options ?? [];
  const allocationPercentage = Math.floor(100 / (allocationOptions.length + 1));
  const allocations = allocationOptions.map((option) => ({
    multivariate_feature_option: option.id,
    percentage_allocation: allocationPercentage,
  }));

  let experiment = (await getAllPages(`environments/${environmentKey}/experiments/`)).find(
    (e) => e.name === experimentName,
  );
  if (experiment) {
    log(`— experiment "${experimentName}" exists`);
  } else {
    const createdExperiment = await expectOk(
      'POST',
      `environments/${environmentKey}/experiments/`,
      {
        feature: featureId,
        name: experimentName,
        hypothesis: 'Showing the annual plan first increases signups',
        metrics: [{ metric: metricId, expected_direction: 'increase' }],
        experiment_rollout: {
          enabled: true,
          rollout_percentage: 100,
          feature_state_value: { type: 'string', value: 'control' },
          multivariate_feature_state_values: allocations,
        },
      },
      [409], // 409 = an active experiment already exists for this feature
    );
    if (createdExperiment && typeof createdExperiment.id === 'number') {
      experiment = createdExperiment;
      log(`✓ experiment "${experimentName}" — created`);
    } else {
      experiment = (await getAllPages(`environments/${environmentKey}/experiments/`)).find(
        (e) => e.name === experimentName,
      );
      if (experiment) {
        log(`— experiment "${experimentName}" already exists`);
      } else {
        throw new SeedError(
          'POST',
          `${base}environments/${environmentKey}/experiments/`,
          409,
          'experiment creation conflicted but the experiment could not be found afterwards',
        );
      }
    }
  }

  // 9. Start the experiment (only when it is still in the created state).
  if (experiment.status === 'created') {
    await expectOk('POST', `environments/${environmentKey}/experiments/${experiment.id}/start/`);
    log('✓ experiment started');
  } else if (experiment.status === 'running') {
    log('— experiment already running');
  } else {
    log(`— experiment status: ${experiment.status}`);
  }

  // 10. Print everything the demo needs (the API key is never printed).
  const origin = new URL(rawApiUrl).origin;
  const dashboardUrl = `${origin}/project/${projectId}/environment/${environmentKey}/features`;
  const shop = broken ? 'examples/broken-shop' : 'examples/demo-shop';

  log('');
  log(`Environment key: ${environmentKey}`);
  log(`export FLAGSMITH_ENVIRONMENT_KEY=${environmentKey}`);
  log(`Dashboard: ${dashboardUrl}`);
  log('');
  const hasMonthlyFirst = allocationOptions.some((option) => option.string_value === 'monthly_first');
  const rates = hasMonthlyFirst
    ? 'control=0.08,annual_first=0.20,monthly_first=0.10'
    : 'control=0.08,annual_first=0.20';

  log('Next steps:');
  log(`  1. Run the demo shop:  FLAGSMITH_ENVIRONMENT_KEY=${environmentKey} node ${shop}/server.js`);
  log('  2. Send synthetic traffic:');
  log(`     node dist/cli.js simulate --flag pricing_cta --event signup_completed --users 600 --rates ${rates} --yes`);
  log(`  3. Check the experiment:  FLAGSMITH_API_URL=${rawApiUrl} FLAGSMITH_API_KEY=<your-organisation-api-key> FLAGSMITH_ENVIRONMENT_KEY=${environmentKey} node dist/cli.js check ${shop}`);
  if (broken) {
    log('  4. Fix it: npm run seed   (sets the missing variation key — the ED205 fix), then check examples/demo-shop');
  }
}

main().catch((error) => {
  if (error instanceof SeedError) {
    writeError(`✗ ${error.method} ${error.url} -> ${error.status ?? 'network error'}`);
    if (typeof error.body === 'string' && error.body.length > 0) {
      writeError(error.body);
    }
  } else {
    writeError('unexpected error');
  }
  process.exit(1);
});
