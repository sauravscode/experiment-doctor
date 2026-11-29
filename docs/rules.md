# Rule reference

Every rule the doctor can report, with its exact trigger, why the failure is silent, an example finding, and the fix. Static rules (ED101–ED110) run in both `scan` and `check`; live rules (ED111, ED201–ED216) run only in `check` against a Flagsmith instance.

<a id="ed101"></a>
## ED101 — Events are not enabled

**Severity:** error

**Fires when:** experiment API calls (`getExperimentFlag`, `useExperiment`, `trackExposureEvent` or `trackEvent`) exist and a client initialisation has `enableEvents: false` or no `enableEvents` at all. A dynamic value (`enableEvents: someVariable`) is not reported.

**Why it matters:** this is the quietest way to lose a whole experiment. The Node SDK *throws* when events are disabled, but the JS SDK silently no-ops — your code still runs, your flag still varies, and no exposure or conversion is ever recorded.

**Example:**

```text
ED101  server.js:12:5  Events are not enabled
    Events are not configured for the Flagsmith client in server.js.
    fix: Add `enableEvents: true` to the client options. The Node SDK throws when events are disabled; the JS SDK silently no-ops.
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment
```

**Fix:** add `enableEvents: true` to the client options.

**Docs:** https://docs.flagsmith.com/experimentation/run-an-experiment

<a id="ed102"></a>
## ED102 — Events will be sent to Flagsmith Cloud

**Severity:** error

**Fires when:** a client init has a literal `apiUrl` whose hostname is not `edge.api.flagsmith.com` or `api.flagsmith.com`, `enableEvents` is not `false`, and no `eventsApiUrl` is configured.

**Why it matters:** both SDKs default the events URL to `https://events.api.flagsmith.com/`. Point your API URL at `http://localhost:8000/api/v1/` and leave `eventProcessorConfig` unset, and every event goes to Flagsmith Cloud — not your self-hosted warehouse. There is no error; your dashboard simply stays empty.

**Example:**

```text
ED102  server.js:23:19  Events will be sent to Flagsmith Cloud
    Client in server.js points at http://localhost:8000/api/v1/; with no events URL configured, events are sent to the default https://events.api.flagsmith.com/.
    fix: Set `eventProcessorConfig: { eventsApiUrl: 'http://localhost:8000/api/' }` for the Flagsmith-database warehouse (or your ingestion service URL). The SDK default is https://events.api.flagsmith.com/.
    docs: https://docs.flagsmith.com/experimentation/self-hosting
```

**Fix:** set `eventProcessorConfig: { eventsApiUrl: '<origin>/api/' }` (for the self-hosted "Flagsmith database" warehouse) or your ingestion service URL.

**Docs:** https://docs.flagsmith.com/experimentation/self-hosting

<a id="ed103"></a>
## ED103 — Events URL has an extra path

**Severity:** warning

**Fires when:** a literal `eventsApiUrl` has a path (trailing slash removed) that ends with `/v1/events` or `/api/v1`.

**Why it matters:** the SDK appends `v1/events` itself, so `http://localhost:8000/api/v1/` becomes `http://localhost:8000/api/v1/v1/events` — a URL that 404s, and events are dropped without a warning.

**Example:**

```text
ED103  server.js:23:19  Events URL has an extra path
    Events URL http://localhost:8000/api/v1/ in server.js includes a path the SDK appends itself.
    fix: The SDK appends `v1/events`; use `http://localhost:8000/api/`.
    docs: https://docs.flagsmith.com/experimentation/self-hosting
