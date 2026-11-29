# Demo script — Experiment Doctor

A shot-by-shot script for the demo video. Each shot lists the timestamp, what is on screen, the exact commands, and a one-line voice-over.

**Timing:** the eight shots run **under 3 minutes** (hard limit from the submission form; target **2:45**). Slow steps (image pulls, account creation, building) happen **before** recording, never on camera.

## Before recording

- The starter stack is already up — verify with `docker compose -f starter/docker-compose.yml ps` (image pulled, account and organisation created, admin API key created).
- Build is done: `npm ci && npm run build`.
- These are exported in the recording terminal:
  - `FLAGSMITH_API_URL=http://localhost:8000`
  - `FLAGSMITH_API_KEY=<your-organisation-api-key>`
  - `FLAGSMITH_ENVIRONMENT_KEY` is exported after the seed prints it — or seed once beforehand and re-run it on camera (it is idempotent).
- Browser tabs are open: the Flagsmith dashboard on the "Pricing CTA test" experiment.
- The repo is pushed with a completed Actions run (for the GitHub Action shot). A PR is optional: the run page's Summary already shows the annotations.
- Terminal font is large, and `NO_COLOR` is **unset** so the output is coloured.
- Rehearse before recording.

> Tip (verified in M10): with these rates, 600 users reach ED215. If a run lands below 95% chance to win, send another batch with a fresh identity prefix — `--prefix sim2-` — and refresh again after the 5-minute refresh cooldown.

---

## Shot 1 — 0:00 · The problem

**On screen:** a terminal showing this quote from the Flagsmith docs:

```text
"Unmatched events are silently ignored"
https://docs.flagsmith.com/experimentation/create-metrics
```

**Commands:** none (the quote is on screen).

**Say:** "Flagsmith's own docs list the silent failure modes — unmatched events, skipped events, keyless variations — and Experiment Doctor finds every one before you ship."

## Shot 2 — 0:20 · The self-hosted stack and the broken seed

**On screen:** a terminal. Show the stack is already running, then seed the broken demo.

**Commands:**

```sh
docker compose -f starter/docker-compose.yml ps
npm run seed -- --broken
```

**Say:** "One command starts self-hosted Flagsmith with Experimentation enabled; the broken seed creates a real experiment plus a variation that has no key."

## Shot 3 — 0:35 · The doctor finds every bug

**On screen:** the same terminal.

**Commands:**

```sh
node dist/cli.js check examples/broken-shop
```

**Say:** "One command finds the six static bugs, the live ED205 keyless variation, and ED206 with a 'Did you mean' — ten findings in one run: eight real bugs plus two no-data-yet notes, ED207 and ED212."

## Shot 4 — 1:15 · The fix

**On screen:** the terminal, scrolled to show the seed repair and the diff.

**Commands:**

```sh
npm run seed
diff -u examples/broken-shop/server.js examples/demo-shop/server.js
```

**Say:** "Running the seed again repairs the variation key — the exact ED205 fix — and the diff shows each of the six code fixes side by side."

## Shot 5 — 1:35 · Clean check, then synthetic traffic

**On screen:** the terminal.

**Commands:**

```sh
node dist/cli.js check examples/demo-shop
node dist/cli.js simulate --flag pricing_cta --event signup_completed --users 600 --rates control=0.08,annual_first=0.20,monthly_first=0.10 --yes
```

(After `--broken` + repair the feature has 3 arms, hence `monthly_first` in the rates.)

**Say:** "The fixed shop checks clean, then the simulator sends six hundred synthetic users through the official SDK with known conversion rates."

## Shot 6 — 1:55 · Results in Flagsmith, and the winner

**On screen:** the Flagsmith dashboard, then the terminal.

**Commands:**

```sh
# in the dashboard: open "Pricing CTA test" → Refresh results
node dist/cli.js check examples/demo-shop
```

**Say:** "Refresh results in the dashboard, and the check now reports ED215 — winner ready to ship."

## Shot 7 — 2:20 · CI with the GitHub Action

**On screen:** a GitHub PR's "Files changed" view showing the example workflow's inline annotations, or the Actions run page (Summary → Annotations + job summary) for a push to main — either works.

**Commands:** none (show the prepared run).

**Say:** "The same checks run in CI — the GitHub Action annotates every pull request and fails on errors, so a broken experiment never reaches production."

## Shot 8 — 2:35 · Close

**On screen:** the repo URL or the clone command.

**Commands (shown, not typed):**

```sh
git clone https://github.com/sauravscode/experiment-doctor.git
```

**Say:** "Experiment Doctor is open source, MIT-licensed, and one command to run — clone it, start the stack, and ship experiments that actually collect data."
