# Demo script — Experiment Doctor

A shot-by-shot script for the demo video. Each shot lists the timestamp, what is on screen, the exact commands, and a one- or two-sentence voice-over.

**Timing:** the eight shots run just under 4 minutes. The hackathon page does not state a video length limit, so check the submission page/Discord before recording; if you need a shorter cut, drop shot 7 (GitHub Action) — the core story (problem → findings → fix → clean → results → winner) ends at 3:15. Slow steps (image pulls, account creation, building) happen **before** recording, never on camera.

## Before recording

- The starter stack is already up: `docker compose -f starter/docker-compose.yml up -d` (image pulled, account and organisation created, admin API key created).
- Build is done: `npm ci && npm run build`.
- These are exported in the recording terminal:
  - `FLAGSMITH_API_URL=http://localhost:8000`
  - `FLAGSMITH_API_KEY=<your-organisation-api-key>`
  - `FLAGSMITH_ENVIRONMENT_KEY=<printed-environment-key>`
- `npm run seed -- --broken` has already been run once so the keyless variation exists (the 0:30 shot re-runs it and shows it is idempotent).
- Terminal font is large, and `NO_COLOR` is **unset** so the output is coloured.
- Browser tabs are open: the Flagsmith dashboard on the experiment, and http://localhost:3000 for the demo shop.
- A PR with the example workflow's broken-shop annotations is prepared on the pushed repo for the 3:15 shot.

---

## Shot 1 — 0:00 · The problem

**On screen:** a terminal showing this quote from the Flagsmith docs:

```text
"Unmatched events are silently ignored"
https://docs.flagsmith.com/experimentation/create-metrics
```

**Commands:** none (the quote is on screen).

**Say:** "Flagsmith's own docs list the silent failure modes: unmatched events are silently ignored, SDKs skip events silently, and variations without a key are not counted. Run an experiment for a week and you can end up with no data. Experiment Doctor finds every one of these before you ship."

## Shot 2 — 0:30 · The self-hosted stack and the broken seed

**On screen:** a terminal. Show that the stack is already running, then seed the broken demo.

**Commands:**

```sh
docker compose -f starter/docker-compose.yml up -d
npm run seed -- --broken
```

**Say:** "One command starts a self-hosted Flagsmith with Experimentation enabled — the stack is already up, so `up -d` returns instantly. The seed script creates a real multivariate flag, warehouse, metric and experiment — and with `--broken`, a variation that has no key."

## Shot 3 — 1:00 · The doctor finds every bug

**On screen:** the same terminal.

**Commands:**

```sh
node dist/cli.js check examples/broken-shop
```

**Say:** "The check scans the code and then reads the live Flagsmith instance. It finds the six static bugs — ED102 through ED110 — plus two live ones: ED205, the keyless variation, and ED206 with a 'Did you mean' for the mismatched event name. That is ten findings in one command — eight real bugs plus two notes that the experiment has no data yet, each with a file, line and fix."

## Shot 4 — 1:45 · The fix

**On screen:** the terminal, split or scrolled to show the seed repair and the diff.

**Commands:**

```sh
npm run seed
diff -u examples/broken-shop/server.js examples/demo-shop/server.js
```

**Say:** "Running the seed again repairs the variation key — the exact ED205 fix. The diff shows each of the six code fixes side by side."

## Shot 5 — 2:15 · Clean check, a real signup, then synthetic traffic

**On screen:** terminal and the browser side by side.

**Commands:**

```sh
node dist/cli.js check examples/demo-shop
FLAGSMITH_ENVIRONMENT_KEY=<key> node examples/demo-shop/server.js
```

Then click the signup button in the browser once, and run:

```sh
node dist/cli.js simulate --flag pricing_cta --event signup_completed --users 600 --rates control=0.08,annual_first=0.20,monthly_first=0.10 --yes
```

**Say:** "The fixed shop checks clean. Start it and click through one signup so a real event reaches the warehouse. Then simulate four hundred synthetic users with known conversion rates — the per-variant table is labelled synthetic traffic."

## Shot 6 — 2:45 · Results in Flagsmith, and the winner

**On screen:** the Flagsmith dashboard, then the terminal.

**Commands:**

```sh
# in the dashboard: open the experiment and click "Refresh results"
node dist/cli.js check examples/demo-shop
```

> Tip (verified in M10): with these rates, 600 users reached ED215 (annual_first, 99.7% chance to beat control). If a run lands below 95%, send another batch with a fresh identity prefix — `--prefix sim2-` — and refresh again after the 5-minute refresh cooldown. Rehearse this before recording.

**Say:** "Refresh results in the dashboard. The check now reports ED215, winner ready to ship — or ED213, still collecting data, depending on how many identities have enrolled."

## Shot 7 — 3:15 · CI with the GitHub Action

**On screen:** a GitHub pull request showing the example workflow's broken-shop job annotations.

**Commands:** none (show the prepared PR).

**Say:** "The same checks run in CI. The GitHub Action annotates every pull request inline and fails on errors, so a broken experiment never reaches production."

## Shot 8 — 3:40 · Close

**On screen:** the repo README or the clone command.

**Commands (shown, not typed):**

```sh
git clone https://github.com/sauravscode/experiment-doctor.git
```

**Say:** "Experiment Doctor is open source, MIT-licensed, and one command to run. Clone it, start the stack, and ship experiments that actually collect data."
