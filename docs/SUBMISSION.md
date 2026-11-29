# Submission draft — Experiment Doctor

Draft answers for every field of the hackathon submission form, ready to paste. The only placeholder is `<VIDEO_URL>`.

---

## Project title

Experiment Doctor

## Tracks entered

- **Track 03 — Build on Open Source Flagsmith** (primary)
- **Track 01** (secondary)

## Demo video URL

<VIDEO_URL>

## Public GitHub repo URL

https://github.com/sauravscode/experiment-doctor

## What did you build, and what problem does it solve? Who would use it, and how does it work?

<!-- Word count: 147 (limit 150) -->

Experiment Doctor catches broken Flagsmith experiments before they waste a week of traffic. Flagsmith's docs warn: "Unmatched events are silently ignored" and "The SDKs skip events silently rather than throw." A misnamed event, a variation without a key, disabled events, or an events URL pointing at Flagsmith Cloud leaves the results silently empty.

It is for JS/TS developers and teams running Flagsmith experiments, especially self-hosted. The CLI scans your code offline, then compares it with live experiments, metrics and warehouse through the read-only Admin API. 27 checks each explain the problem and the fix, with file:line for code. A GitHub Action turns it into a pull-request gate.

Proof: on our broken shop, one command finds eight problems, including `signupCompleted` in code versus the metric's `signup_completed`. The fixed shop passes, and 600 synthetic users through the official SDK gave a winner with a 99.7% chance to beat control.

## Which parts of Flagsmith did you use?

- Self-hosted Docker stack — `starter/docker-compose.yml`: Flagsmith API + UI on http://localhost:8000, Postgres, and the task processor, with `EXPERIMENTATION_ENABLED: 'true'`.
- Experimentation (beta) — live rules read experiments, rollouts, variations and results through the beta API.
- Multivariate flags and variation keys — the demo flag `pricing_cta` is a real multivariate flag; ED205 flags keyless variations and the seed script repairs them.
- The "Flagsmith database" warehouse — the self-hosted ingestion target that makes experiments work with zero external infrastructure; `check` reads its connection status and event listing, and the demo run received 688 events (600 exposures + 88 signups).
- Experiment metrics — the seed creates the "Signup completed" metric (`occurrence`, direction `up`) on the `signup_completed` event; ED206/ED207 reconcile code events against it.
- The Admin API — `check` issues read-only `GET` requests against `environments/{envKey}/`, `warehouse-connections/`, warehouse `events/`, `experiments/` and `experiment-metrics/`, authenticated with an Organisation API key. The seed script makes the project's Admin API writes (`POST`/`PUT`). The example shops and `simulate --yes` use the SDK event API.
- The `@flagsmith/nodejs` SDK — the demo shop uses `getExperimentFlag()` for exposures, `trackEvent()` for conversions and `close()` to flush events; `simulate` drives the same SDK to generate synthetic traffic.
- The results dashboard — after clicking **Refresh**, Flagsmith computes the per-variant `n`, conversion rate, lift, credible interval and chance to win that ED213–ED216 read back and report.

## Track 03 — Build on Open Source Flagsmith

**How do you run Flagsmith?** Docker Compose, self-hosted, image pinned to `docker.flagsmith.com/flagsmith/flagsmith:2.295.2`, in `starter/docker-compose.yml` (API + UI, Postgres, task processor, `EXPERIMENTATION_ENABLED: 'true'`).

**What did you build around it?** A TypeScript CLI (`scan` and `check` are read-only; `simulate --yes` sends SDK events), a composite GitHub Action for CI annotations, and a starter template: Docker Compose stack, idempotent seed script, two example apps and a deterministic traffic simulator.

**How would another developer reuse it?**
- `npm ci && node dist/cli.js scan examples/broken-shop` — the installation builds the CLI; the scan runs offline without Docker or an account, and the six deliberate findings produce exit 1 (the broken-shop scan took under a second in our measured run).
- `npx github:sauravscode/experiment-doctor scan .` — the first invocation normally fetches the tool; the scan itself runs offline.
- The Action snippet:

  ```yaml
  - uses: sauravscode/experiment-doctor@v1
    with:
      path: .
      fail-on: error   # error | warning | never
  ```

- The starter kit: `docker compose -f starter/docker-compose.yml up -d`. Wait for http://localhost:8000, create the account and organisation, create an **admin Organisation API key** under **Organisation Settings → API Keys**, set `FLAGSMITH_API_URL=http://localhost:8000` and `FLAGSMITH_API_KEY` in the terminal, then run `npm run seed`. See the [README Quickstart](../README.md#quickstart) for the environment-key export, traffic and results steps.

