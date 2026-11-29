# Experiment Doctor

Catch the silent mistakes that make Flagsmith A/B tests collect no data — before you lose a week of traffic.

## The problem

Your signup page works. Your experiment records nothing.

Flagsmith Experimentation fails silently, and Flagsmith's docs say so:

> "Unmatched events are silently ignored." — https://docs.flagsmith.com/experimentation/run-an-experiment

> "The SDKs skip events silently rather than throw." — https://docs.flagsmith.com/experimentation/run-an-experiment

> "By default, the SDKs send events to Flagsmith Cloud." — https://docs.flagsmith.com/experimentation/self-hosting

Per the run-an-experiment docs, a variation created through the API without a `key` is not counted. A team can run an experiment for a week, wait for significance, and find no usable data.

## Who it's for

JS/TS developers and teams running Flagsmith Experimentation, especially on self-hosted Flagsmith, and CI owners who want a gate.

## How it works

1. **Scan** — `expdoctor scan` reads your JS/TS and package.json offline (ED101–ED110).
2. **Check live** — `expdoctor check` reads your experiments, metrics, variations, warehouse and results through read-only Admin API GETs (ED111, ED201–ED216).
3. **Fix** — each finding explains the problem and gives a fix. The text report includes a Flagsmith docs link and a `file:line:col` location when each is available.
4. **Gate** — the GitHub Action annotates pull requests and fails the job on errors.

Plus a one-command self-hosted starter (Docker Compose, idempotent seed, traffic simulator, a broken and a fixed example shop).

## Proof: before and after

```text
ED206  server.js:184:13  Metric event never tracked in code
    Metric event `signup_completed` (metric "Signup completed", experiment "Pricing CTA test") is never tracked in code; unmatched events are silently ignored. A dynamic event name may match. Did you mean "signupCompleted" at server.js:184?
    fix: Rename the code event or metric event so they match exactly; unmatched events are silently ignored.
    docs: https://docs.flagsmith.com/experimentation/create-metrics
```

| | Before: `examples/broken-shop` | After: `examples/demo-shop` |
| --- | --- | --- |
| `expdoctor scan` (offline) | 6 findings: ED102, ED104, ED106, ED108, ED109, ED110 — exit 1 | No problems found — exit 0 |
| `expdoctor check` (live) | 8 problems (the 6 above + ED205 keyless variation + ED206 "Did you mean") and 2 no-data-yet notes — exit 1 | Passes the gate (exit 0); after traffic: ED215 "Winner ready to ship" |
| Flagsmith results (600 synthetic users) | — | `annual_first` +155.4% lift, 99.7% chance to beat control |