```

**Fix:** use `<origin>/api/` for the Flagsmith-database warehouse.

**Docs:** https://docs.flagsmith.com/experimentation/self-hosting

<a id="ed104"></a>
## ED104 — Reserved event name

**Severity:** error

**Fires when:** a `trackEvent` call has a literal name starting with `$`.

**Why it matters:** `$` is reserved for Flagsmith's own events (the exposure event is `$flag_exposure`). The Node SDK throws and the server rejects the event, so your conversion metric never receives it.

**Example:**

```text
ED104  server.js:181:13  Reserved event name
    Event name `$signup` in server.js uses the reserved `$` prefix.
    fix: Rename the event; `$` is reserved (`$flag_exposure`). The Node SDK throws and the server rejects it.
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment
```

**Fix:** rename the event without the `$` prefix.

**Docs:** https://docs.flagsmith.com/experimentation/run-an-experiment

<a id="ed105"></a>
## ED105 — No Flagsmith client initialisation found

**Severity:** info

**Fires when:** experiment API calls exist but no client init is found; or there is no Flagsmith usage at all (then the message is "No Flagsmith SDK usage found").

**Why it matters:** without an explicit init the doctor cannot verify `enableEvents`, `apiUrl` or `eventsApiUrl`, so the event-related rules cannot protect you. The no-usage variant is how the doctor reports an empty project.

**Example:**

```text
ED105  -  No Flagsmith client initialisation found
    Experiment API calls were found, but no Flagsmith client initialisation was found, so client options (enableEvents, apiUrl, eventsApiUrl) could not be verified.
    fix: Add an explicit client initialisation (`new Flagsmith({...})` or `flagsmith.init({...})`); the client options (enableEvents, apiUrl, eventsApiUrl) could not be verified otherwise.
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment
```

**Fix:** add an explicit `new Flagsmith({...})` (Node) or `flagsmith.init({...})` (JS/React) initialisation.

**Docs:** https://docs.flagsmith.com/experimentation/run-an-experiment

<a id="ed106"></a>
## ED106 — Dynamic name cannot be verified

**Severity:** info

**Fires when:** any experiment flag call or `trackEvent` call has a name the scanner cannot resolve to a literal — a variable, a template literal with substitutions, or an imported constant.

**Why it matters:** the doctor refuses to guess. A dynamic name is never claimed to match (or mismatch) a metric, so ED206 downgrades and ED208/ED111 skip that name rather than false-positive.

**Example:**

```text
ED106  server.js:198:9  Dynamic name cannot be verified
    The name at server.js:198:9 is dynamic and cannot be verified.
    fix: Use a string literal or a same-file top-level `const` so the name can be checked.