## Track 01 — the demo experiment

- **Flag:** `pricing_cta` (multivariate)
- **Hypothesis:** "Showing the annual plan first increases signups"
- **Variants:** `control` (monthly plan shown first) and `annual_first` (annual plan shown first)
- **Traffic split:** 50/50, rollout 100%
- **Metric:** "Signup completed" (aggregation `occurrence`, direction `up`) on the `signup_completed` event (sent by the demo shop's `POST /signup`; in this run, sent by `simulate`)
- **Exposures:** recorded automatically by `getExperimentFlag` as `$flag_exposure`
- **Traffic:** simulated through the official `@flagsmith/nodejs` SDK — 600 identities from `node dist/cli.js simulate --flag pricing_cta --event signup_completed --users 600 --rates control=0.08,annual_first=0.20 --yes` (seed 42). The conversions were generated by `expdoctor simulate`, which enrols each synthetic identity with `getExperimentFlag` and then sends `signup_completed` with the per-variant probability we chose (8% vs 20%). The demo shop's `POST /signup` sends the same event for real visitors. The run shows that self-hosted Flagsmith measured the difference end to end; it says nothing about real customers' pricing preferences.
- **Results** (self-hosted Flagsmith 2.295.2, after clicking **Refresh**):
  - `control`: n = 302, 25 conversions (8.3%)
  - `annual_first`: n = 298, 63 conversions (21.1%)
  - lift +155.4% (95% credible interval +44.2% to +266.6%)
  - chance to beat control 99.7% (reported by the API; the dashboard shows >99%)
  - the warehouse received 688 events of two types — 600 exposures and 88 signups
  - `node dist/cli.js check examples/demo-shop` then reports **ED215 "Winner ready to ship"**
- **Reproduction:** a rerun on a fresh stack (316 / 284 identities; assignment hashes per-instance IDs) gave `annual_first` +134.9% with a 99.6% chance to beat control, and `check` again reported ED215.

## Screenshots (Track 01, up to 3)

**Captured** on self-hosted Flagsmith 2.295.2 (screenshots 1 and 3 from the run above; screenshot 2 from the reproduction run, whose metric definition is identical) and committed in `docs/screenshots/` — upload these three files to the Track 1 field. To re-capture: open the project → Experiments → "Pricing CTA test" → **Refresh** first.

| File | What it shows | Where in the Flagsmith UI |
| --- | --- | --- |
| `docs/screenshots/01-experiment-results.png` | Results: 50/50 split, conversion rates, +155.4% lift, 95% credible interval, >99% chance to win | Project → Development → Experiments → Pricing CTA test → Results section, after clicking **Refresh**. |
| `docs/screenshots/02-metric-definition.png` | The "Signup completed" metric: occurrence of the `signup_completed` event, used by the experiment, computed from the self-hosted PostgreSQL warehouse (captured on the reproduction rerun stack; the metric definition is identical) | Flagsmith UI → Metrics |
| `docs/screenshots/03-warehouse-connection.png` | The connected 'Flagsmith database' warehouse shows 688 events received and 2 unique event types. The recorded run sent 600 exposures and 88 signups. | Environment Settings → Warehouse |

## Live demo URL (optional)

None — the demo runs locally, with Flagsmith at `http://localhost:8000` and the example shop at `http://localhost:3000` by default.

## Feedback

Likes: I loved how easy it is to self-host — one Docker Compose command and `EXPERIMENTATION_ENABLED: 'true'` gets the whole Experimentation stack running, and the "Flagsmith database" warehouse means experiments work with zero external infrastructure. The REST Admin API with Organisation API keys is clean and easy to script, `getExperimentFlag` records exposures automatically, and the Bayesian results with a chance-to-win score are genuinely useful.

Improvements: the silent failure modes cost us the most time — unmatched events are ignored, keyless variations aren't counted, and the SDK's default events URL points at Flagsmith Cloud, so self-hosters lose data with no error. We'd love clearer errors there. A few API rough edges: `PATCH .../mv-options/{id}/` returns HTTP 500 (KeyError 'feature') while `PUT` works; on the tested self-hosted version, the warehouse-connections and experiments endpoints returned the same 403 for an unknown environment key and disabled Experimentation, while the environment-detail probe returned 404 for an unknown key; the free self-hosted org allows only one project; experiment list items omit `experiment_rollout` (forcing a detail call); and the rollout value type is 'string' while multivariate options use 'unicode'. Aligning those would make the API even easier to build on.