See the results page in [`docs/screenshots/01-experiment-results.png`](docs/screenshots/01-experiment-results.png) and the full run in [Track 01](#track-01-the-demo-experiment).

**What you get**

- `expdoctor scan` (offline static analysis) and `expdoctor check` (adds live Flagsmith Admin API checks) — 27 checks; each finding includes an explanation and fix, with `file:line:col` when a source location is available. ED101–ED110 run offline; ED111 and ED201–ED216 need a live Flagsmith instance.
- `expdoctor simulate` — deterministic synthetic traffic through the official `@flagsmith/nodejs` SDK (requires `--yes`).
- A one-command **self-hosted starter stack**, an idempotent **seed script**, a clean and a broken **example shop**, and a composite **GitHub Action** for CI annotations.

## Quickstart

Prerequisites: Node.js ≥ 22.12 (for the CLI) and Docker (for the self-hosted steps).

### 1. Try it offline (no Docker, no account)

```sh
git clone https://github.com/sauravscode/experiment-doctor.git
cd experiment-doctor
npm ci            # also builds the CLI
node dist/cli.js scan examples/broken-shop   # 6 findings, exit 1
node dist/cli.js scan examples/demo-shop     # No problems found, exit 0
```

Cloning and a first install normally need network access. Once `npm ci` has built the CLI, both example scans run offline. The broken-shop scan took under a second in our measured run.

### 2. Run the full self-hosted experiment

Start self-hosted Flagsmith with Experimentation enabled:

```sh
docker compose -f starter/docker-compose.yml up -d
```

Open http://localhost:8000, create an account, create an organisation, then create an admin API key at **Organisation Settings → API Keys**. Replace `paste-your-organisation-api-key` with your key, then seed the demo experiment:

```sh
export FLAGSMITH_API_URL=http://localhost:8000
export FLAGSMITH_API_KEY=paste-your-organisation-api-key
npm run seed
```

The seed prints your environment key. Replace `paste-your-environment-key` with it, then send synthetic traffic:

```sh
export FLAGSMITH_ENVIRONMENT_KEY=paste-your-environment-key
node dist/cli.js simulate --flag pricing_cta --event signup_completed --users 600 --rates control=0.08,annual_first=0.20 --yes
```

In the Flagsmith dashboard, click **Refresh** in the **Results** section on the experiment, then check everything:

```sh
node dist/cli.js check examples/demo-shop
```

### 3. See it catch live bugs

The fresh broken report below uses a separate, freshly seeded stack before simulation or results refresh; see [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) for the disposable-stack procedure.

`examples/broken-shop` is the demo shop with six silent failure modes injected. Seed the broken variation and scan it — the scan is entirely offline:

```sh
npm run seed -- --broken
node dist/cli.js scan examples/broken-shop
```

This reports exactly `ED102, ED104, ED106, ED108, ED109, ED110`. The live check adds two more findings from real Flagsmith state:

```sh
node dist/cli.js check examples/broken-shop
```

`check` additionally reports **ED205** (the `monthly_first` variation has no key) and **ED206** with a "Did you mean `signupCompleted`?" suggestion, because the broken shop tracks `signupCompleted` while the seeded metric listens for `signup_completed`.

To fix: run `npm run seed` again (it repairs the keyless variation — the ED205 fix) and see the six defects and their fixes in [examples/broken-shop/README.md](examples/broken-shop/README.md) (five are in `server.js`; the SDK version is in `package.json`).

### Scan your own app

```sh
node dist/cli.js scan ./my-app
```

Run it straight from GitHub without cloning (the `prepare` script builds it on install):

```sh
npx github:sauravscode/experiment-doctor scan ./my-app
```

Or, from a clone, link it for a global `expdoctor` command (the package is not published to npm):

```sh
npm link
expdoctor scan .
```

## Sample output

Real output of `node dist/cli.js check examples/broken-shop` against a freshly started starter stack seeded with `npm run seed -- --broken`, before any traffic (exit code 1). The six static bugs, the two live ones (ED205, ED206 with "Did you mean"), and two state notes (ED207, ED212) that clear once traffic arrives:

```text
Experiment Doctor — examples/broken-shop

Errors (5)
ED102  server.js:23:19  Events will be sent to Flagsmith Cloud
    Client in server.js points at http://localhost:8000/api/v1/; with no events URL configured, events are sent to the default https://events.api.flagsmith.com/.
    fix: Set `eventProcessorConfig: { eventsApiUrl: 'http://localhost:8000/api/' }` for the Flagsmith-database warehouse (or your ingestion service URL). The SDK default is https://events.api.flagsmith.com/.
    docs: https://docs.flagsmith.com/experimentation/self-hosting

ED104  server.js:181:13  Reserved event name
    Event name `$signup` in server.js uses the reserved `$` prefix.
    fix: Rename the event; `$` is reserved (`$flag_exposure`). The Node SDK throws and the server rejects it.
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment

ED108  server.js:168:20  getExperimentFlag missing identifier (Node)
    `getExperimentFlag('pricing_cta')` in server.js is missing the user identifier.
    fix: Pass the user identifier: `getExperimentFlag('pricing_cta', userId)`.
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment

ED110  package.json:9:1  Flagsmith SDK too old for Experimentation
    Dependency @flagsmith/nodejs@^9.0.0 in package.json allows versions below 9.1.0, the minimum for Experimentation.
    fix: npm install @flagsmith/nodejs@^9.1.0.
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment

ED205  -  Variation has no key
    Variation "monthly_first" on experiment "Pricing CTA test" has no key.
    fix: Set a key on the variation (variations created through the API without a key are not counted).
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment


Warnings (3)
ED109  server.js:23:19  Events may be lost on exit (Node)
    Events are enabled in server.js but no `close()` or `flushEvents()` call was found before exit.
    fix: Call `await flagsmith.close()` (or `flushEvents()`) before the process exits; buffered events are dropped.
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment

ED206  server.js:184:13  Metric event never tracked in code
    Metric event `signup_completed` (metric "Signup completed", experiment "Pricing CTA test") is never tracked in code; unmatched events are silently ignored. A dynamic event name may match. Did you mean "signupCompleted" at server.js:184?
    fix: Rename the code event or metric event so they match exactly; unmatched events are silently ignored.
    docs: https://docs.flagsmith.com/experimentation/create-metrics

ED207  -  Metric event never received
    Metric event `signup_completed` for experiment "Pricing CTA test" has not been received by the warehouse.
    fix: Check that the app runs the code path, events are flushed, and the events URL points at this instance.
    docs: https://docs.flagsmith.com/experimentation/run-an-experiment


Info (2)
ED106  server.js:198:9  Dynamic name cannot be verified
    The name at server.js:198:9 is dynamic and cannot be verified.
    fix: Use a string literal or a same-file top-level `const` so the name can be checked.

ED212  -  Results not computed yet
    Results for experiment "Pricing CTA test" have not been computed yet.
    fix: Click "Refresh results" in the dashboard or POST http://localhost:8000/api/v1/environments/<environment-key>/experiments/1/results/refresh/ (max once per 5 min).
    docs: https://docs.flagsmith.com/experimentation/analyse-an-experiment

5 error(s), 3 warning(s), 2 info
```

After the fixes (`npm run seed` repairs the key; `examples/demo-shop` fixes the code), synthetic traffic and a results refresh, `node dist/cli.js check examples/demo-shop` prints `No problems found.` (exit 0), or `ED215 Winner ready to ship` once a variant reaches a 95% chance to beat control on the primary metric — unless a sample-ratio mismatch or results older than 24 hours on a running experiment suppress it.

## Rules

Every rule has a full page in [`docs/rules.md`](docs/rules.md) with its trigger, an example finding and the fix.

| ID | Severity | Title | Catches |
| --- | --- | --- | --- |
| [ED101](docs/rules.md#ed101) | error | Events are not enabled | A client init has `enableEvents: false` (or missing) while experiment API calls exist. |
| [ED102](docs/rules.md#ed102) | error | Events will be sent to Flagsmith Cloud | A literal self-hosted API URL with no `eventsApiUrl`, so events go to `https://events.api.flagsmith.com/`. |
| [ED103](docs/rules.md#ed103) | warning | Events URL has an extra path | The configured events URL's path ends in `/v1/events` or `/api/v1`, ignoring trailing slashes. The SDK appends `v1/events`, giving the request an extra path segment. |
| [ED104](docs/rules.md#ed104) | error | Reserved event name | A `trackEvent` name starts with `$`. |
| [ED105](docs/rules.md#ed105) | info | No Flagsmith client initialisation found | Experiment API calls (or no SDK usage at all) with no verifiable client options. |
| [ED106](docs/rules.md#ed106) | info | Dynamic name cannot be verified | A flag/event name is not a string literal or same-file top-level `const`. |
| [ED107](docs/rules.md#ed107) | warning | Experiment flags read without identify() | JS/React experiment flag reads with no `identify()` call and no `identity` option. |
| [ED108](docs/rules.md#ed108) | error | getExperimentFlag missing identifier (Node) | Node `getExperimentFlag` has fewer than two arguments. |
| [ED109](docs/rules.md#ed109) | warning | Events may be lost on exit (Node) | A Node client has events enabled but no `close()` / `flushEvents()`. |
| [ED110](docs/rules.md#ed110) | error | Flagsmith SDK too old for Experimentation | A Flagsmith dependency is below the Experimentation minimum. |
| [ED111](docs/rules.md#ed111) | warning | Experiment flag read without recording exposure | A flag that belongs to a live experiment is read via a normal flag read, so no exposure is recorded. |
| [ED201](docs/rules.md#ed201) | error | Cannot reach Flagsmith | Network error/timeout or HTTP 401 on the first request. |
| [ED202](docs/rules.md#ed202) | error | Experimentation API unavailable | HTTP 404 on the environment probe, or HTTP 403 on the warehouse endpoint. |
| [ED203](docs/rules.md#ed203) | error | No warehouse connected | The environment has no warehouse connection. |
| [ED204](docs/rules.md#ed204) | error / warning | Warehouse not connected | A connection is `errored` (error) or `created` / `pending_connection` (warning). |
| [ED205](docs/rules.md#ed205) | error | Variation has no key | A variation on a non-completed experiment has a null/empty key. |
| [ED206](docs/rules.md#ed206) | error / warning | Metric event never tracked in code | No code `trackEvent` matches the metric's event (warning when a dynamic event name exists; adds "Did you mean" for near matches). |
| [ED207](docs/rules.md#ed207) | warning / info | Metric event never received | The warehouse has never received the running experiment's metric event (info when event listing is unsupported). |
| [ED208](docs/rules.md#ed208) | warning | Code reads an experiment flag that has no active experiment | An experiment flag read has no non-completed experiment. |
| [ED209](docs/rules.md#ed209) | info / warning | Experiment not running | Experiment is `created` (info) or `paused` (warning). |
| [ED210](docs/rules.md#ed210) | error | Experiment enrols nobody | A running experiment has a null, disabled or 0% rollout. |
| [ED211](docs/rules.md#ed211) | error | Experiment has no metric | A non-completed experiment has no metrics. |
| [ED212](docs/rules.md#ed212) | info | Results not computed yet | A running experiment has no computed results. |
| [ED213](docs/rules.md#ed213) | info | Collecting data | A variant has fewer than 50 identities. |
| [ED214](docs/rules.md#ed214) | error | Sample ratio mismatch | `srm_p_value < 0.001`. |
| [ED215](docs/rules.md#ed215) | info | Winner ready to ship | A variant has ≥ 95% chance to beat control on the primary metric. A sample-ratio mismatch suppresses the finding for that experiment. Results older than 24 hours on a running experiment also suppress it. |
| [ED216](docs/rules.md#ed216) | info | Results are stale | Running-experiment results are older than 24 hours. |

## How we use Flagsmith

Flagsmith is not a peripheral dependency here — it is the system under test, and every live rule reads real Flagsmith state.

- **Self-hosted Docker stack** — `starter/docker-compose.yml` runs the Flagsmith API + UI on http://localhost:8000, Postgres, and the task processor that computes experiment results, with `EXPERIMENTATION_ENABLED: 'true'`.
- **Experimentation (beta)** — enabled via `EXPERIMENTATION_ENABLED: 'true'`; live rules read experiments, rollouts, variations and results through the beta API.
- **Multivariate flags and variation keys** — the demo flag `pricing_cta` is a real multivariate flag; ED205 flags keyless variations and the seed script repairs them.
- **The "Flagsmith database" warehouse** — the self-hosted ingestion target that makes experiments work with zero external infrastructure; `check` reads its connection status and event listing.
- **Experiment metrics** — the seed creates the "Signup completed" metric (`occurrence`, direction `up`) on the `signup_completed` event; ED206/ED207 reconcile code events against it.
- **The Admin API** — `check` issues read-only `GET` requests against `environments/{envKey}/`, `warehouse-connections/`, warehouse `events/`, `experiments/` (list, detail and results) and `experiment-metrics/`, authenticated with an **Organisation API key** sent as `Authorization: Api-Key <key>`. The seed script makes the project's Admin API writes (`POST`/`PUT`). The example shops and `simulate --yes` use the SDK event API.
- **The official `@flagsmith/nodejs` SDK** — the demo shop uses `getExperimentFlag()` for exposures, `trackEvent()` for conversions and `close()` to flush buffered events; `simulate` drives the same SDK to generate synthetic traffic.
- **The results dashboard** — after you click **Refresh** in the **Results** section, Flagsmith computes the per-variant `n`, conversion rate, lift, credible interval and chance to win that ED213–ED216 read back and report.

## GitHub Action

Run it in CI to get inline annotations and a job summary on every PR:

```yaml
- uses: sauravscode/experiment-doctor@v1
  with:
    path: .
    fail-on: error   # error | warning | never
```

The default mode is `scan` (no network). For live checks add `mode: check` plus `api-url`, `api-key` and `environment-key` (passed as secrets, never on the command line). Full usage, pinning advice and a self-hosted example: [`docs/github-action.md`](docs/github-action.md).

## Configuration

A `.expdoctor.json` at the scan root (or passed with `--config <file>`) can ignore globs and override rule severities:

```json
{
  "ignore": ["**/*.test.ts", "**/vendor/**"],
  "rules": { "ED107": "off" }
}
```

Unknown keys or unknown rule IDs exit with code 2. Flags override env vars, which override defaults.

| Option | Env var | Default | Notes |
| --- | --- | --- | --- |
| `--format <f>` | — | `text` | `text`, `json`, `markdown` or `github` |
| `--fail-on <level>` | — | `error` | `error`, `warning` or `never` |
| `--ignore <glob>` | — | — | repeatable; merges with config-file `ignore` |
| `--config <file>` | — | `.expdoctor.json` at scan root | config-file path |
| `--api-url <url>` | `FLAGSMITH_API_URL` | — | required for `check` |
| `--api-key <key>` | `FLAGSMITH_API_KEY` | — | Organisation API key; required for `check`; literal occurrences of the supplied key are masked as `***` in check reports and CLI-generated check diagnostics when the key is at least four characters long |
| `--environment-key <key>` | `FLAGSMITH_ENVIRONMENT_KEY` | — | client-side environment key; required for `check` |
| `--no-scan` | — | — | `check` only: skip the static scan |

Exit codes: `0` = no finding at or above `--fail-on`; `1` = such findings exist; `2` = usage, config or connection failure.

## Architecture

```mermaid
flowchart LR
  CLI["expdoctor CLI"] --> CFG[".expdoctor.json + flags/env"]
  CLI --> SCAN["scanner: files → TypeScript parser → CodeFacts"]
  CLI --> API["Admin API client → LiveSnapshot"]
  SCAN --> RULES["rule engine (static ED1xx + live ED2xx)"]
  API --> RULES
  RULES --> REP["reporters: text / json / markdown / github"]
  REP --> EXIT["exit code 0 / 1 / 2"]
```

```mermaid
flowchart LR
  subgraph STACK["starter stack (Docker Compose)"]
    PG[(Postgres)]
    FS["flagsmith (API + UI) :8000"]
    TP["task processor"]
  end
  SHOP["demo-shop / simulate (SDK events)"] -->|"getExperimentFlag / trackEvent"| FS
  CHECK["expdoctor check (GET only)"] --> FS
  FS --> PG
  TP --> PG
```

## Limitations

Be honest about what this is and is not:

- **JS/TS only** — Node, browser JS and React SDKs. Python, Java, Go and Flutter SDKs are not analysed.
- **Experimentation is a beta Flagsmith feature** and its API may change.
- **Verified with remote evaluation** — the example shops and traffic simulator use remote evaluation. The Flagsmith Node SDK added exposure recording under local evaluation in 9.3.0. This demo exercised remote evaluation.
- **Static analysis is heuristic** — a recognised Flagsmith dependency or SDK import anywhere under the scan root enables experiment-call detection across that root. Another library's `trackEvent('name')` can then count as a Flagsmith event, including in a sibling workspace. With neither form of evidence, a default static scan reports only "No Flagsmith SDK usage found". This can miss SDKs supplied as browser globals.
- **Names must be statically resolvable** — a flag/event name is only verified when it is a string literal or a same-file top-level `const`. Imported constants count as dynamic and emit ED106.
- **ED102 needs a statically resolvable API URL** — the scanner checks `api` for JS/React and `apiUrl` for Node. If the URL comes from an environment variable, the scanner cannot determine the host and skips ED102. For the Flagsmith-database warehouse, check that `eventProcessorConfig.eventsApiUrl` points to `<your-flagsmith-origin>/api/`.
- **`.close()` is ambiguous** — in a file that imports the Node SDK, any `.close()` call (such as `server.close()`) counts as flushing the client, which can hide ED109.
- **ED207 depends on the warehouse event listing** and is skipped when the warehouse does not support it.
- **Tested against self-hosted Flagsmith `2.295.2`** only.

## How this maps to Track 03

Track 03 ("Build on Open Source Flagsmith") judges self-hosted Flagsmith, integrations and plugins, developer tools, and reuse.

- **Self-hosted Flagsmith** — the starter stack is a one-command, pinned, Experimentation-enabled instance; every live check was built and verified against a real self-hosted deployment.
- **Integrations/plugins** — the GitHub Action turns the CLI into a CI gate with inline annotations and a job summary.
- **Developer tools** — a CLI that explains each finding, gives a fix, and includes `file:line:col` when a source location is available.
- **Easy to reuse** — one-command stack, idempotent seed script, two example apps, MIT license, CI-ready, and a zero-config `scan` that needs no Flagsmith credentials.

Against the scorecard: **Flagsmith is core** (it is the system under test and every live rule reads real Flagsmith state); **it solves a real problem** (silent experiment failures are documented by Flagsmith itself); **the creative angle** is treating experiment setup like lint — finding the misconfiguration the dashboard cannot show you; and the **demo video** walks the problem → findings → fix → clean report → winner story end to end.

## Track 01: the demo experiment

The starter kit also runs a complete Flagsmith experiment, which is what Track 01 asks for: hypothesis, variants, split, metric, events and results.

- **Flag:** `pricing_cta` (multivariate)
- **Hypothesis:** "Showing the annual plan first increases signups"
- **Variants:** `control` (monthly plan shown first) and `annual_first` (annual plan shown first)
- **Split:** 50/50, rollout 100%
- **Metric:** "Signup completed" (aggregation `occurrence`, direction `up`) on the `signup_completed` event (sent by the demo shop's `POST /signup`; in this run, sent by `simulate`)
- **Exposures:** recorded automatically by `getExperimentFlag` as `$flag_exposure`

The conversions were generated by `expdoctor simulate`, which enrols each synthetic identity with `getExperimentFlag` and then sends `signup_completed` with the per-variant probability we chose (8% vs 20%). The demo shop's `POST /signup` sends the same event for real visitors. The run shows that self-hosted Flagsmith measured the difference end to end; it says nothing about real customers' pricing preferences. The numbers below are from a clean seed on a fresh starter stack (self-hosted Flagsmith 2.295.2):

| Variant | Identities (`n`) | Conversions | Conversion rate |
| --- | --- | --- | --- |
| `control` | 302 | 25 | 8.3% |
| `annual_first` | 298 | 63 | 21.1% |

![Flagsmith results page for the Pricing CTA test: annual_first wins with over 99% probability](docs/screenshots/01-experiment-results.png)

![Flagsmith Metrics page: "Signup completed" metric, occurrence of signup_completed, computed from the PostgreSQL warehouse](docs/screenshots/02-metric-definition.png)

Flagsmith's results page reports **lift +155.4%** with a **95% credible interval** of **+44.2% to +266.6%** and a **chance to beat control of 99.7%** (reported by the API; the dashboard shows >99%). The warehouse received 688 events of two types — 600 exposures and 88 signups ([screenshot 3](docs/screenshots/03-warehouse-connection.png)). `node dist/cli.js check examples/demo-shop` then reports **ED215 "Winner ready to ship"**.

Reproduce it:

```sh
export FLAGSMITH_API_URL=http://localhost:8000
export FLAGSMITH_API_KEY=paste-your-organisation-api-key
npm run seed                                        # clean experiment, 2 arms
export FLAGSMITH_ENVIRONMENT_KEY=paste-your-environment-key
node dist/cli.js simulate --flag pricing_cta --event signup_completed --users 600 --rates control=0.08,annual_first=0.20 --yes
# in the dashboard: open "Pricing CTA test" → Results → Refresh
node dist/cli.js check examples/demo-shop           # reports ED215 "Winner ready to ship" when the new run qualifies
```

Variant assignment hashes per-instance IDs, so your split and numbers will differ slightly. A reproduction run on a fresh stack (316 / 284 identities) gave `annual_first` +134.9% with a 99.6% chance to beat control, and `check` reported ED215.

## Development

```sh
npm ci
npm run typecheck
npm test
npm run build
```

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the layout, how to add a rule, and testing conventions.

## License

MIT — see [`LICENSE`](LICENSE).