```

**Fix:** use a string literal or a same-file top-level `const` for flag and event names.

<a id="ed107"></a>
## ED107 — Experiment flags read without identify()

**Severity:** warning

**Fires when:** the scan finds a JS/React experiment call and no identification evidence anywhere in the scan. An explicit `identify()` call recognised by the scanner counts. An `identity` option written directly in a recognised `flagsmith.init({...})` or `FlagsmithProvider` options object in a JS/React-classified file also counts. The scanner checks for the option’s presence and cannot verify its runtime value.

**Why it matters:** in the JS/React SDKs, exposures are skipped for anonymous users unless an identity has been set. You get varied UI but no recorded exposure data.

**Example:**

```text
ED107  App.tsx:5:12  Experiment flags read without identify()
    Experiment flags are read in App.tsx but identify() is never called.
    fix: Call `flagsmith.identify(userId)` before reading experiment flags; exposures are skipped for anonymous users.
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment
```

**Fix:** call `flagsmith.identify(userId)` before reading experiment flags.

**Docs:** https://docs.flagsmith.com/experimentation/run-an-experiment

<a id="ed108"></a>
## ED108 — getExperimentFlag missing identifier (Node)

**Severity:** error

**Fires when:** a `getExperimentFlag` call is in a `node`-classified file and has fewer than two arguments.

**Why it matters:** the Node SDK needs the user identifier to enrol an identity and record the exposure. With one argument the call cannot do its job, and the experiment silently enrols nobody.

**Example:**

```text
ED108  server.js:168:20  getExperimentFlag missing identifier (Node)
    `getExperimentFlag('pricing_cta')` in server.js is missing the user identifier.
    fix: Pass the user identifier: `getExperimentFlag('pricing_cta', userId)`.
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment
```

**Fix:** pass the identifier — `getExperimentFlag('<flag>', userId)`.

**Docs:** https://docs.flagsmith.com/experimentation/run-an-experiment

<a id="ed109"></a>
## ED109 — Events may be lost on exit (Node)

**Severity:** warning

**Fires when:** a Node-classified client init has `enableEvents: true` and no `close()` or `flushEvents()` call exists in any Node-classified file.

**Why it matters:** the Node SDK buffers events. If the process exits without flushing, those buffered events are dropped — the classic "the signups happened but the metric never moved" bug.

**Example:**

```text
ED109  server.js:23:19  Events may be lost on exit (Node)
    Events are enabled in server.js but no `close()` or `flushEvents()` call was found before exit.
    fix: Call `await flagsmith.close()` (or `flushEvents()`) before the process exits; buffered events are dropped.
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment
```

**Fix:** call `await flagsmith.close()` (or `flushEvents()`) before the process exits.

**Docs:** https://docs.flagsmith.com/experimentation/run-an-experiment

<a id="ed110"></a>
## ED110 — Flagsmith SDK too old for Experimentation

**Severity:** error

**Fires when:** a dependency is `@flagsmith/flagsmith`/`flagsmith` with `semver.minVersion(range) < 12.4.0`, `@flagsmith/nodejs` with min version `< 9.1.0`, or any `flagsmith-nodejs` (the pre-rename name). Unparseable ranges are skipped.

**Why it matters:** Experimentation is only available from those minimum versions. Older SDKs compile and run but return no experiment data, which looks exactly like "the experiment has no traffic".

**Example:**

```text
ED110  package.json:9:1  Flagsmith SDK too old for Experimentation
    Dependency @flagsmith/nodejs@^9.0.0 in package.json allows versions below 9.1.0, the minimum for Experimentation.
    fix: npm install @flagsmith/nodejs@^9.1.0.
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment
```

**Fix:** `npm install @flagsmith/flagsmith@^12.4.0` or `npm install @flagsmith/nodejs@^9.1.0`.

**Docs:** https://docs.flagsmith.com/experimentation/run-an-experiment

<a id="ed111"></a>
## ED111 — Experiment flag read without recording exposure

**Severity:** warning

**Fires when:** the scan is enabled, a non-completed experiment's `feature.name` appears in normal flag reads (`getValue`, `hasFeature`, `getFlag`, `getFeatureValue`, `isFeatureEnabled`), and it appears in no experiment flag call.

**Why it matters:** a normal flag read varies the experience but records no exposure, so the experiment collects conversions without the enrolment data it needs to attribute them.

**Example:**

```text
ED111  App.tsx:40:5  Experiment flag read without recording exposure
    Flag `pricing_cta` is read with a normal flag read in App.tsx:40 but never through an experiment call, so no exposure is recorded.
    fix: Use `getExperimentFlag()` / `useExperiment()` or call `trackExposureEvent()`.
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment
```

**Fix:** read the flag through `getExperimentFlag()` / `useExperiment()`, or call `trackExposureEvent()`.

**Docs:** https://docs.flagsmith.com/experimentation/run-an-experiment

<a id="ed201"></a>
## ED201 — Cannot reach Flagsmith

**Severity:** error

**Fires when:** a live Admin API request fails with a network error or timeout (15 s), returns HTTP 401, returns a malformed successful response (the constant reason `unexpected response shape from Flagsmith`), or a non-empty `next` continuation cannot be followed — an unparseable link, a cross-origin link, or a further string continuation on the 50th fetched page (the constant reason `incomplete paginated response from Flagsmith`). The message includes the supplying host, path, and status when the status is available, never the API key. Distinct 403/404 cases are ED202.

**Why it matters:** without a reachable, authenticated API the live checks cannot run. The doctor still prints any static findings and exits with code 2.

**Example:**

```text
ED201  -  Cannot reach Flagsmith
    Cannot reach Flagsmith at http://localhost:8000/api/v1/: fetch failed
    fix: Check FLAGSMITH_API_URL and the Organisation API key.
```

**Fix:** check `FLAGSMITH_API_URL` and that the API key is an Organisation API key.

<a id="ed202"></a>
## ED202 — Experimentation API unavailable

**Severity:** error

**Fires when:** the `GET environments/{envKey}/` probe returns 404 (unknown environment key), or `GET .../warehouse-connections/` returns 403 (Experimentation disabled, a non-admin key, or an environment key from another organisation).

**Why it matters:** the live checks need both an existing environment and Experimentation enabled on the API container. A 403 here is indistinguishable from an unknown key on the experimentation paths, which is why the doctor probes `GET environments/{envKey}/` first.

**Example:**

```text
ED202  -  Experimentation API unavailable
    Experimentation API unavailable: HTTP 403 on environments/<env-key>/warehouse-connections/
    fix: Set EXPERIMENTATION_ENABLED=true on the API container and ensure the key is an admin Organisation API key. The environment key may not belong to this organisation.
    docs: https://docs.flagsmith.com/experimentation/self-hosting
