# Demo shop (clean)

A tiny `node:http` pricing page backed by a real Flagsmith experiment. The
annual plan is shown first and highlighted for users enrolled in the
`annual_first` variant; everyone else sees the monthly plan first. Signing up
sends a `signup_completed` event, which is the experiment's primary metric.

This app is the "after" half of the demo: it scans clean with Experiment
Doctor (zero findings of any severity, including info).

## Run

Seed the experiment first, from the repo root:

```sh
npm run seed
```

Then run the shop. From the repo root, no separate install is needed because
Node resolves `@flagsmith/nodejs` from the repo's own `node_modules`:

```sh
FLAGSMITH_ENVIRONMENT_KEY=<printed-environment-key> node examples/demo-shop/server.js
```

Or run it standalone:

```sh
cd examples/demo-shop
npm install
FLAGSMITH_ENVIRONMENT_KEY=<printed-environment-key> npm start
```

Open http://localhost:3000.

## Config

| Variable | Default | Purpose |
| --- | --- | --- |
| `FLAGSMITH_ENVIRONMENT_KEY` | — (required) | The client-side environment key printed by the seed script |
| `FLAGSMITH_SDK_API_URL` | `http://localhost:8000/api/v1/` | Flagsmith SDK API URL |
| `FLAGSMITH_EVENTS_URL` | `http://localhost:8000/api/` | Flagsmith-database events URL |
| `PORT` | `3000` | HTTP port |

## Check it with Experiment Doctor

```sh
node dist/cli.js scan examples/demo-shop
```

Expected output: zero findings.
