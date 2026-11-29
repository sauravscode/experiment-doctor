# Contributing to Experiment Doctor

Thanks for helping make Flagsmith experiments fail loudly instead of silently.

## Development setup

- Node.js ≥ 22.12 (see `.nvmrc`)
- Docker, only if you want to run the starter stack or live checks locally

```sh
npm ci
npm run typecheck   # tsc --noEmit, strict
npm test            # vitest run — no network
npm run build       # tsc -p tsconfig.build.json → dist/
node dist/cli.js --help
```

## Project layout

```
src/
  cli.ts             commander entry; wires commands → pipeline → reporter → exit code
  config.ts          env/flag/config-file resolution and validation (.expdoctor.json)
  scan/
    files.ts         file discovery, ignore handling, 1 MiB size cap
    parse.ts         TypeScript parser (ScriptKind by extension), import classification
    extract.ts       AST walk → CodeFacts
    literals.ts      string-literal and same-file top-level const resolution
    packages.ts      package.json dependency extraction
  api/
    client.ts        FlagsmithAdminClient (fetch injected for tests)
    types.ts         LiveSnapshot and response types
  rules/
    types.ts         Finding, Rule, RuleContext, Severity, Location
    static.ts        ED101–ED110
    live.ts          ED111, ED201–ED216 (ED201/ED202 emitted on API errors)
    index.ts         registry, severity overrides, sorting
    levenshtein.ts   ED206 near-match distance
  report/
    text.ts json.ts markdown.ts github.ts redact.ts index.ts
  simulate/
    simulate.ts prng.ts   deterministic synthetic traffic (mulberry32)
scripts/
  seed-demo.mjs      idempotent demo-experiment seed (plain Node ESM, built-in fetch)
starter/             one-command self-hosted Flagsmith (Docker Compose)
examples/            demo-shop (clean) and broken-shop (six deliberate bugs)
tests/               unit tests; tests/fixtures/live/*.json are real 2.295.2 responses
```

## How to add a rule

1. Add the rule to `src/rules/static.ts` (scan rules) or `src/rules/live.ts` (live rules, inside `createLiveRules`). Give it the exact catalogue fields: `id`, `title`, `defaultSeverity`, `docsUrl` (when the catalogue has one), `requires` (`'scan' | 'live' | 'scan+live'`) and `run(ctx)`.
2. If it is a new live rule, make sure its ID is in `LIVE_RULE_IDS` in `src/rules/index.ts`; static rules belong in `STATIC_RULE_IDS`. The registry registers everything through `registerRules`.
3. Write at least one positive and one negative unit test, built from hand-made `CodeFacts` or `LiveSnapshot` objects. Never touch the network in a test.
4. Update [`docs/rules.md`](docs/rules.md) with a new `<a id="edXXX"></a>` + `## EDXXX — Title` section, and add the row to the README rules table.
5. Keep the golden tests passing: `npm test`.

Rule content must match the rule catalogue exactly — the ID, severity, trigger and fix text are part of the spec and the golden tests depend on them.

## Testing rules

- **No network in unit tests.** `src/api/client.ts` accepts an injected `fetch`; tests pass a mock that throws on unexpected URLs so any accidental network access fails loudly.
- `tests/fixtures/live/` contains sanitised, real responses captured from self-hosted Flagsmith `2.295.2`. Modified copies for specific cases live under `tests/fixtures/live/variants/`.
- The golden tests (`tests/golden.test.ts`) assert that `scan examples/broken-shop` yields exactly `ED102, ED104, ED106, ED108, ED109, ED110` and that `examples/demo-shop` has no error or warning findings.
- Run the full suite with `npm test` (this is `vitest run`; it must pass offline).

## Running against the starter stack

```sh
docker compose -f starter/docker-compose.yml up -d
```

Then create an account and an admin Organisation API key in the UI at http://localhost:8000, and:

```sh
FLAGSMITH_API_KEY=<your-organisation-api-key> npm run seed
node dist/cli.js scan examples/demo-shop
FLAGSMITH_API_URL=http://localhost:8000 FLAGSMITH_API_KEY=<key> FLAGSMITH_ENVIRONMENT_KEY=<printed-key> node dist/cli.js check examples/demo-shop
```

`scan` and `check` are read-only; `simulate` only sends SDK events after `--yes`.

## Code style

- TypeScript `strict: true` and `noUncheckedIndexedAccess: true`. No `any` — use `unknown` and narrow it.
- ESM (`"type": "module"`).
- `console.log` is allowed only in `src/report/*`, `src/cli.ts` and `src/simulate/*`.
- Findings carry 1-based locations and POSIX paths relative to the scan root.
- Secrets are never printed: reports redact any string equal to the API key.

## PR checklist

- [ ] `npm run typecheck` passes
- [ ] `npm test` passes (offline)
- [ ] `npm run build` passes
- [ ] `node dist/cli.js scan examples/broken-shop --format json` still reports the golden six IDs
- [ ] New rules are documented in `docs/rules.md` and the README table
- [ ] No network in unit tests
