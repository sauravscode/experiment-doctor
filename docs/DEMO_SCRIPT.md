# Demo script — Experiment Doctor

A truthful, reproducible shot-by-shot script for the demo video: every voice-over line is true of what is on screen.

**Timing:** eight shots, target **2:40**, hard limit under **3:00**. Preparation and recording are separate. Verify **A** first. Record **B** for shots 1–5, restore **A** for shot 6, and use the prepared artifacts for shots 7–8.

## Before recording

All terminals start in the repository root; all real key entry happens off camera.

1. **Build:** `npm ci`. Use Node.js 22.12 or newer and the root install.
2. **Terminal A.** Use the existing Track 01 starter project. Verify it with `docker compose -f starter/docker-compose.yml ps`. In A, export `FLAGSMITH_API_URL=http://localhost:8000`, A's admin organisation key as `FLAGSMITH_API_KEY`, and A's client-side environment key as `FLAGSMITH_ENVIRONMENT_KEY`. Keep this terminal open. In A's browser session, open **Pricing CTA test → Results → Refresh**. After computation, run `node dist/cli.js check examples/demo-shop`. Confirm **ED215**, absence of **ED216**, and that the displayed dataset matches shot 6: 600 users, +155.4% lift and >99% on the dashboard.
3. **Terminal B and the shop terminal.** Stop A with `docker compose -f starter/docker-compose.yml stop`. Use `expdoctor-demo` exclusively for the disposable project. Start B with `docker compose -p expdoctor-demo -f starter/docker-compose.yml up -d`. B needs fresh data for this take. If it contains a previous take, use the ED205 reset under “If something goes wrong”. Wait for the dashboard, then use a separate browser session to create B's account, organisation and admin Organisation API key. In terminal B, replace the sample admin-key value before executing these lines:

   ```sh
   export FLAGSMITH_API_URL=http://localhost:8000
   export FLAGSMITH_API_KEY=paste-the-new-organisation-api-key
   npm run seed -- --broken
   ```

   Execute the **actual** `export FLAGSMITH_ENVIRONMENT_KEY=…` line printed by the seed in terminal B. In a separate shop terminal execute that same printed export, then `node examples/broken-shop/server.js`. Keep B available for CLI commands. Save the first shop interaction for shot 1. Use the clean seed only at shot 4. Omit simulation and results refresh on B.
4. Prepare a completed run of `.github/workflows/experiment-doctor-example.yml`. Open the **broken-shop (annotations demo)** job and locate its annotations and Markdown report. You need this run before recording shot 7.
5. Use a large font, run `unset NO_COLOR`, and send text output directly to a TTY. Keep credential setup and its terminal scrollback off camera.
6. **After shot 5**, stop the foreground broken shop with Ctrl-C. Remove only B with `docker compose -p expdoctor-demo -f starter/docker-compose.yml down -v`. Restore A with `docker compose -f starter/docker-compose.yml start`. Wait for its dashboard, return to terminal A and A's browser login, confirm the expected results, then record shot 6.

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

**Say:** "Experiment Doctor is for teams running Flagsmith experiments, especially self-hosted. It scans your code, checks live Flagsmith, and points to the source when it finds a location."

---

## Shot 3 — 0:30–1:05 · The doctor

**Session:** B

**On screen:** the terminal running the live check, scrolled to **ED102**, **ED205**, and **ED206**; the summary line and the printed `exit 1` are visible.

**Commands:**

```sh
node dist/cli.js check examples/broken-shop; echo "exit $?"
```

The `echo` only shows the exit code on camera; CI uses the CLI's own exit status.

**Say:** "The scan finds six issues, including events that would go to Flagsmith Cloud instead of this self-hosted instance. Live Flagsmith also shows a variation with no key whose exposures won't count. Comparing its metric with the code finds signupCompleted at line 184 where the metric expects signup_completed. The warehouse hasn't received that signup event, and results haven't been computed. Five errors, three warnings, two info. Exit code one."

---

## Shot 4 — 1:05–1:25 · The fix

**Session:** B

**On screen:** the terminal running the seed (showing the variation-key repair), then the "The six defects" table in `examples/broken-shop/README.md`.

**Commands:**

```sh
npm run seed
```

Then open `examples/broken-shop/README.md` and scroll to "The six defects" (no command needed). Alternative: `grep -n 'BUG(' examples/broken-shop/server.js` (six comment lines) plus **line 9 of `examples/broken-shop/package.json`**, `"@flagsmith/nodejs": "^9.0.0"`.

**Say:** "Re-running the seed gives monthly_first its key. The six scan fixes are in demo-shop, five in server.js and one in package.json. Its signup event also matches the metric."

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

**On screen:** the prepared broken-shop job's annotations and job summary.

**Commands:** none (show the prepared run).

**Say:** "The Action emits annotations and lists the findings in the job summary. This broken-shop job stays green with fail-on never. Set fail-on to error and require the check to block merges."

---

## Shot 8 — 2:30–2:40 · Close

**Session:** either A or B (prepared artifact; no stack needed)

**On screen:** the README Quickstart "Try it offline" block.

**Commands:** none (the block is shown on screen).

**Say:** "Experiment Doctor is open source, MIT licensed. Clone it, run npm ci, and scan offline. No Docker or account needed."

---

## If something goes wrong

- **ED216 appears in Shot 6's check:** click **Refresh** in A's Results section, allow computation to finish, and rerun `node dist/cli.js check examples/demo-shop`. If a new refresh request is rate-limited, wait until it is permitted.
- **ED205 is missing on a repaired B:** stop the shop, run `docker compose -p expdoctor-demo -f starter/docker-compose.yml down -v`, then `docker compose -p expdoctor-demo -f starter/docker-compose.yml up -d`. This deletes B's database. After the UI is ready, repeat item 3 of “Before recording” from account creation through starting the shop, using both newly issued B keys. Keep A stopped during the retake.
- **Recording runs long:** cut Shot 2's `docker compose … ps`; never cut Shot 1 or Shot 3.

## Word budget

Total voice-over is **276 words, about 1:58 of speech at 140 wpm**, within the 2:40 shot plan. Whitespace-delimited counts inside the eight `Say` quotes are 31, 27, 68, 28, 29, 42, 31, 20.