```

**Fix:** for 403, set `EXPERIMENTATION_ENABLED=true` on the API container and use an admin Organisation API key; for 404, check `FLAGSMITH_ENVIRONMENT_KEY`.

**Docs:** https://docs.flagsmith.com/experimentation/self-hosting

<a id="ed203"></a>
## ED203 — No warehouse connected

**Severity:** error

**Fires when:** the environment's warehouse connection list is empty.

**Why it matters:** the ingestion service rejects events when no warehouse is connected, so the experiment cannot collect data at all.

**Example:**

```text
ED203  -  No warehouse connected
    No warehouse is connected to this environment.
    fix: Environment Settings > Warehouse > enable (self-hosted: "Flagsmith database"). The ingestion service rejects events otherwise.
    docs: https://docs.flagsmith.com/experimentation/connect-a-warehouse
```

**Fix:** Environment Settings → Warehouse → enable (self-hosted: "Flagsmith database").

**Docs:** https://docs.flagsmith.com/experimentation/connect-a-warehouse

<a id="ed204"></a>
## ED204 — Warehouse not connected

**Severity:** error (`errored`) / warning (`created`, `pending_connection`)

**Fires when:** a warehouse connection has status `errored`, `created` or `pending_connection`. The message includes the `status_detail` when present.

**Why it matters:** a warehouse that is not `connected` cannot receive events; the experiment looks healthy while data silently accumulates nowhere.

**Example:**

```text
ED204  -  Warehouse not connected
    Warehouse "Flagsmith database" is not connected (status: errored — connection refused).
    fix: Fix the credentials, or wait (the first event can take hours on external warehouses).
    docs: https://docs.flagsmith.com/experimentation/connect-a-warehouse
```

**Fix:** fix the credentials, or wait — the first event can take hours on external warehouses.

**Docs:** https://docs.flagsmith.com/experimentation/connect-a-warehouse

<a id="ed205"></a>
## ED205 — Variation has no key

**Severity:** error

**Fires when:** a non-completed experiment has a multivariate option whose `key` is `null` or `""`. One finding per option; the message names the option's value.

**Why it matters:** Flagsmith counts results per variation *key*. A variation created through the API without a key exists in the UI but is never counted, so its traffic vanishes from the results.

**Example:**

```text
ED205  -  Variation has no key
    Variation "monthly_first" on experiment "Pricing CTA test" has no key.
    fix: Set a key on the variation (variations created through the API without a key are not counted).
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment
```

**Fix:** set a key on the variation (the seed script's clean mode does exactly this).

**Docs:** https://docs.flagsmith.com/experimentation/run-an-experiment

<a id="ed206"></a>
## ED206 — Metric event never tracked in code

**Severity:** error, or warning when any dynamic `trackEvent` exists

**Fires when:** the scan is enabled and, for each metric attached to a non-completed experiment, no `trackEvent` name equals the metric's `definition.event` (case-sensitive). If a code event is a near match (case-insensitive equal or Levenshtein distance ≤ 2), the finding says `Did you mean "<code event>" at file:line?` and points at that call.

**Why it matters:** unmatched events are silently ignored by the warehouse. Your code can track `signupCompleted` forever while the metric listens for `signup_completed`, and the dashboard never shows a conversion.

**Example:**

```text
ED206  server.js:184:13  Metric event never tracked in code
    Metric event `signup_completed` (metric "Signup completed", experiment "Pricing CTA test") is never tracked in code; unmatched events are silently ignored. Did you mean "signupCompleted" at server.js:184?
    fix: Rename the code event or metric event so they match exactly; unmatched events are silently ignored.
    docs: https://docs.flagsmith.com/experimentation/create-metrics
