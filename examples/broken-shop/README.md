# Broken shop (intentionally broken — do not copy)

This is the "before" half of the Experiment Doctor demo. It is the demo shop
with six deliberate, silent failure modes injected. Each one costs a real team
a week of experiment data; Experiment Doctor finds all of them in one command:

```sh
node dist/cli.js scan examples/broken-shop
```

Expected: exactly `ED102, ED104, ED106, ED108, ED109, ED110`.

## The six defects

| Rule | Snippet | Fixed in `demo-shop` | Why it silently breaks the experiment |
| --- | --- | --- | --- |
| ED102 | `apiUrl: 'http://localhost:8000/api/v1/'` with no `eventProcessorConfig` | `eventProcessorConfig: { eventsApiUrl }` (with `eventsApiUrl` = `http://localhost:8000/api/`) | Events fall back to `https://events.api.flagsmith.com/`, i.e. the Flagsmith Cloud ingestion service, not this self-hosted instance. |
| ED104 | `flagsmith.trackEvent('$signup', ...)` | `trackEvent('signup_completed', { identifier: userId })` | `$` is reserved (`$flag_exposure`); the Node SDK throws and the server rejects it. |
| ED106 | `flagsmith.trackEvent(eventName, ...)` where `eventName` is a function parameter | `trackEvent('signup_completed', { identifier: userId })` with a literal event name | The event name is dynamic, so the doctor cannot verify it against the metric. |
| ED108 | `flagsmith.getExperimentFlag('pricing_cta')` with one argument | `getExperimentFlag('pricing_cta', userId)` | The Node SDK needs the user identifier to enrol an identity and record the exposure. |
| ED109 | no `flagsmith.close()` or `flushEvents()` anywhere | `await flagsmith.close()` in the `SIGINT`/`SIGTERM` handler | Buffered events are dropped when the process exits. |
| ED110 | `"@flagsmith/nodejs": "^9.0.0"` | `"@flagsmith/nodejs": "^9.4.0"` | Experimentation needs `@flagsmith/nodejs@>=9.1.0`. |

There is also a live-only defect: `POST /signup` tracks
`flagsmith.trackEvent('signupCompleted', ...)` in camelCase, while the seeded
metric listens for `signup_completed`. Static scanning cannot see the metric,
so this only shows up in `check` mode. Because the Node SDK throws on the
reserved `$signup` name first, the `signupCompleted` line never runs at all —
yet the customer still sees the thank-you page.

## Run the broken demo

1. Start from a root checkout built with `npm ci` and a ready local Flagsmith stack. See the [main README Quickstart](../../README.md#quickstart) for account, organisation and admin-key creation. Use a fresh disposable project for the documented before-state; a previously repaired `monthly_first` keeps its key.
2. In the **seed/check terminal**, replace `paste-your-organisation-api-key` with your admin key:

   ```sh
   export FLAGSMITH_API_URL=http://localhost:8000
   export FLAGSMITH_API_KEY=paste-your-organisation-api-key
   npm run seed -- --broken
   ```

   Then execute the actual environment-key export printed by the seed in this terminal.
3. In a **second terminal at the repository root**, execute the same printed environment-key export, then run `node examples/broken-shop/server.js`. Open http://localhost:3000.

## See all the findings (static + live)

Return to the seed/check terminal:

```sh
node dist/cli.js scan examples/broken-shop
node dist/cli.js check examples/broken-shop
```

`scan` works offline; `check` uses the three exports already set in this terminal. Exit 1 is expected for the broken example. Against the broken seed, `check` additionally shows:

- **ED205** — the `monthly_first` variation has no key (variations created
  through the API without a key are not counted), and
- **ED206** — "Did you mean `signupCompleted`?" because the code tracks
  `signupCompleted` while the metric event is `signup_completed`.
- On the fresh before-state, **ED207** and **ED212** also describe the missing metric event and uncomputed results.

The fixed version lives in [`../demo-shop`](../demo-shop).
