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

<!-- Word count: 145 (limit 150) -->

Experiment Doctor is a pre-flight checker for self-hosted Flagsmith experiments. Flagsmith fails silently in documented ways: unmatched events are ignored, SDKs skip events, keyless variations are never counted, and a default events URL sends data to Flagsmith Cloud — so a team can run an experiment for a week and get no data. Experiment Doctor is a TypeScript CLI and GitHub Action that scans a codebase, checks it against a live self-hosted instance, and reports every failure mode with file, line, explanation and fix, before traffic is wasted. It also ships a Docker Compose starter stack, an idempotent seed script, a traffic simulator and two example apps. It is for any team running Flagsmith Experimentation, and any developer who wants a working experiment end-to-end in minutes. How it works: static analysis builds CodeFacts from JS/TS, the Admin API builds a LiveSnapshot, and 27 rules reconcile them.

## Which parts of Flagsmith did you use?

- Self-hosted Docker stack — `starter/docker-compose.yml`: Flagsmith API + UI on http://localhost:8000, Postgres, and the task processor, with `EXPERIMENTATION_ENABLED: 'true'`.
- Experimentation (beta) — live rules read experiments, rollouts, variations and results through the beta API.
- Multivariate flags and variation keys — the demo flag `pricing_cta` is a real multivariate flag; ED205 flags keyless variations and the seed script repairs them.
- The "Flagsmith database" warehouse — the self-hosted ingestion target that makes experiments work with zero external infrastructure; `check` reads its connection status and event listing.
- Experiment metrics — the seed creates the "Signup completed" metric (`occurrence`, direction `up`) on the `signup_completed` event; ED206/ED207 reconcile code events against it.
- The Admin API — `check` issues read-only `GET` requests against `environments/{envKey}/`, `warehouse-connections/`, warehouse `events/`, `experiments/` and `experiment-metrics/`, authenticated with an Organisation API key. Writes happen only in the seed script (`POST`/`PUT`).
- The `@flagsmith/nodejs` SDK — the demo shop uses `getExperimentFlag()` for exposures, `trackEvent()` for conversions and `close()` to flush events; `simulate` drives the same SDK to generate synthetic traffic.
- The results dashboard — after "Refresh results", Flagsmith computes the per-variant `n`, conversion rate, lift, confidence interval and chance to win that ED213–ED216 read back and report.

## Track 03 — Build on Open Source Flagsmith

**How do you run Flagsmith?** Docker Compose, self-hosted, image pinned to `docker.flagsmith.com/flagsmith/flagsmith:2.295.2`, in `starter/docker-compose.yml` (API + UI, Postgres, task processor, `EXPERIMENTATION_ENABLED: 'true'`).

**What did you build around it?** A read-only TypeScript CLI (`scan`/`check`/`simulate`), a composite GitHub Action for CI annotations, and a starter template: Docker Compose stack, idempotent seed script, two example apps and a deterministic traffic simulator.

**How would another developer reuse it?**
- `npx github:sauravscode/experiment-doctor scan .` — instant offline scan, no cloning.
- The Action snippet:

  ```yaml
  - uses: sauravscode/experiment-doctor@v1
    with:
      path: .
      fail-on: error   # error | warning | never
  ```

- The starter kit: `docker compose -f starter/docker-compose.yml up -d`, then `npm run seed` for a full demo experiment.

## Track 01 — the demo experiment

- **Flag:** `pricing_cta` (multivariate)
- **Hypothesis:** "Showing the annual plan first increases signups"
- **Variants:** `control` (monthly plan shown first) and `annual_first` (annual plan shown first)
- **Traffic split:** 50/50, rollout 100%
- **Metric:** "Signup completed" (aggregation `occurrence`, direction `up`) on the `signup_completed` event, sent by `trackEvent` on `POST /signup`
- **Exposures:** recorded automatically by `getExperimentFlag` as `$flag_exposure`
- **Traffic:** simulated through the official `@flagsmith/nodejs` SDK — 600 identities from `node dist/cli.js simulate --flag pricing_cta --event signup_completed --users 600 --rates control=0.08,annual_first=0.20 --yes` (seed 42)
- **Results** (self-hosted Flagsmith 2.295.2, after "Refresh results"):
  - `control`: n = 302, 25 conversions (8.3%)
  - `annual_first`: n = 298, 63 conversions (21.1%)
  - lift +155.4% (95% CI +44.2% to +266.6%)
  - chance to beat control 99.7% (SRM p-value not reported)
  - `node dist/cli.js check examples/demo-shop` then reports **ED215 "Winner ready to ship"**

## Screenshots (Track 01, up to 3)

**Captured** (self-hosted Flagsmith 2.295.2, the run above) and committed in `docs/screenshots/` — upload these three files to the Track 1 field. To re-capture: open the project → Experiments → "Pricing CTA test" → **Refresh results** first.

| File | What it shows | Where in the Flagsmith UI |
| --- | --- | --- |
| `docs/screenshots/01-experiment-results.png` | Results page: variants, conversion rates, chance to win | Flagsmith UI → project → Experiments → "Pricing CTA test" → Results tab after Refresh results |
| `docs/screenshots/02-experiment-setup.png` | Experiment details: hypothesis, variants, 50/50 split, metric | Same experiment → details/edit page |
| `docs/screenshots/03-warehouse-connection.png` | The connected "Flagsmith database" warehouse that receives the SDK events | Environment Settings → Warehouse |

## Live demo URL (optional)

None — the demo is self-hosted and runs locally (`http://localhost:8000`).

## Feedback

Likes: I loved how easy it is to self-host — one Docker Compose command and `EXPERIMENTATION_ENABLED: 'true'` gets the whole Experimentation stack running, and the "Flagsmith database" warehouse means experiments work with zero external infrastructure. The REST Admin API with Organisation API keys is clean and easy to script, `getExperimentFlag` records exposures automatically, and the Bayesian results with a chance-to-win score are genuinely useful.

Improvements: the silent failure modes cost us the most time — unmatched events are ignored, keyless variations aren't counted, and the SDK's default events URL points at Flagsmith Cloud, so self-hosters lose data with no error. We'd love clearer errors there. A few API rough edges: `PATCH .../mv-options/{id}/` returns HTTP 500 (KeyError 'feature') while `PUT` works; an unknown environment key and Experimentation-disabled both return the same 403; the free self-hosted org allows only one project; experiment list items omit `experiment_rollout` (forcing a detail call); and the rollout value type is 'string' while multivariate options use 'unicode'. Aligning those would make the API even easier to build on.