```

**Fix:** rename the code event or the metric event so they match exactly.

**Docs:** https://docs.flagsmith.com/experimentation/create-metrics

<a id="ed207"></a>
## ED207 — Metric event never received

**Severity:** warning, or info when the warehouse event listing is unsupported

**Fires when:** an experiment is `running`, the warehouse event list is available and not truncated, and the metric's event is not in the list. When the warehouse returns an unsupported/listing error, the doctor emits one info finding: "event listing not supported for this warehouse; skipped".

**Why it matters:** this is the end-to-end signal — the code tracks the right event name, but the warehouse still never saw it. The gap is usually in the runtime path: the code path never runs, events are not flushed, or the events URL points at the wrong instance.

**Example:**

```text
ED207  -  Metric event never received
    Metric event `signup_completed` for experiment "Pricing CTA test" has not been received by the warehouse.
    fix: Check that the app runs the code path, events are flushed, and the events URL points at this instance.
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment
```

**Fix:** check that the app runs the code path, events are flushed, and the events URL points at this instance.

**Docs:** https://docs.flagsmith.com/experimentation/run-an-experiment

<a id="ed208"></a>
## ED208 — Code reads an experiment flag that has no active experiment

**Severity:** warning

**Fires when:** the scan is enabled and an experiment flag call has a literal name that equals no non-completed experiment's `feature.name`.

**Why it matters:** the code is written for an experiment that does not exist (or is completed). The call degrades to a normal flag read, so the UI varies but no experiment data is recorded.

**Example:**

```text
ED208  server.js:168:20  Code reads an experiment flag that has no active experiment
    `pricing_cta` is read as an experiment flag in server.js:168 but no non-completed experiment exists for it.
    fix: Create/start the experiment, or use a normal flag read.
    docs: https://docs.flagsmith.com/experimentation/create-an-experiment
```

**Fix:** create/start the experiment, or use a normal flag read.

**Docs:** https://docs.flagsmith.com/experimentation/create-an-experiment

<a id="ed209"></a>
## ED209 — Experiment not running

**Severity:** info (`created`) / warning (`paused`)

**Fires when:** a non-completed experiment has status `created` or `paused`.

**Why it matters:** a created experiment is not enrolling anyone yet, and a paused one has stopped enrolling — either way, the code is ready but the data is not flowing.

**Example:**

```text
ED209  -  Experiment not running
    Experiment "Pricing CTA test" is paused.
    fix: POST http://localhost:8000/api/v1/environments/<env-key>/experiments/<id>/start/ (or the Start button in the dashboard).
    docs: https://docs.flagsmith.com/experimentation/create-an-experiment
```

**Fix:** start it — `POST .../experiments/<id>/start/` or the Start button.

**Docs:** https://docs.flagsmith.com/experimentation/create-an-experiment

<a id="ed210"></a>
## ED210 — Experiment enrols nobody

**Severity:** error

**Fires when:** an experiment is `running` and its rollout is `null`, disabled, or set to 0%.

**Why it matters:** a running experiment with a 0% (or disabled) rollout is the cruelest silent failure — everything is configured, nothing is enrolled, and the dashboard stays empty.

**Example:**

```text
ED210  -  Experiment enrols nobody
    Experiment "Pricing CTA test" is running but has a 0% rollout.
    fix: Edit the rollout percentage (allowed while running).
    docs: https://docs.flagsmith.com/experimentation/create-an-experiment
```

**Fix:** edit the rollout percentage (this is allowed while the experiment is running).

**Docs:** https://docs.flagsmith.com/experimentation/create-an-experiment

<a id="ed211"></a>
## ED211 — Experiment has no metric

**Severity:** error

**Fires when:** a non-completed experiment has `metrics.length === 0`.

**Why it matters:** an experiment without a primary metric has nothing to analyse. Metrics cannot be changed after creation, so the fix is a new experiment.

**Example:**

```text
ED211  -  Experiment has no metric
    Experiment "Pricing CTA test" has no primary metric.
    fix: Experiments need a primary metric; create a new experiment with one (metrics cannot be changed after creation).
    docs: https://docs.flagsmith.com/experimentation/create-an-experiment
