# Experiment Doctor: a pre-flight checker for self-hosted Flagsmith experiments

Status: approved (owner, 2026-11-27)
Built with AI coding agents (allowed by the hackathon rules); every milestone was checked with the verification commands below.
Hackathon: "Toggle Wars: The Flagsmith Experimentation Hackathon" (WeMakeDevs). Track 03, "Build on Open Source Flagsmith".
Checkpoint schedule: audit after M3, after M6, after M9, and a final audit after M10 (every 3 accepted top-level milestones, plus the end).
Verification commands:
- `npm ci`
- `npm run typecheck` (`tsc --noEmit`, strict)
- `npm test` (`vitest run`; no network)
- `npm run build` (`tsc -p tsconfig.build.json`, output `dist/`)
- `node dist/cli.js --help`
- Golden test: `node dist/cli.js scan examples/broken-shop --format json` must list exactly the rule IDs in §Golden expectations
- Live e2e (M0, M10; manager only): the starter stack running on `http://localhost:8000`

---

## 0. Hackathon facts this spec relies on (sourced; nothing invented)

Sources: https://www.wemakedevs.org/hackathons/flagsmith, `/schedule` and `/resources` (fetched 2026-11-21).
- Track 03, "Build on Open Source Flagsmith". The brief: run Flagsmith yourself and build around it, such as an integration, dashboard, plugin or starter template. **Judges look for:** self-hosted Flagsmith; integrations and plugins; developer tools; easy for others to reuse.
- **Scorecard, all tracks (no weights given):** (1) Use of Flagsmith: is it core, do the flags/experiments do real work; (2) Impact: does it solve a real problem, would a developer or team use it; (3) Creativity; (4) Demo video: does it clearly show the problem, what was built, and how Flagsmith fits in.
- **Submission:** "repo, README and demo video" before 2026-11-29 20:00 IST.
- **Submission form (seen by the owner on 2026-11-27; it can be edited until the deadline):**
  - Required fields: project title; tracks entered; demo video URL; public GitHub repo URL; "What did you build, and what problem does it solve? Who would use it, and how does it work?"; "Which parts of Flagsmith did you use?"; feedback ("What did you like about Flagsmith, and what would you improve?").
  - Demo video: **under 3 minutes**, on YouTube or Loom, public or unlisted. It must show the problem, what was built and how Flagsmith fits in.
  - The repo must be public, with a README covering **setup steps and how you used Flagsmith**.
  - Optional fields: a live demo URL; per-track answers. Track 3 asks: "How do you run Flagsmith (Docker, Kubernetes, something else)? What did you build around it? How would another developer reuse it?" Track 1 asks for the hypothesis, the variants and traffic split, the metric and its events, and the results ("Simulated traffic is fine"), plus **up to 3 screenshots of experiment results in Flagsmith** (JPG/PNG/WebP/GIF/AVIF, ≤5 MB each).
- **Tracks entered: Track 03 (primary) and Track 01 (secondary).** Projects are judged in every track they enter. The starter kit, seed script, demo-shop and simulator already run a complete experiment with a hypothesis, a 50/50 multivariate split, a metric built from real SDK events and results in the Flagsmith dashboard, which is exactly what Track 01 asks for. Entering it costs only the Track 1 answer and the screenshots.
- Flagsmith must be a core part of the project. AI coding tools are allowed, but the owner must be able to explain the build.

**Why Track 03:** Track 01 rewards real-traffic results, which are hard to get in 3.5 days. Track 02 overlaps with Flagsmith's own coding-agent prompt. Track 03 judges developer tooling and reuse on a self-hosted instance, and a focused, well-tested tool can score well on all four scorecard items.

## Goal

Flagsmith Experimentation (beta) fails **silently** in many documented ways. The docs say: "Unmatched events are silently ignored", "SDKs skip events silently", "Variations created through the API without a `key` are not counted", and an SDK left pointing at Cloud sends events nowhere on a self-hosted instance. A team can run an experiment for a week and end up with no data.

**Experiment Doctor** (`expdoctor`) is an open-source TypeScript CLI and GitHub Action that checks a codebase against a (self-hosted) Flagsmith instance and reports every one of these failure modes before they cost a week of traffic. Each finding points to the file and line, explains why it matters, and says how to fix it. It also ships a **one-command self-hosted starter kit** (Docker Compose with Experimentation enabled, a seed script, a traffic simulator and a demo app), so anyone can see a full experiment end to end in minutes.

Read-only by design: `scan` and `check` never mutate Flagsmith. `simulate` sends SDK events only, and only after an explicit `--yes`.

## User flows

1. **Local scan (no network).** A developer runs `npx expdoctor scan ./my-app` (or `node dist/cli.js scan ./my-app` from this repo). They see a grouped report: errors, warnings and info, each with rule ID, `file:line:col`, an explanation and a fix. Exit code 1 if any error.
2. **Full check against Flagsmith.** They set `FLAGSMITH_API_URL`, `FLAGSMITH_API_KEY` (Organisation API key) and `FLAGSMITH_ENVIRONMENT_KEY`, then run `expdoctor check ./my-app`. The static findings are joined with live state: warehouse connection status, experiment status and rollout, variant keys, metric event names vs code event names, whether the warehouse has ever received the metric's event, sample-ratio mismatch, and whether a winner is ready.
3. **CI.** A repo adds `uses: sauravscode/experiment-doctor@v1` (see M8). Pull requests get inline annotations and a job-summary report. The job fails on errors.
4. **Starter kit / demo.** Someone clones the repo and runs `docker compose -f starter/docker-compose.yml up -d`. They create an account and an Organisation API key in the UI, then run `npm run seed`, which creates a demo project, a multivariate flag, a warehouse connection, a metric and an experiment. `expdoctor simulate --yes ...` generates synthetic traffic. After "Refresh results" in the dashboard and `expdoctor check examples/demo-shop`, they see a clean report and results in the Flagsmith UI.
5. **Demo video.** `docs/DEMO_SCRIPT.md` is an eight-shot script (target 2:40, under 3:00): the broken shop's silent failure, `check` finding the problems with file:line, the fix, the fixed shop passing the gate, the results of a separate clean 50/50 run with the "winner ready" finding, and the GitHub Action.

## Requirements

