# Demo script — Experiment Doctor

A truthful, reproducible shot-by-shot script for the demo video: every voice-over line is true of what is on screen.

**Timing:** eight shots, target **2:40**, hard limit under **3:00**. Record in two sessions — **Session A** (shot 6, on the existing Track 01 stack) and **Session B** (shots 1–5, on the disposable broken stack) — then edit together. Shots 7 and 8 use prepared artifacts and can be recorded in either session.

## Before recording

1. **Build:** `npm ci` (this also builds `dist/cli.js`).
2. **Session A (Track 01 stack, the existing one):** the stack is running — verify with `docker compose -f starter/docker-compose.yml ps`. In the dashboard, open **Pricing CTA test** and click **Refresh**. The recording terminal has `FLAGSMITH_API_URL`, `FLAGSMITH_API_KEY`, and `FLAGSMITH_ENVIRONMENT_KEY` exported for that stack. Run `node dist/cli.js check examples/demo-shop` once and confirm it reports **ED215** "Winner ready to ship" and **no ED216**.
3. **Session B (disposable broken stack):** stop the original stack with `docker compose -f starter/docker-compose.yml stop`, then start a disposable one with `docker compose -p expdoctor-demo -f starter/docker-compose.yml up -d`. In the UI at http://localhost:8000, create an account, an organisation, and an Organisation API key. Run `npm run seed -- --broken`, export the printed environment key (`export FLAGSMITH_ENVIRONMENT_KEY=<printed-key>`), and start the broken shop in a second terminal: `FLAGSMITH_ENVIRONMENT_KEY=<printed-key> node examples/broken-shop/server.js`. Do **not** run `npm run seed` (the repair) or send any traffic before recording.
4. **CI shot:** a pushed repo with a completed Actions run of `.github/workflows/experiment-doctor-example.yml`.
5. **Readability:** large terminal font; `NO_COLOR` is **unset** so output is coloured.
6. **After recording:** tear down the disposable stack with `docker compose -p expdoctor-demo -f starter/docker-compose.yml down -v`, then restart the original with `docker compose -f starter/docker-compose.yml start`.

---

## Shot 1 — 0:00–0:15 · The silent failure

**Session:** B

**On screen:** browser — the broken shop at http://localhost:3000: choose a plan, click "Start free trial", and land on the thank-you page. Cut to the shop's terminal showing `Flagsmith trackEvent failed: … reserved`.

**Commands:** none on camera (the shop is already running from the checklist).

**Say:** "This customer just signed up and saw 'thanks'. Our A/B test recorded nothing — and the next line had a typo anyway. Flagsmith's docs say it: unmatched events are silently ignored."

---

## Shot 2 — 0:15–0:30 · What we built

**Session:** B

**On screen:** the README top (the "How it works" section), then:

```sh
docker compose -p expdoctor-demo -f starter/docker-compose.yml ps
```

showing the disposable self-hosted stack running.

**Commands:**

```sh
docker compose -p expdoctor-demo -f starter/docker-compose.yml ps
```

**Say:** "Experiment Doctor is for teams running Flagsmith experiments, especially self-hosted. It scans your code, checks your live Flagsmith, and gives file-and-line fixes — here against a self-hosted stack."

---

## Shot 3 — 0:30–1:05 · The doctor

**Session:** B

**On screen:** the terminal running the live check, scrolled to **ED102**, **ED205**, and **ED206**; the summary line is visible.

**Commands:**

```sh
node dist/cli.js check examples/broken-shop
```

**Say:** "One check finds six code problems in this shop — including events that would go to Flagsmith Cloud instead of this self-hosted instance, and a variation with no key that Flagsmith won't count. Then the exact typo: signupCompleted at line 184, versus the metric's signup_completed — plus two notes that no data has arrived yet, and the summary is five errors, three warnings, two info, exit code one."

---

## Shot 4 — 1:05–1:25 · The fix

**Session:** B

**On screen:** the terminal running the seed (showing the variation-key repair), then the "The six defects" table in `examples/broken-shop/README.md`.

**Commands:**

```sh
npm run seed
```

Then open `examples/broken-shop/README.md` and scroll to "The six defects" (no command needed). Alternative: `grep -n 'BUG(' examples/broken-shop/server.js` (six comment lines) plus the `"@flagsmith/nodejs": "^9.0.0"` line in `package.json`.

**Say:** "Re-running the seed gives monthly_first its key — the ED205 fix. The other six fixes are in demo-shop: five in server.js, one in package.json."

---

## Shot 5 — 1:25–1:45 · Passes the gate

**Session:** B

**On screen:** the terminal showing ED207 and ED212 followed by `exit 0`.

**Commands:**

```sh
node dist/cli.js check examples/demo-shop; echo "exit $?"
```

**Say:** "The fixed shop passes the gate — exit zero. The doctor only notes that Flagsmith hasn't received a signup or computed results yet: one warning, one info, no errors."

---

## Shot 6 — 1:45–2:15 · Real results in Flagsmith

**Session:** A

**On screen:** the Flagsmith results page for **Pricing CTA test** (the Session A stack), then the terminal running the check and reporting ED215.

**Commands:**

```sh
node dist/cli.js check examples/demo-shop
```

**Say:** "Here's a separate clean 50/50 run: 600 synthetic users through the official Flagsmith SDK, with conversion rates we chose. Flagsmith measured annual-first at plus 155 percent with over 99 percent chance to win — and the doctor says: winner ready to ship."

---

## Shot 7 — 2:15–2:30 · CI

**Session:** either A or B (prepared artifact; no stack needed)

**On screen:** the GitHub Actions run summary with annotations.

**Commands:** none (show the prepared run).

**Say:** "In CI, the GitHub Action annotates every finding. This example stays green on purpose; set fail-on error and make it a required check to block the merge."

---

## Shot 8 — 2:30–2:40 · Close

**Session:** either A or B (prepared artifact; no stack needed)

**On screen:** the README Quickstart "Try it offline" block.

**Commands:** none (the block is shown on screen).

**Say:** "Experiment Doctor: open source, MIT. Clone it, npm ci, and scan offline in thirty seconds."

---

## If something goes wrong

- **ED216 appears in Shot 6's check:** the results are older than 24 h. Click **Refresh** on the results page, wait out the 5-minute refresh cooldown, then re-run `node dist/cli.js check examples/demo-shop`.
- **ED205 is missing in Shot 3:** the disposable stack was already repaired (or seeded clean). Recreate it: `docker compose -p expdoctor-demo -f starter/docker-compose.yml down -v`, then `docker compose -p expdoctor-demo -f starter/docker-compose.yml up -d`, then `npm run seed -- --broken` again.
- **Recording runs long:** cut Shot 2's `docker compose … ps`; never cut Shot 1 or Shot 3.

## Word budget

Total voice-over is 264 words; at ~140 words per minute that is about 1:55 of speech, leaving room for on-screen actions inside the 2:40 target. Per-shot word counts fit each shot's length at that pace.