```

**Fix:** create a new experiment with a primary metric (metrics cannot be changed after creation).

**Docs:** https://docs.flagsmith.com/experimentation/create-an-experiment

<a id="ed212"></a>
## ED212 — Results not computed yet

**Severity:** info

**Fires when:** an experiment is `running` and its results record is `null` or has no payload.

**Why it matters:** results are computed by background tasks on refresh. This is not a defect, just a reminder to refresh and wait.

**Example:**

```text
ED212  -  Results not computed yet
    Results for experiment "Pricing CTA test" have not been computed yet.
    fix: Click "Refresh results" in the dashboard or POST .../experiments/<id>/results/refresh/ (max once per 5 min).
    docs: https://docs.flagsmith.com/experimentation/analyse-an-experiment
```

**Fix:** click "Refresh results" in the dashboard, or `POST .../experiments/<id>/results/refresh/` (at most once per 5 minutes).

**Docs:** https://docs.flagsmith.com/experimentation/analyse-an-experiment

<a id="ed213"></a>
## ED213 — Collecting data

**Severity:** info

**Fires when:** any variant in any metric result has `n < 50`. The message lists the per-variant `n`.

**Why it matters:** Flagsmith only shows results from 50 identities per variant. Below that the data is simply not ready yet.

**Example:**

```text
ED213  -  Collecting data
    Experiment "Pricing CTA test" is still collecting data (control n=30, annual_first n=29).
    fix: Keep the experiment running; results show from 50 identities per variant.
    docs: https://docs.flagsmith.com/experimentation/analyse-an-experiment
```

**Fix:** keep the experiment running; results appear from 50 identities per variant.

**Docs:** https://docs.flagsmith.com/experimentation/analyse-an-experiment

<a id="ed214"></a>
## ED214 — Sample ratio mismatch

**Severity:** error

**Fires when:** `payload.srm_p_value` is not null and `< 0.001`.

**Why it matters:** a sample ratio mismatch means traffic did not split as configured — the results are not trustworthy. Acting on them would be worse than waiting.

**Example:**

```text
ED214  -  Sample ratio mismatch
    Experiment "Pricing CTA test" has a sample ratio mismatch (SRM p-value 0.0004).
    fix: Traffic did not split as configured; do not act on results. Check that the same identifier is used everywhere and for bots/caching.
    docs: https://docs.flagsmith.com/experimentation/analyse-an-experiment
```

**Fix:** do not act on the results; check that the same identifier is used everywhere and look for bots/caching.

**Docs:** https://docs.flagsmith.com/experimentation/analyse-an-experiment

<a id="ed215"></a>
## ED215 — Winner ready to ship

**Severity:** info

**Fires when:** a variant's `chance_to_win >= 0.95` for the experiment's first metric. The message includes the variant key, the lift as a percentage, and the confidence interval. Not reported when the same results show a sample ratio mismatch (ED214), and a running experiment's winner is suppressed when its parseable `as_of` is more than 24 hours old (even if ED216 is configured off).

**Why it matters:** this is the happy finding — the experiment has a clear winner and you can ship it.

**Example:**

```text
ED215  -  Winner ready to ship
    Variant "annual_first" in experiment "Pricing CTA test" has a 99.0% chance to beat control (lift +347.8%, CI [+200.0%, +500.0%]).
    fix: End the experiment, set the flag so everyone gets the winner, then remove the losing variations.
    docs: https://docs.flagsmith.com/experimentation/analyse-an-experiment
```

**Fix:** end the experiment, set the flag so everyone gets the winner, then remove the losing variations.

**Docs:** https://docs.flagsmith.com/experimentation/analyse-an-experiment

<a id="ed216"></a>
## ED216 — Results are stale

**Severity:** info

**Fires when:** an experiment is `running` and its results `as_of` is more than 24 hours old.

**Why it matters:** a week-old results page can mislead a decision. A quick refresh shows the current state.

**Example:**

```text
ED216  -  Results are stale
    Results for experiment "Pricing CTA test" are stale (as of 2026-11-25T10:00:00Z).
    fix: Refresh results.
    docs: https://docs.flagsmith.com/experimentation/analyse-an-experiment
```

**Fix:** refresh the results.

**Docs:** https://docs.flagsmith.com/experimentation/analyse-an-experiment