- R1. `expdoctor scan [path]`: static analysis of JS/TS files and every `package.json` under `path` (default `.`). No network.
- R2. `expdoctor check [path]`: R1 plus live Admin API checks. `--no-scan` runs live checks only.
- R3. `expdoctor simulate`: deterministic synthetic traffic through the official `@flagsmith/nodejs` SDK. Requires `--yes`.
- R4. Output formats: `text` (default, coloured unless `NO_COLOR` or not a TTY), `json`, `markdown`, `github` (workflow-command annotations).
- R5. Exit codes: `0` = no finding at or above the `--fail-on` level (default `error`; options `error|warning|never`); `1` = such findings exist; `2` = usage, config or connection failure of the tool itself.
- R6. Every rule in §Rule catalogue is implemented with exactly the ID, severity, trigger and fix content given, and has at least one positive and one negative unit test.
- R7. Optional config file `.expdoctor.json` at the scan root: `{ "ignore": string[] /* globs */, "rules": { "<RULE_ID>": "off" | "error" | "warning" | "info" } }`. Unknown keys and unknown rule IDs produce exit code 2 with a clear message.
- R8. GitHub Action at the repo root (`action.yml`), composite, Node 22. Inputs in M8.
- R9. Starter kit: `starter/docker-compose.yml` (pinned Flagsmith image, `EXPERIMENTATION_ENABLED: 'true'`), `starter/.env.example`, `scripts/seed-demo.mjs`.
- R10. Two example apps: `examples/demo-shop` (correct; scan reports zero errors and zero warnings) and `examples/broken-shop` (scan reports exactly the golden set).
- R11. README with problem, quickstart (offline scan first), rule catalogue table, architecture diagram (Mermaid), CI usage, starter kit and limitations. `docs/DEMO_SCRIPT.md` with a shot list that runs **under 3 minutes** (the form's limit). MIT `LICENSE`. `docs/SUBMISSION.md` with draft answers for every field of the submission form.
- R12. Secrets: the organisation API key is read only from `FLAGSMITH_API_KEY` or `--api-key`. The CLI does not intentionally emit it, and literal occurrences of supplied values of at least four characters in report data, simulation stdout, and command diagnostics are masked as `***`. Shorter values are outside the masking threshold.

## Out of scope

- Languages other than JS/TS (Python, Java, Go, Flutter SDKs). The README says so in Limitations.
- Mutating Flagsmith from `scan`/`check` (no auto-fix, no refresh, no start). The tool prints the exact command or dashboard step instead.
- Publishing to npm or the GitHub Marketplace.
- A web dashboard UI.
- Flagsmith Cloud-specific features (the managed warehouse). `check` still works against Cloud, since the API is the same, but it is tested only against self-hosted.
- Local-evaluation mode: the demos and live verification use remote evaluation. (Node SDK 9.3.0+ also records exposures under local evaluation; that mode was not exercised.)

## Edge cases

- Event or flag names that are non-literal (variables, template literals with substitutions): mark as dynamic, emit ED106, and never claim a mismatch based on them. If any dynamic `trackEvent` exists, ED206 drops from error to warning and says "a dynamic event name may match".
- Top-level `const NAME = 'literal'` in the same file **is** resolved. Imported constants are not (they count as dynamic).
- Monorepos: several `package.json` files are each checked. `node_modules`, `dist`, `build`, `.next`, `coverage`, `.git` and `--ignore`/config globs are skipped. Files over 1 MiB are skipped with a debug note.
- Unparseable files: TypeScript's parser is error-tolerant. Never crash; continue.
- API paginated vs plain-array responses: the client accepts both `[...]` and `{ results: [...], next }` and follows same-origin absolute `next` continuations for up to 50 pages per list; a terminal page 50 succeeds, and a further string continuation fails the snapshot.
- API errors: 401 gives ED201; 404 on the `GET environments/{envKey}/` probe gives ED202 with "environment key not found"; 403 on `warehouse-connections/` gives ED202 (Experimentation disabled or non-admin key; M0: an unknown env key also yields 403 there, which is why the probe runs first); network/timeout (15 s) gives ED201; a malformed successful response (a 2xx body that does not match the expected shape) also gives ED201 with the constant reason `unexpected response shape from Flagsmith`; an unusable non-empty `next` continuation (an unparseable link, a cross-origin link, or a further string continuation on the 50th fetched page) gives ED201 with the constant reason `incomplete paginated response from Flagsmith`. All of these end live checking gracefully and still print the static findings subject to rule overrides, with exit code 2.
- Throttled or unsupported warehouse event listing (HTTP 400/503 from `.../events/`): ED207 is skipped with an info note, not an error.
- Completed experiments: ignored by all live rules except listing. Paused ones are reported (ED209).
- Windows paths: report paths are POSIX-style and relative to the scan root.
- Empty project (no JS/TS files): exit 0 with the "No Flagsmith SDK usage found" info (ED105).

## Architecture notes

```
src/
  cli.ts                 commander entry; wires commands → pipeline → reporter → exit code
  config.ts              env/flag/config-file resolution + validation (R7)
  scan/
    files.ts             file discovery (fast-glob), ignore handling, size cap
    parse.ts             ts.createSourceFile per file (ScriptKind by extension), import classification
    extract.ts           AST walk → CodeFacts
    literals.ts          string-literal + same-file top-level const resolution
    packages.ts          package.json dependency extraction
  api/
    client.ts            FlagsmithAdminClient (fetch injected for tests)
    types.ts             response types (exact field names in §Flagsmith API facts)
  rules/
    types.ts             Finding, Rule, RuleContext
    static.ts            ED101–ED110
    live.ts              ED111, ED201–ED216
    index.ts             registry, severity overrides, ordering
    levenshtein.ts
  report/
    text.ts json.ts markdown.ts github.ts redact.ts
  simulate/
    simulate.ts          traffic generator (seeded PRNG: mulberry32)
```

**Core types** (manager wrote them verbatim before M2: `Severity`/`Location`/`Finding` in `src/rules/types.ts`; the CodeFacts family in `src/scan/types.ts`, which `src/scan/extract.ts` re-exports; fields are fixed and later milestones depend on them; workers must not change these two files without manager approval):

```ts
export type Severity = 'error' | 'warning' | 'info';
export interface Location { file: string; line: number; column: number } // 1-based, POSIX path relative to scan root
export interface Finding {
  ruleId: string;            // e.g. "ED101"
  severity: Severity;
  title: string;             // short, from catalogue
  message: string;           // specific to this occurrence, names the flag/event/file
  fix: string;               // actionable instruction
  docsUrl?: string;          // Flagsmith docs URL from catalogue
  location?: Location;
  experiment?: { id: number; name: string };
}
export type SdkKind = 'js' | 'react' | 'node' | 'unknown';
export interface CallSite extends Location { sdk: SdkKind }   // sdk = classification of the containing file
export interface ClientInit extends CallSite {
  enableEvents: true | false | 'missing' | 'dynamic';
  apiUrl: string | 'missing' | 'dynamic';         // JS key `api`, Node key `apiUrl`
  eventsApiUrl: string | 'missing' | 'dynamic';   // eventProcessorConfig.eventsApiUrl
}
export interface NamedCall extends CallSite { name: string | null; argCount: number } // null = dynamic
export interface CodeFacts {
  root: string;
  filesScanned: number;
  clientInits: ClientInit[];
  experimentFlagCalls: (NamedCall & { kind: 'getExperimentFlag' | 'useExperiment' | 'trackExposureEvent' })[];
  trackEventCalls: NamedCall[];
  flagReadCalls: (NamedCall & { kind: 'getValue' | 'hasFeature' | 'getFlag' | 'getFeatureValue' | 'isFeatureEnabled' })[];
  identifyCalls: CallSite[];
  flushCalls: (CallSite & { kind: 'flushEvents' | 'close' })[];
  dependencies: { name: string; range: string; packageJson: string; line: number }[]; // line added 2026-11-27: ED110 needs it
}
```

**Detection rules for `extract.ts`** (exact):
- File SDK classification by import/require specifier: `@flagsmith/nodejs` or `flagsmith-nodejs` → `node`; `@flagsmith/flagsmith/react` or `flagsmith/react` → `react`; `@flagsmith/flagsmith`, `flagsmith`, `@flagsmith/flagsmith/isomorphic` or `flagsmith/isomorphic` → `js`; otherwise `unknown`. If a file has several, priority is node > react > js.
- Client init: (a) `new <Identifier>(<ObjectLiteral>)` whose object has a property `environmentKey` → node-style init; (b) a call `<expr>.init(<ObjectLiteral>)` whose object has a property `environmentID` → js-style init; (c) a JSX attribute `options={{ ... environmentID ... }}` on an element named `FlagsmithProvider` → react init. Read `enableEvents` (boolean literal → value, absent → `'missing'`, else `'dynamic'`), `api` (js/react) or `apiUrl` (node), and `eventProcessorConfig.eventsApiUrl`.
- Method calls are matched by property name on any receiver: `getExperimentFlag`, `trackExposureEvent`, `trackEvent`, `identify`, `flushEvents`, `getValue`, `hasFeature`, `getFlag`, `getFeatureValue`, `isFeatureEnabled`. `close` counts only in files classified `node`. Bare call `useExperiment(...)` counts in any file. A call is recorded only if its file is classified (not `unknown`), **except** `useExperiment`, `getExperimentFlag`, `trackExposureEvent` and `trackEvent`, which are recorded everywhere (with `sdk: 'unknown'`).
- First argument resolution (`literals.ts`): StringLiteral / NoSubstitutionTemplateLiteral → value; Identifier bound to a top-level `const` in the same file initialised with one of those → value; anything else → `null`.

**Data flow:** `cli` → `config` → `scan()` gives `CodeFacts` → (check only) `client.fetchSnapshot(envKey)` gives `LiveSnapshot` → `runRules(facts, snapshot|null, config)` gives `Finding[]` (sorted: severity error→info, then ruleId, then file, line) → reporter → exit code.

```ts
export interface LiveSnapshot {
  apiUrl: string; environmentKey: string;
  warehouses: WarehouseConnection[];                 // §API facts
  warehouseEvents: { events: string[]; is_truncated: boolean } | 'unsupported' | null;
  experiments: ExperimentDetail[];                   // non-completed, each fetched via detail endpoint
  metrics: Metric[];                                 // all env metrics (for definition.event)
  results: Record<number, ResultsRecord | null>;     // by experiment id
}
```

**Dependencies (exact):** runtime `commander`, `typescript` (the parser is used at runtime, so it is a runtime dependency), `fast-glob`, `picocolors`, `semver`, `@flagsmith/nodejs` (`^9.4.0`, simulate only). Dev: `vitest`, `@types/node`, `@types/semver`. No other dependencies without manager approval. ESM (`"type": "module"`), `engines.node >= 22.12` (owner decision 2026-11-27: Node 20 is EOL; commander 15 and vitest 5 require ≥22.12). Versions: `commander ^15.1.0`, `typescript ^5.9.0` (TypeScript 7 removed the classic `ts.createSourceFile` JS API; stay on 5.x), `fast-glob ^3.3.3`, `picocolors ^1.1.1`, `semver ^7.7.0`, `@flagsmith/nodejs ^9.4.0`, `vitest ^5.1.2`, `@types/node ^22.0.0`, `@types/semver ^7.7.0`, TypeScript `strict: true`, `noUncheckedIndexedAccess: true`. No `any` (use `unknown` + narrowing). No `console.log` outside `src/report/*`, `src/cli.ts` and `src/simulate/*`.

---

## Flagsmith API facts (verified from Flagsmith source, commit `be2bd72f` of 2026-11-20, plus docs; **all items confirmed live in M0 on 2026-11-27 against image `2.295.2`**)

M0 fixtures (real responses, env key replaced by `ENVKEY_FIXTURE`) live in `tests/fixtures/live/`: `warehouse-connections.json`, `warehouse-events.json`, `experiments-list.json`, `experiments-list-page1.json` (`?page_size=1`, has absolute `next`), `experiment-detail-running.json`, `experiment-detail-paused-keyless.json` (paused, one option with `key: null`), `metrics-list.json`, `results-populated.json`, `results-null.json`, `error-401.json`, `error-403-unknown-env.json`, `error-403-experimentation-disabled.json`, `error-404-environment.json`.

- Auth header for Admin API with an Organisation API key: `Authorization: Api-Key <key>` (`rest_framework_api_key.KeyParser` default). Experimentation endpoints require `EXPERIMENTATION_ENABLED=true` on the API **and** that the key is environment admin (`ExperimentationPermission`). Otherwise the response is 403 `{"detail":"You do not have permission to perform this action."}`. **M0: an unknown environment key on any `environments/{envKey}/warehouse-connections/` or `.../experiments/` path also returns that same 403 (not 404).** Only `GET environments/{envKey}/` distinguishes: 404 `{"detail":"No Environment matches the given query."}` for an unknown key, 200 otherwise (that endpoint works with Experimentation disabled). A bad API key gives 401 `{"detail":"Valid Master API Key not found."}`; no header gives 401. Organisation API keys are created in the UI (Organisation Settings > API Keys) or via `POST organisations/{id}/master-api-keys/` `{"name","is_admin":true}` with a user token; the response field `key` is the secret.
- Base: `<host>/api/v1/`. `FLAGSMITH_API_URL` is normalised: strip trailing `/`; if it does not end with `/api/v1`, append `/api/v1`; then add `/`.
- Endpoints (the `{envKey}` is the environment's client-side key, `Environment.api_key`):
  - `GET environments/{envKey}/warehouse-connections/` → connections. Fields: `id, warehouse_type ("flagsmith"|"snowflake"|"clickhouse"|"databricks"|"postgres"), status ("created"|"pending_connection"|"connected"|"errored"), status_detail, name, config, created_at, total_events_received, unique_events_count, last_event_received_at`. **M0: response is a plain JSON array (not paginated).** A newly created Flagsmith-database connection is `status: "connected"` immediately; `total_events_received`/`unique_events_count` are `null` in the POST response and integers in the list.
  - `POST environments/{envKey}/warehouse-connections/` body `{"warehouse_type":"postgres","config":{"source":"flagsmith_database"}}` creates the "Flagsmith database" warehouse (self-hosted, Postgres only). 409 if one exists (`{"detail":"This environment already has an active warehouse connection."}`).
  - `GET environments/{envKey}/warehouse-connections/{id}/events/` → `{"events": string[], "is_truncated": boolean}`; 400 if unsupported for the type, 503 if unreachable. **M0: supported for the Flagsmith-database type**; returns `{"events":[],"is_truncated":false}` when empty and includes `"$flag_exposure"` once exposures arrive.
  - `GET environments/{envKey}/experiments/` → `{count, next, previous, results: Experiment[], status_counts}`. Filter `?status=running` etc. `page_size` is honoured; `next` is an absolute URL. **M0: list items do NOT include `experiment_rollout`** (only the detail endpoint does) — always fetch detail.
  - `GET environments/{envKey}/experiments/{id}/` → detail. Fields: `id, name, hypothesis, status ("created"|"running"|"paused"|"completed"), created_at, updated_at, started_at, ended_at, feature: {id, name, type, initial_value, multivariate_options: [{id, uuid, type, integer_value, string_value, boolean_value, default_percentage_allocation, key}]}, metrics: [{id, metric, metric_name, aggregation, direction, expected_direction, created_at}], experiment_rollout: null | {enabled, rollout_percentage (float), feature_state_value: {type, value}, multivariate_feature_state_values: [{multivariate_feature_option, percentage_allocation}], audience: {match, segments}}`, plus `rollout_decision`, `rollout_variant`. M0: `feature.multivariate_options` does NOT contain a control entry (control is implicit); keyless options have `"key": null`.
  - `GET environments/{envKey}/experiments/{id}/results/` → `{"results": null | {as_of, last_error_at, refresh_requested_at, is_final, payload: null | {srm_p_value: number|null, metrics: [{metric_id, variants: {<variantKey>: {n, sum, sum_squares}}, inference: {<variantKey>: null | {lift, ci_low, ci_high, chance_to_win}}, conversions_timeseries}], exposures_timeseries}}}`. **M0: `variants` has one key per arm including `"control"`; `inference` has keys only for non-control arms (control omitted). `lift` is a relative fraction (`3.478` = +347.8%); `ci_low`/`ci_high` are on the same fraction scale; `chance_to_win` is 0–1. `srm_p_value` may be `null` even with >100 identities. `results` is `null` before the first refresh; after `POST .../refresh/` the payload appeared within ~5 s on the starter stack.** ED215's "first metric" = the `payload.metrics` entry whose `metric_id` equals `experiment.metrics[0].metric`.
  - `POST .../experiments/{id}/results/refresh/` → 202 (empty body); 429 within 5 min (`{"detail":"A refresh was requested recently. Try again later. Expected available in 300 seconds."}`). The doctor **never** calls this; it prints it as a fix.
  - `POST .../experiments/{id}/start/`, `/pause/`, `/complete/`. Transitions: created→running; running→paused|completed; paused→running|completed.
  - `GET environments/{envKey}/experiment-metrics/` → metrics: `id, name, description, aggregation ("count"|"sum"|"mean"|"occurrence"), direction ("up"|"down"|"informational"), definition: {version: 1, event: string}, experiments: [{id,name,status}], created_at, updated_at`. **M0: paginated `{count,next,previous,results}`.**
  - `POST environments/{envKey}/experiment-metrics/` body `{"name","aggregation":"occurrence","direction":"up","definition":{"version":1,"event":"<event>"}}`.
  - `POST environments/{envKey}/experiments/` body `{"feature": <id>, "name", "hypothesis", "metrics": [{"metric": <id>, "expected_direction": "increase"}], "experiment_rollout": {"enabled": true, "rollout_percentage": 100, "feature_state_value": {"type": "string", "value": "control"}, "multivariate_feature_state_values": [{"multivariate_feature_option": <id>, "percentage_allocation": 50}]}}`. Feature must be type MULTIVARIATE. 409 if an active experiment exists for the feature (`{"detail":"An active experiment already exists for this feature."}`). **M0: `"type": "string"` is required; `"unicode"` → 400 `"unicode" is not a valid choice`. `multivariate_feature_state_values` must list EVERY option of the feature (else 400 `["Must include all feature's variants."]`); control gets the remainder (e.g. 2 options → 33/33). A keyless option is accepted in an experiment.** Response 201 is a short object `{id, feature, name, hypothesis, status:"created", ...}`.
  - `POST projects/{projectId}/features/{featureId}/mv-options/` body `{"type":"unicode","string_value":"<v>","key":"<key>","default_percentage_allocation":0,"feature":<featureId>}`. `key` may not be `"control"` (reserved). Keys are writable **only** via this endpoint (M7: `PATCH .../mv-options/{id}/` returns 500 upstream (`KeyError: 'feature'`); `PUT` with the full body returns 200). M7: `POST projects/` is limited by the org subscription; a default self-hosted org allows only 1 project (403 afterwards, even for org admins). **M0: omitting `key` → 201 with `"key": null`; `"control"` → 400 `{"key":["\"control\" is a reserved variant key."]}`.**
  - Project/feature creation for the seed script: `POST projects/` `{name, organisation}`, `GET environments/?project=<id>`, `POST projects/{id}/features/` `{name, type:"MULTIVARIATE", initial_value:"control", default_enabled:true}`, `GET organisations/`. **M0: `GET organisations/` is paginated `{count,next,previous,results}`; `GET projects/` returns a plain array (filter by `organisation` field client-side); `POST projects/` → 201 `{id, name, organisation, ...}`. Environments are NOT auto-created via the API: create with `POST environments/` `{"name":"Development","project":<id>}` → 201 with `api_key` (the client-side env key). `GET environments/?project=<id>` is paginated. `GET projects/{id}/features/` is paginated (`results[].name`, `results[].multivariate_options[]`). Feature names must be lower case by default.** Experiment start: `POST .../experiments/{id}/start/` → 200 with the experiment (status `running`).
- Constants (`experimentation/constants.py`): exposure event name `$flag_exposure`; `$` prefix reserved; `RESULTS_MIN_IDENTITIES_PER_VARIANT = 50`; `RESULTS_MIN_CONVERSIONS_PER_VARIANT = 5`; `SRM_MIN_TOTAL_IDENTITIES = 100`; results refresh min interval 5 min; max event name 256 chars; events older than 10 days or more than 24 h in the future are rejected; batch body max 2,097,152 bytes.
- SRM warning threshold: `srm_p_value < 0.001` (frontend `ExperimentMetricScorecard.tsx`). Winner banner at 95% chance to beat control (docs).
- SDKs (npm, verified by `npm view` 2026-11-21): `@flagsmith/flagsmith` 12.5.0 (experiments need ≥12.4.0), `@flagsmith/nodejs` 9.4.0 (≥9.1.0; named `flagsmith-nodejs` before 9.0.0), `@flagsmith/cli` 2.0.0.
  - Default events URL in both SDKs: `https://events.api.flagsmith.com/`; the SDK appends `v1/events`. Self-hosted "Flagsmith database" events URL = `<host>/api/` (e.g. `http://localhost:8000/api/`). SDK API URL locally = `http://localhost:8000/api/v1/`.
  - JS: `flagsmith.init({ environmentID, enableEvents: true, api, eventProcessorConfig: { eventsApiUrl } })`; `getExperimentFlag(name)` (no-op exposure unless identified and enrolled); `trackEvent(event, { identifier?, value?, traits?, metadata? })`; `trackExposureEvent(name, opts)` skipped when no identifier resolves; `flushEvents()`. React: `useExperiment(name)`.
  - Node: `new Flagsmith({ environmentKey, enableEvents: true, apiUrl, eventProcessorConfig: { eventsApiUrl } })`. `eventProcessorConfig` without `enableEvents` **throws at construction**. `await getExperimentFlag(name, identifier, traits?)` **throws** if events are disabled, and records an exposure only if the flag is enabled, the identity is enrolled (`flag.experiment?.inExperiment`) and `flag.variant !== undefined`. `trackEvent(event, { identifier, value, ... })` throws if events are disabled or the name starts with `$`. `await flushEvents()`, `await close(timeoutMs?)`.
- Docker: image `docker.flagsmith.com/flagsmith/flagsmith`; **M0: tags have no `v` prefix; pinned to `docker.flagsmith.com/flagsmith/flagsmith:2.295.2` (2026-11-23).** The upstream compose ships `DJANGO_SECRET_KEY: secret`, `WAREHOUSE_CREDENTIALS_SECRET: secret`, `POSTGRES_PASSWORD: password` inline. Signup works via `POST /api/v1/auth/users/` `{email,password,re_password,first_name,last_name}` (returns a token `key`) and `POST /api/v1/organisations/` `{name}` with `Authorization: Token <key>`. Upstream compose file: services `postgres` (postgres:15.5-alpine), `migrate-db` (command `migrate`), `flagsmith` (command `serve`, port 8000), `flagsmith-task-processor` (command `run-task-processor`, port 8001), env including `EXPERIMENTATION_ENABLED: 'true'`, `TASK_RUN_METHOD: TASK_PROCESSOR`, `WAREHOUSE_CREDENTIALS_SECRET`. Results are computed by background tasks, so the task processor must run.

---

## Rule catalogue

Docs URLs: `RUN` = https://docs.flagsmith.com/experimentation/run-an-experiment, `METRICS` = https://docs.flagsmith.com/experimentation/create-metrics, `CREATE` = https://docs.flagsmith.com/experimentation/create-an-experiment, `ANALYSE` = https://docs.flagsmith.com/experimentation/analyse-an-experiment, `WAREHOUSE` = https://docs.flagsmith.com/experimentation/connect-a-warehouse, `SELF` = https://docs.flagsmith.com/experimentation/self-hosting.

"Experiment API calls" means any of `experimentFlagCalls` or `trackEventCalls`.

### Static rules (scan and check)

| ID | Sev | Title | Trigger (exact) | Fix content (must include) | Docs |
|---|---|---|---|---|---|
| ED101 | error | Events are not enabled | Experiment API calls exist **and** a ClientInit has `enableEvents` `false` or `'missing'`. One finding per such init, at the init's location. `'dynamic'` → no finding. | Add `enableEvents: true` to the client options. Mention that the Node SDK throws and the JS SDK silently no-ops. | RUN |
| ED102 | error | Events will be sent to Flagsmith Cloud | A ClientInit has a literal `apiUrl` whose hostname is **not** `edge.api.flagsmith.com` or `api.flagsmith.com`, **and** `enableEvents !== false`, **and** `eventsApiUrl === 'missing'`. | Set `eventProcessorConfig: { eventsApiUrl: '<origin>/api/' }`, computed from the init's apiUrl origin (e.g. `http://localhost:8000/api/`) for the Flagsmith-database warehouse, or the ingestion service URL. Explain the default `https://events.api.flagsmith.com/`. | SELF |
| ED103 | warning | Events URL has an extra path | Literal `eventsApiUrl` whose path (trailing slash removed) ends with `/v1/events` or `/api/v1`. | The SDK appends `v1/events`; use `<origin>/api/`. | SELF |
| ED104 | error | Reserved event name | `trackEvent` with literal name starting with `$`. | Rename; `$` is reserved (`$flag_exposure`). Node SDK throws; the server rejects it. | RUN |
| ED105 | info | No Flagsmith client initialisation found | Experiment API calls exist and `clientInits` is empty; **or** no Flagsmith usage at all (then the message is "No Flagsmith SDK usage found"). | Explain that the client options could not be verified. | RUN |
| ED106 | info | Dynamic name cannot be verified | Any experimentFlagCall or trackEventCall with `name === null`. One per call. | Use a string literal or a same-file top-level `const` so the name can be checked. | — |
| ED107 | warning | Experiment flags read without identify() | Some experimentFlagCall has `sdk` `js` or `react`, **and** `identifyCalls` is empty. | Call `flagsmith.identify(userId)` before reading experiment flags; exposures are skipped for anonymous users. | RUN |
| ED108 | error | getExperimentFlag missing identifier (Node) | experimentFlagCall `kind === 'getExperimentFlag'` with `sdk === 'node'` and `argCount < 2`. | Pass the user identifier: `getExperimentFlag('<flag>', userId)`. | RUN |
| ED109 | warning | Events may be lost on exit (Node) | A ClientInit with `sdk === 'node'` and `enableEvents === true` exists, and no `flushCalls` exist in any `node`-classified file. | Call `await flagsmith.close()` (or `flushEvents()`) before the process exits; buffered events are dropped. | RUN |
| ED110 | error | Flagsmith SDK too old for Experimentation | Dependency `@flagsmith/flagsmith` or `flagsmith` with `semver.minVersion(range) < 12.4.0`; `@flagsmith/nodejs` with min version `< 9.1.0`; **any** `flagsmith-nodejs` dependency. Unparseable ranges are skipped. Location: the `package.json` file, line of the dependency key (line search), column 1. | `npm install @flagsmith/flagsmith@^12.4.0` / `npm install @flagsmith/nodejs@^9.1.0` (old name `flagsmith-nodejs` was renamed before 9.0.0). | RUN |

### Live rules (check only)

| ID | Sev | Title | Trigger (exact) | Fix content | Docs |
|---|---|---|---|---|---|
| ED201 | error | Cannot reach Flagsmith | Network error/timeout, HTTP 401, a malformed successful response, or an unusable non-empty `next` continuation (unparseable, cross-origin, or a further string continuation on page 50) on a live API request. Message includes the supplying host and path, plus status when available, never the key. | Check `FLAGSMITH_API_URL` and the Organisation API key. | — |
| ED202 | error | Experimentation API unavailable | HTTP 404 on the `GET environments/{envKey}/` probe, or HTTP 403 on `warehouse-connections/`. | 403: set `EXPERIMENTATION_ENABLED=true` on the API container and ensure the key is an admin key. 404: check `FLAGSMITH_ENVIRONMENT_KEY`. | SELF |
| ED203 | error | No warehouse connected | Warehouse list empty. | Environment Settings > Warehouse > enable (self-hosted: "Flagsmith database"). The ingestion service rejects events otherwise. | WAREHOUSE |
| ED204 | error / warning | Warehouse not connected | Connection status `errored` (error) or `created`/`pending_connection` (warning). Include `status_detail`. | Fix credentials, or wait (the first event can take hours on external warehouses). | WAREHOUSE |
| ED205 | error | Variation has no key | Non-completed experiment whose `feature.multivariate_options[*].key` is null or `""`. One per option; the message names the option value. | Set a key on the variation (Variations created through the API without a key are not counted). | RUN |
| ED206 | error (warning if any dynamic trackEvent) | Metric event never tracked in code | Scan enabled; for each metric attached to a non-completed experiment, resolve `definition.event` via the metrics list; no `trackEventCalls.name` equals it (case-sensitive). If a code event is a near match (case-insensitive equal, or Levenshtein ≤ 2), add `Did you mean "<code event>" at file:line?` and set the location to that call. | Rename the code event or metric event so they match exactly; unmatched events are silently ignored. | METRICS |
| ED207 | warning | Metric event never received | Experiment `running`, `warehouseEvents` is a list, `is_truncated === false`, and the metric event is not in `events`. `'unsupported'` → one info finding "event listing not supported for this warehouse; skipped". | Check that the app runs the code path, events are flushed, and the events URL points at this instance. | RUN |
| ED208 | warning | Code reads an experiment flag that has no active experiment | Scan enabled; an experimentFlagCall literal name that equals no non-completed experiment's `feature.name`. | Create/start the experiment, or use a normal flag read. | CREATE |
| ED209 | info (created) / warning (paused) | Experiment not running | Status `created` or `paused`. | `POST .../experiments/<id>/start/` or the Start button. | CREATE |
| ED210 | error | Experiment enrols nobody | Status `running` and (`experiment_rollout` null, or `enabled === false`, or `rollout_percentage === 0`). | Edit the rollout percentage (allowed while running). | CREATE |
| ED211 | error | Experiment has no metric | Non-completed experiment with `metrics.length === 0`. | Experiments need a primary metric; create a new experiment with one (metrics cannot be changed after creation). | CREATE |
| ED212 | info | Results not computed yet | Status `running` and results `null` or `payload` null. | Click "Refresh results" or `POST .../experiments/<id>/results/refresh/` (max once per 5 min). | ANALYSE |
| ED213 | info | Collecting data | Any variant in any metric result with `n < 50`. The message lists per-variant `n`. | Keep the experiment running; results show from 50 identities per variant. | ANALYSE |
| ED214 | error | Sample ratio mismatch | `payload.srm_p_value !== null && payload.srm_p_value < 0.001`. | Traffic did not split as configured; do not act on results. Check that the same identifier is used everywhere and for bots/caching. | ANALYSE |
| ED215 | info | Winner ready to ship | A variant's `inference[k].chance_to_win >= 0.95` for the experiment's first metric. The message includes the variant key, lift as %, and the CI. Not reported when the same results show a sample ratio mismatch (ED214), and a running experiment's winner is suppressed when its parseable `as_of` is more than 24 hours old (even if ED216 is configured off). | End the experiment, set the flag so everyone gets the winner, then remove the losing variations. | ANALYSE |
| ED216 | info | Results are stale | Status `running` and `as_of` older than 24 h. | Refresh results. | ANALYSE |
| ED111 | warning | Experiment flag read without recording exposure | Scan enabled; a non-completed experiment's `feature.name` appears in `flagReadCalls` and in **no** experimentFlagCall. | Use `getExperimentFlag()` / `useExperiment()` or call `trackExposureEvent()`. | RUN |

### Golden expectations

`examples/broken-shop` (scan, JSON format, rule IDs sorted, duplicates kept) must be **exactly**:
`["ED102", "ED104", "ED106", "ED108", "ED109", "ED110"]`
- ED102: Node init with `apiUrl: 'http://localhost:8000/api/v1/'`, `enableEvents: true`, no eventProcessorConfig.
- ED104: `trackEvent('$signup', ...)`.
- ED106: one `trackEvent(eventName, ...)` with a non-const variable.
- ED108: `getExperimentFlag('pricing_cta')` with one arg in a node-classified file.
- ED109: no `close`/`flushEvents`.
- ED110: `package.json` dependency `"@flagsmith/nodejs": "^9.0.0"`.

`examples/demo-shop` (scan): zero findings with severity error or warning. Info findings are allowed only if listed in its README (expected: none).

Live golden (M10, manager): after `npm run seed -- --broken`, `check examples/broken-shop` must also show ED205 (the seed's keyless variation) and ED206 with a "Did you mean" (the broken shop tracks `signupCompleted`, the metric is `signup_completed`).

---

## Milestone tree

General rules for every worker brief: read this spec first. Do not edit files outside the owned paths. No TODOs, stubs or placeholder logic in delivered code. Do not weaken or delete tests. Unit tests use no network (inject `fetch`). Report back: files changed, each acceptance criterion with how it is met, and any assumptions.

### M0: Live API verification (manager only, not a worker)
- Objective: confirm every **[M0]** fact on a real self-hosted instance and capture sanitised JSON fixtures.
- Preconditions (owner): Docker Desktop installed (it is **not** installed on this Mac as of 2026-11-21); the date is at or after 2026-11-26 08:00 IST.
- Steps: start the upstream compose with a pinned tag; sign up in the UI at http://localhost:8000; create an Organisation API key; via curl, exercise every endpoint in §API facts, including the seed sequence; send events with a 10-line Node script; refresh results; record the outcomes.
- Owned paths: `tests/fixtures/live/*.json`, this spec (§API facts, the M0 note in the progress log).
- Acceptance: 1. Every [M0] tag replaced with the observed fact (or a spec correction). 2. Fixtures exist for: warehouse list, events list (or its error), experiments list, experiment detail (running), metrics list, results (populated). 3. Image tag pinned.
- Status: **accepted 2026-11-27** (manager; see progress log)

### M1: Project scaffold
- Objective: buildable, testable, empty-feature TypeScript CLI.
- Owned paths: `package.json`, `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`, `.gitignore`, `.nvmrc`, `src/cli.ts`, `src/version.ts`, `tests/cli.test.ts`, `.github/workflows/ci.yml`
- Depends on: none (may run before M0)
- Acceptance criteria:
  1. `package.json`: name `experiment-doctor`, `"type":"module"`, `bin: { "expdoctor": "dist/cli.js" }`, `engines.node: ">=22.12"`, scripts `typecheck`, `test`, `build`, `seed` (`node scripts/seed-demo.mjs`), and dependencies exactly as in §Architecture (versions: caret ranges of the current majors).
  2. `src/cli.ts` has a `#!/usr/bin/env node` shebang. Commander program `expdoctor` with `--version` (from `src/version.ts`, `0.1.0`) and subcommands `scan [path]`, `check [path]`, `simulate`, each with the options listed in R1–R5/M6, each printing `Not implemented yet` to stderr and exiting 2 (the only allowed placeholder, replaced in M5/M6).
  3. `.gitignore` covers `node_modules`, `dist`, `coverage`, `.env`, `starter/.env`.
  4. CI workflow: on push/PR, Node 22 and 24 matrix, `npm ci`, `npm run typecheck`, `npm test`, `npm run build`.
  5. `tests/cli.test.ts` imports the program factory (`createProgram()` exported from `src/cli.ts`, with `parseAsync` run only when executed directly) and asserts the version and the three subcommand names.
- Verify: `npm ci && npm run typecheck && npm test && npm run build && node dist/cli.js --version`
- Status: **accepted 2026-11-27**

### M2: Static scanner (CodeFacts)
- Objective: produce `CodeFacts` exactly per §Architecture detection rules.
- Depends on: M1
- #### M2.1: Files, parsing, import classification
  - Owned paths: `src/scan/files.ts`, `src/scan/parse.ts`, `tests/scan/files.test.ts`, `tests/scan/parse.test.ts`, `tests/fixtures/scan/**`
  - Acceptance: 1. `discoverFiles(root, ignoreGlobs)` returns sorted POSIX relative paths for `**/*.{ts,tsx,js,jsx,mjs,cjs}` and `**/package.json`, excluding the default ignores, user globs and files >1 MiB. 2. `parseFile(absPath)` returns a `ts.SourceFile` with the correct ScriptKind for all 6 extensions. 3. `classifyFile(sf)` implements the import/require priority rules (tests for ESM import, `require()`, dynamic `import()`, type-only import (counts), mixed node+js → node).
- #### M2.2: Call extraction and literal resolution
  - Owned paths: `src/scan/extract.ts`, `src/scan/literals.ts`, `src/scan/index.ts` (exports `scan(root, opts): Promise<CodeFacts>`), `tests/scan/extract.test.ts`, `tests/fixtures/scan/**`
  - Acceptance: 1. All three ClientInit forms detected, with each `enableEvents`/`apiUrl`/`eventsApiUrl` state covered by tests. 2. All method/hook matches per the rules, including the `close`-only-in-node rule and the record-everywhere exception. 3. Literal resolution: string, no-substitution template, same-file top-level const → value; substitution template, imported const, function arg → `null`. 4. Locations are 1-based line/column of the call expression start.
- #### M2.3: package.json dependencies
  - Owned paths: `src/scan/packages.ts`, `tests/scan/packages.test.ts`
  - Acceptance: 1. Reads `dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies` for the 4 Flagsmith package names only. 2. Invalid JSON → skipped with no crash. 3. Exposes the 1-based line of the dependency key.
- Verify: `npm run typecheck && npm test`
- Status: **accepted 2026-11-27** (see progress log)

### M3: Rule engine, static rules, text and JSON reporters
- Objective: ED101–ED110 plus the reporting pipeline for `scan`.
- Owned paths: `src/rules/types.ts`, `src/rules/static.ts`, `src/rules/index.ts`, `src/rules/levenshtein.ts`, `src/config.ts`, `src/report/text.ts`, `src/report/json.ts`, `src/report/redact.ts`, `tests/rules/static.test.ts`, `tests/rules/levenshtein.test.ts`, `tests/config.test.ts`, `tests/report/*.test.ts`
- Depends on: M2
- Acceptance criteria:
  1. Each static rule matches the catalogue exactly; ≥1 positive and ≥1 negative test per rule, built from hand-made `CodeFacts` objects.
  2. `runRules` applies config severity overrides and `off`, and sorts per §Data flow.
  3. `config.ts` loads and validates `.expdoctor.json` (R7) and env/flags (`--api-url`/`FLAGSMITH_API_URL`, `--api-key`/`FLAGSMITH_API_KEY`, `--environment-key`/`FLAGSMITH_ENVIRONMENT_KEY`, `--format`, `--fail-on`, `--ignore` (repeatable)). Flags override env, env overrides defaults.
  4. JSON reporter output: `{ "version": "0.1.0", "root": string, "summary": { "error": n, "warning": n, "info": n }, "findings": Finding[] }`, stable key order, 2-space indent.
  5. Text reporter: groups by severity, prints `ruleId  file:line:col  title`, then indented message and `fix:` lines, then a summary line. No colour when `NO_COLOR` is set or stdout is not a TTY (tested).
  6. `redact(text, secrets)` replaces each secret (length ≥ 4) with `***`; every reporter applies it.
- Verify: `npm run typecheck && npm test`
- Status: **accepted 2026-11-27** (see progress log)
- **Checkpoint audit after M3.**

### M4: Admin API client and live rules
- Objective: `LiveSnapshot` fetch plus ED111, ED201–ED216.
- Owned paths: `src/api/client.ts`, `src/api/types.ts`, `src/rules/live.ts`, `src/rules/index.ts` (register only), `tests/api/client.test.ts`, `tests/rules/live.test.ts`
- Depends on: M3, M0 (uses its fixtures)
- Acceptance criteria:
  1. `createClient({ apiUrl, apiKey, fetch? })` normalises the URL per §API facts and sends `Authorization: Api-Key <key>` and `Accept: application/json` with a 15 s `AbortSignal.timeout`.
  2. Pagination handled for both shapes; `next` followed; cap of 50 pages.
  3. `fetchSnapshot(envKey)` calls: `GET environments/{envKey}/` probe (404 → ED202 env not found) → warehouse list → (if a connection exists) events → experiments list (all pages) → detail + results for each non-completed experiment → metrics list. Typed errors map to ED201/ED202 per the catalogue.
  4. Each live rule has positive and negative tests using the M0 fixtures (modified copies allowed under `tests/fixtures/live/variants/`).
  5. ED206 near-match logic tested: case-only difference, 1-edit, 3-edit (no suggestion), dynamic-event downgrade.
  6. No test touches the network (asserted with a fetch mock that throws on unexpected URLs).
- Verify: `npm run typecheck && npm test`
- Status: **accepted 2026-11-27** (see progress log)

### M5: CLI wiring, markdown and GitHub reporters, exit codes
- Objective: `scan` and `check` fully working end to end.
- Owned paths: `src/cli.ts`, `src/report/markdown.ts`, `src/report/github.ts`, `src/report/index.ts`, `tests/report/markdown.test.ts`, `tests/report/github.test.ts`, `tests/cli.test.ts`
- Depends on: M4
- Acceptance criteria:
  1. `scan` and `check` implement R1, R2, R4, R5; `check` without the required env/flags exits 2 with a message naming the missing variables.
  2. GitHub reporter emits one line per finding: `::error file=<f>,line=<l>,col=<c>,title=<ruleId> <title>::<message> Fix: <fix>`, with `warning`/`notice` for warning/info. Data is escaped `%`→`%25`, `\r`→`%0D`, `\n`→`%0A`; properties are additionally escaped `:`→`%3A` and `,`→`%2C`. Findings without a location omit the properties.
  3. Markdown reporter: H2 title, summary table, one section per severity, a findings table (Rule | Location | Message | Fix). When `GITHUB_STEP_SUMMARY` is set, `check`/`scan` with `--format github` also append the markdown report to that file.
  4. Exit-code tests for all three `--fail-on` levels and for a connection failure (2).
  5. Golden tests: `scan examples/broken-shop` and `scan examples/demo-shop` per §Golden expectations (they depend on M7 fixtures; until M7 lands, these tests are written against `tests/fixtures/golden/` copies owned by M7 — see M7).
- Verify: `npm run typecheck && npm test && npm run build && node dist/cli.js scan tests/fixtures/scan --format text; echo exit=$?`
- Status: **accepted 2026-11-27** (see progress log)

### M6: Traffic simulator
- Objective: `expdoctor simulate`, a deterministic synthetic-traffic generator for demos.
- Owned paths: `src/simulate/simulate.ts`, `src/simulate/prng.ts`, `src/cli.ts` (simulate command only), `tests/simulate/*.test.ts`
- Depends on: M5, M0
- Acceptance criteria:
  1. Options: `--flag <name>` (required), `--event <name>` (required), `--users <n>` (default 400, max 5000), `--rates <k=v,...>` (required, keyed by variant key, 0–1), `--default-rate <p>` (used for variants not in `--rates`; if omitted, an unknown variant aborts with exit 2), `--prefix <s>` (default `sim-`), `--seed <n>` (default 42), `--environment-key`/`FLAGSMITH_ENVIRONMENT_KEY`, `--sdk-api-url` (default `http://localhost:8000/api/v1/`), `--events-url` (default `http://localhost:8000/api/`), `--yes` (required; without it, print what would happen and exit 2).
  2. For i in 1..users: identifier `${prefix}${i}`; `await client.getExperimentFlag(flag, identifier)`; skip if `!flag.experiment?.inExperiment`; variant = `flag.variant`; with probability `rate[variant]` (mulberry32 seeded PRNG), `client.trackEvent(event, { identifier })`. Concurrency is limited to 10 in-flight requests. Finally `await client.close()`.
  3. Prints a per-variant table: enrolled, converted, observed rate; plus the not-enrolled count. States clearly that the traffic is synthetic.
  4. Unit tests inject a fake SDK client (interface `{ getExperimentFlag, trackEvent, close }`) and assert determinism (same seed → same output), rate parsing errors and the `--yes` guard.
- Verify: `npm run typecheck && npm test`
- Status: **accepted 2026-11-27** (see progress log)
- **Checkpoint audit after M6** (includes a live `simulate` run by the manager).

### M7: Starter kit, seed script, example apps
- Objective: one-command self-hosted Flagsmith with Experimentation, a demo experiment, and two example apps.
- Owned paths: `starter/docker-compose.yml`, `starter/.env.example`, `starter/README.md`, `scripts/seed-demo.mjs`, `examples/demo-shop/**`, `examples/broken-shop/**`, `tests/fixtures/golden/**`, `tests/golden.test.ts`
- Depends on: M0 (verified seed endpoints), M5
- Acceptance criteria:
  1. Compose: based on the upstream file (§API facts), image pinned to the M0 tag, `EXPERIMENTATION_ENABLED: 'true'`, the task processor included, secrets read from `starter/.env` (`DJANGO_SECRET_KEY`, `WAREHOUSE_CREDENTIALS_SECRET`, `POSTGRES_PASSWORD`) with `.env.example` defaults documented as dev-only. Healthcheck on postgres kept.
  2. `scripts/seed-demo.mjs` (plain Node ESM, built-in fetch, no deps): env `FLAGSMITH_API_URL` (default `http://localhost:8000`), `FLAGSMITH_API_KEY` (required). Idempotent by name: finds or creates org (first org; if none exists, exit 1 telling the user to create one in the UI), project `Experiment Doctor Demo` (ONE project for both modes: M7 review found that a default self-hosted org is on the free subscription, which caps projects at 1 — a second `POST projects/` returns 403), environment `Development` (created via `POST environments/` if absent), feature `pricing_cta` (MULTIVARIATE, initial value `control`), variation key `annual_first` (value `annual_first`), Flagsmith-database warehouse, metric `Signup completed` (event `signup_completed`, occurrence, up), experiment `Pricing CTA test` (hypothesis: "Showing the annual plan first increases signups", rollout 100, `feature_state_value` type `"string"`; allocations: clean = `annual_first` 50 (control gets the remaining 50); broken = `annual_first` 33 and `monthly_first` 33, since every option must be listed), then starts it (skip start if already running). `--broken` additionally ensures a variation with **no key** (value `monthly_first`, `key` omitted) exists on `pricing_cta`, created **before** the experiment when the experiment does not exist yet (adding it while the experiment runs is also accepted by the API, M7-verified). Without `--broken`, the seed **repairs** any `pricing_cta` variation whose key is null/`""` by `PUT projects/{pid}/features/{fid}/mv-options/{id}/` with the full body `{type, string_value, key: <string_value>, default_percentage_allocation, feature}` (this is exactly the doctor's ED205 fix). When creating the experiment, every option is allocated: `floor(100 / (options + 1))` each (2 arms → 50; 3 arms → 33/33). Prints the environment key and dashboard URL at the end. Uses only M0-verified endpoints/payloads.
  3. `examples/demo-shop`: Node `node:http` server (no framework), `@flagsmith/nodejs` `^9.4.0`. A user id comes from a cookie (set on first visit to a random UUID). `GET /` renders the pricing page with button order chosen by `await flagsmith.getExperimentFlag('pricing_cta', userId)`; `POST /signup` calls `trackEvent('signup_completed', { identifier: userId })`; SIGINT/SIGTERM → `await flagsmith.close()`. Config from env: `FLAGSMITH_ENVIRONMENT_KEY`, `FLAGSMITH_SDK_API_URL` (default `http://localhost:8000/api/v1/`), `FLAGSMITH_EVENTS_URL` (default `http://localhost:8000/api/`). README with run steps. It must scan clean (§Golden).
  4. `examples/broken-shop`: the same app with exactly the 6 golden defects (§Golden) and `trackEvent('signupCompleted', ...)` for the live ED206 demo. Each defect is marked with a comment `// BUG(EDxxx): ...`. Note: ED102 requires a literal `apiUrl`, so broken-shop hard-codes it.
  5. `tests/golden.test.ts` runs `scan()` + `runRules()` on both example folders and asserts §Golden.
- Verify: `npm run typecheck && npm test && npm run build && node dist/cli.js scan examples/broken-shop --format json && node dist/cli.js scan examples/demo-shop; echo exit=$?`
- Status: **accepted 2026-11-27** (see progress log)

### M8: GitHub Action
- Objective: reusable CI integration.
- Owned paths: `action.yml`, `.github/workflows/experiment-doctor-example.yml`, `docs/github-action.md`
- Depends on: M5
- Acceptance criteria:
  1. Composite action. Inputs: `path` (default `.`), `fail-on` (default `error`), `mode` (`scan`|`check`, default `scan`), `api-url`, `api-key`, `environment-key` (all optional; required when mode=check, validated in shell with a clear error). Steps: `actions/setup-node@v4` (node 22), `npm ci` and `npm run build` in `${{ github.action_path }}`, then run `node "${{ github.action_path }}/dist/cli.js" <mode> "<path>" --format github --fail-on <fail-on>`, passing secrets via `env:` (never on the command line).
  2. The example workflow runs the action from the local path (`uses: ./`) on `examples/demo-shop` (should pass) in scan mode.
  3. `docs/github-action.md` documents usage with secrets for check mode against a self-hosted instance.
- Verify: manager runs `node dist/cli.js scan examples/broken-shop --format github` and inspects the annotation format; YAML is parsed with `node -e` + a YAML-free structural check (manager review).
- Status: **accepted 2026-11-27** (see progress log)

### M9: Documentation and submission assets
- Objective: README, demo script, submission answers, license, contributing.
- Owned paths: `README.md`, `docs/DEMO_SCRIPT.md`, `docs/SUBMISSION.md`, `docs/rules.md`, `LICENSE`, `CONTRIBUTING.md`
- Depends on: M7, M8
- Acceptance criteria:
  1. README sections in order: one-line pitch; "The problem" (quoting the docs' silent-failure lines with links); "Who it's for"; "How it works"; "Proof: before and after"; quickstart (offline scan first, then starter → seed → simulate → check); sample output (a real output block pasted by the manager from M10, placeholder marker `<!-- OUTPUT:check -->` until then); rule table (ID, severity, title, a link to `docs/rules.md#edxxx`); GitHub Action; architecture Mermaid diagram (CLI → scanner/API client → rules → reporters; starter stack: postgres, flagsmith, task-processor); Limitations (JS/TS only, beta API, verified with remote evaluation, heuristics); a **"How we use Flagsmith"** section (required by the form) listing every Flagsmith part used: self-hosted Docker stack, Experimentation (beta), multivariate flags and variation keys, the Flagsmith-database warehouse, metrics, the Admin API (Organisation API key), the `@flagsmith/nodejs` SDK (`getExperimentFlag`, `trackEvent`) and the results dashboard; a "How this maps to Track 03" section; a short "Track 01: the demo experiment" section (hypothesis, variants, 50/50 split, metric and its events, results); license.
  2. `docs/rules.md`: one anchored section per rule, with why it matters, an example finding, the fix, and a docs link. The content matches the catalogue exactly.
  3. `docs/DEMO_SCRIPT.md`: **under 3 minutes in total (hard limit from the form; target 2:40)**, eight timestamped shots recorded in two sessions (B: a disposable broken stack; A: the Track 01 stack): (0:00) the silent failure — the broken shop shows "thanks" while the SDK throws; (0:15) what was built and for whom; (0:30) `check examples/broken-shop` showing the static findings plus the live ED205 and ED206 ("Did you mean") findings, with exit 1; (1:05) the fix — `npm run seed` repairs the variation key, plus the six-defect table; (1:25) `check examples/demo-shop` passes the gate with exit 0 (only the no-data-yet notes); (1:45) the Flagsmith results of a separate, clean 50/50 run and ED215 "Winner ready to ship"; (2:15) GitHub Action annotations and job summary; (2:30) close with the reuse/OSS pitch. Each shot lists exact commands and the voice-over; every voice-over line is true of the screen. Slow steps (image pulls, account creation) are done before recording.
  4. `docs/SUBMISSION.md`: draft answers for every form field. Project title; tracks (03 and 01); "What did you build / problem / who uses it / how it works" (≤150 words); "Which parts of Flagsmith did you use" (bullet list matching the README section); the Track 3 answer (Docker Compose self-hosted; a CLI, a GitHub Action and a starter template; how to reuse it); the Track 1 answer (hypothesis, variants, split, metric/events, results with real numbers from M10, synthetic traffic stated clearly); the names of the 3 screenshot files; and a feedback draft (honest likes and improvements based on the silent-failure pain points). Placeholders `<VIDEO_URL>` and `<REPO_URL>` for the owner to fill in.
  5. MIT LICENSE with the owner's name.
- Verify: manager review; every command in README/DEMO_SCRIPT is executed in M10.
- Status: **accepted 2026-11-27** (see progress log)
- **Checkpoint audit after M9.**

### M9.c1: Corrective — submission assets per the current M9 criteria
- Objective: the first M9 pass was built from an outdated copy of the spec; deliver M9 AC1 ("How we use Flagsmith", "Track 01: the demo experiment"), AC3 (demo script under 3 minutes with the new timestamps) and AC4 (`docs/SUBMISSION.md`).
- Owned paths: `README.md`, `docs/DEMO_SCRIPT.md`, `docs/SUBMISSION.md`
- Depends on: M9, M10 (Track 01 numbers: clean 50/50 run on a fresh starter stack, 2026-11-27)
- Status: **accepted 2026-11-27**

### M10: End-to-end on a live instance (manager)
- Objective: prove every user flow on real self-hosted Flagsmith.
- Steps: fresh `docker compose -f starter/docker-compose.yml up -d`; seed `--broken`; check broken-shop (live golden); fix: `npm run seed` (repairs the keyless variation; or set the key in the UI) and check demo-shop; run demo-shop and click through it in a browser (exposure + signup), then simulate 400 users with rates `control=0.10,annual_first=0.16`; refresh results (UI); `check` shows ED215 or ED213 as data allows; paste real outputs into the README; fill the real Track 1 numbers into `docs/SUBMISSION.md`; save 3 PNG screenshots of the Flagsmith UI (experiment setup with the 50/50 split, results/win probability, the warehouse connection) to `docs/screenshots/`, each ≤5 MB, for the Track 1 upload and the README; run the full verification suite.
- Owned paths: `README.md` (output blocks and screenshot links only), `docs/SUBMISSION.md` (real numbers only), `docs/screenshots/`, this spec.
- Acceptance: every flow in §User flows works; outputs are recorded in the progress log.
- Status: **accepted 2026-11-27** (see progress log)

## Progress log
| Date | Milestone / audit | Files | Checks | Notes |
|------|-------------------|-------|--------|-------|
| 2026-11-21 | Spec drafted | docs/specs/experiment-doctor.md | n/a | Research: hackathon pages, Flagsmith docs, Flagsmith API source @be2bd72f, SDK packages @flagsmith/flagsmith 12.5.0, @flagsmith/nodejs 9.4.0 |
| 2026-11-27 | Spec approved by owner | spec | n/a | Status → approved |
| 2026-11-27 | M0 accepted (manager) | tests/fixtures/live/*.json (13), spec §API facts | all endpoints exercised live on 2.295.2 | Corrections: experiment value type must be `"string"`; unknown env key → 403 on experimentation paths (added `GET environments/{key}/` probe); all variants must be allocated; envs not auto-created; warehouse list is a plain array; `inference` omits control; `lift` is a fraction. 300 SDK identities → results with chance_to_win 0.99 |
| 2026-11-27 | M1 accepted | package.json, package-lock.json, tsconfig*.json, vitest.config.ts, .gitignore, .nvmrc, src/cli.ts, src/version.ts, tests/cli.test.ts, .github/workflows/ci.yml | npm ci ✓, typecheck ✓, test 3/3 ✓, build ✓, --version/--help ✓, placeholder exit 2 ✓, npm audit 0 vulns | Owner decision: Node ≥22.12 (commander 15, vitest 5); TypeScript held at 5.9 (TS7 has no classic JS API). Manager glue: version bumps, .nvmrc 22, CI matrix 22/24 |
| 2026-11-27 | M2.1 accepted | src/scan/files.ts, src/scan/parse.ts, tests/scan/files.test.ts, tests/scan/parse.test.ts | 36 tests ✓ | Manager glue: tests wrongly expected the Standard variant for .js (TS parses JS with the JSX variant); parseDiagnostics accessed via a typed helper |
| 2026-11-27 | M2.3 accepted | src/scan/packages.ts, tests/scan/packages.test.ts | 7 tests ✓ | |
| 2026-11-27 | M3 accepted | src/rules/{types,static,index,levenshtein}.ts, src/config.ts, src/report/{text,json,redact}.ts, tests/rules/*, tests/config.test.ts, tests/report/*, tests/helpers/facts.ts | typecheck ✓, 65 tests ✓ | Manager glue: config.test import depth. Manager-authored types: src/api/types.ts (LiveSnapshot from M0 fixtures), src/scan/types.ts; tsconfig excludes tests/fixtures |
| 2026-11-27 | M2.2 accepted | src/scan/{extract,literals,index}.ts, tests/scan/{extract,literals,index}.test.ts, tests/fixtures/scan/extract/* | typecheck ✓, full suite 168 ✓ | Manager glue: one miscounted test column (11 not 12). Spread in options → dynamic (reduces false positives) |
| 2026-11-27 | M4 accepted | src/api/client.ts, src/rules/live.ts, src/rules/index.ts (register), tests/api/client.test.ts, tests/rules/live.test.ts, tests/fixtures/live/variants/* | typecheck ✓, 233 tests ✓, live run vs 2.295.2: ED205/ED206 (Did you mean)/ED209/ED215 + ED201/ED202 error paths ✓ | Manager glue: ED207 passed link.metric instead of link (type error). Cross-origin next not followed |
| 2026-11-27 | M7 accepted | starter/{docker-compose.yml,.env.example,README.md}, scripts/seed-demo.mjs, examples/{demo-shop,broken-shop}/*, tests/golden.test.ts | golden 2/2 ✓; fresh starter stack up in ~40 s; seed --broken → clean (repairs key) → rerun idempotent ✓; demo-shop served variant annual_first live, signup + SIGINT close ✓ | Re-plan: free self-hosted org allows 1 project → single-project seed with key repair (spec updated). Manager glue: `import { Flagsmith }` (no default export in @flagsmith/nodejs; shops would have crashed); broken-shop ED109 missed because server.close() counts as a node close() (spec heuristic; exit without server.close) |
| 2026-11-27 | M8 accepted | action.yml, .github/workflows/experiment-doctor-example.yml, docs/github-action.md | YAML parses; secrets only via env, key masked; inputs validated in shell | Integration gap found in review (fixed in M5 review): annotation file= paths must be repo-relative, not scan-root-relative |
| 2026-11-27 | M5 accepted | src/cli.ts, src/report/{markdown,github,index}.ts, tests/report/{markdown,github}.test.ts, tests/cli.test.ts | typecheck ✓, 263 tests ✓, build ✓; CLI golden scan ✓; usage error → 2 ✓; live check vs starter: demo-shop exit 0 (ED207/ED212 only), broken-shop exit 1 with ED206 Did-you-mean; key never in output ✓ | Manager glue: annotation property order file,line,col,title (spec); repo-relative annotation paths via pathPrefix (M8 gap) + 2 tests; one test-data fix |
| 2026-11-27 | M9 accepted (pending M10 output paste) | README.md, docs/DEMO_SCRIPT.md, docs/rules.md, LICENSE, CONTRIBUTING.md | manager review: sections in spec order, 27 rule anchors, Mermaid diagrams, honest limitations | Manager edits: removed an invented "Track 01" section that referenced non-existent files; removed an invented "3-minute video limit" claim; added `npx github:<owner>/experiment-doctor` usage (verified via git+file install with new `prepare` script) |
| 2026-11-27 | M6 accepted | src/simulate/{simulate,prng}.ts, src/cli.ts (simulate), tests/simulate/* | typecheck ✓, 293 tests ✓; live: dry-run → plan + exit 2; --yes → 400 users in 2.3 s, exit 0; refresh → `check examples/demo-shop` = ED215 winner only, exit 0 | Manager glue: simulate table column width sized to longest variant key |
| 2026-11-27 | Checkpoint audit after M3 | — | scan→rules→text pipeline on fixtures ✓; sort order ✓ | No drift |
| 2026-11-27 | Checkpoint audit after M6 + M9 | all | clean npm ci, typecheck, 292 tests, build, golden, npm audit 0, no console.log/any/TODO | No corrective milestones |
| 2026-11-27 | M10 accepted (manager) | README.md (sample output), docs/DEMO_SCRIPT.md, scripts/seed-demo.mjs (rate hint) | Fresh `starter` stack → API sign-up/org/admin key (same as UI flow) → `seed --broken` → `check broken-shop` = ED102 ED104 ED106 ED108 ED109 ED110 + ED205 + ED206 ("Did you mean signupCompleted") + ED207 + ED212, exit 1 (live golden ✓) → `seed` repaired key → demo-shop served variants + 3 signups (curl, cookie flow) → simulate 400 users (spec rates) → refresh → `check demo-shop` "No problems found." exit 0 (85% chance-to-win, no winner) → second batch 600 users `--prefix sim2-` control=0.08/annual_first=0.20/monthly_first=0.10 → refresh → ED215 annual_first 99.7%, exit 0. Action run step executed locally with GitHub env (scan pass/fail, check with secrets, missing-input error, step summary, repo-relative annotations) | Demo rates in README/DEMO_SCRIPT/seed hint changed to the clearer effect so the video reliably reaches ED215. Not exercised: the Action on real GitHub runners (needs the owner's push) |
| 2026-11-27 | Final audit | all | full suite green (see M10) | Handoff |
| 2026-11-27 | M9.c1 accepted (corrective) | README.md, docs/DEMO_SCRIPT.md, docs/SUBMISSION.md, docs/screenshots/{01-experiment-results,02-experiment-setup,03-warehouse-connection}.png | answer 146/150 words; demo script 8 shots ending 2:35 (<3:00); Track 01 numbers from a fresh clean 50/50 run (control 302/25, annual_first 298/63, lift +155.4%, CI +44.2–266.6%, 99.7%); screenshots captured by the manager with headless Brave (puppeteer-core, scratchpad only), each <0.5 MB | Cause: manager built M9 from a stale read of the spec (submission-form requirements were already on disk). Manager glue: screenshot #3 = warehouse connection per M10; PR optional in checklist |
| 2026-11-27 | Review round 1 (independent multi-reviewer pass) | src/scan/*, src/rules/live.ts, src/api/client.ts, src/cli.ts, src/report/*, scripts/seed-demo.mjs, starter/*, README.md, docs/* | typecheck, 330 tests, build, golden ✓; fresh-stack live runs: broken check 5 error(s)/3 warning(s)/2 info exit 1, demo-shop pre-traffic ED207+ED212 exit 0, clean rerun ED215 99.6% | Commits aa6db01 (no false positives without Flagsmith; React identity option), 07a00df (no winner under SRM; malformed API data → ED201; redaction ≥4 chars), fab8edc (seed origin guard; ports on 127.0.0.1), e783ba2 (problem/audience/how/proof up front; honest Track 01), 6bd21c1 (true-to-screen demo script) |
| 2026-11-27 | Review round 2 | src/rules/live.ts, src/api/client.ts, src/cli.ts, tests/*, README.md, docs/* | typecheck, 341 tests (also with the clock +5 days), build, golden ✓; fresh-stack live smoke: broken check 5/3/2 exit 1, ED215 98.6% exit 0, key never in output | Commits f975680 (ED215 suppressed on stale results; incomplete pagination → ED201; simulate stdout masked), 80411e4 (false local-evaluation claim removed; runnable demo runbook; precise wording) |
| 2026-11-29 | Spec cleanup (M11) | docs/specs/experiment-doctor.md | docs only | Removed internal logistics; M9 criteria and user flow 5 match the shipped demo script |
