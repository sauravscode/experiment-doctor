// Experiment Doctor demo shop — a clean Flagsmith experiment app.
//
// Run the seed script first, then:
//   FLAGSMITH_ENVIRONMENT_KEY=<key> node examples/demo-shop/server.js
//
// This file is intentionally clean: `expdoctor scan examples/demo-shop`
// reports zero findings of any severity.

import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { Flagsmith } from '@flagsmith/nodejs';

const environmentKey = process.env.FLAGSMITH_ENVIRONMENT_KEY;
if (!environmentKey) {
  console.error(
    'FLAGSMITH_ENVIRONMENT_KEY is required. Run `npm run seed` and use the printed environment key.',
  );
  process.exit(1);
}

// Environment-sourced configuration is resolved at runtime, which the doctor
// treats as dynamic — the correct result, because nothing here can drift.
const apiUrl = process.env.FLAGSMITH_SDK_API_URL ?? 'http://localhost:8000/api/v1/';
const eventsApiUrl = process.env.FLAGSMITH_EVENTS_URL ?? 'http://localhost:8000/api/';
const port = Number.parseInt(process.env.PORT ?? '3000', 10);

const flagsmith = new Flagsmith({
  environmentKey,
  apiUrl,
  enableEvents: true,
  eventProcessorConfig: { eventsApiUrl },
});

/** Escape every dynamic value before it reaches the HTML output. */
function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const MONTHLY_CARD = `
  <section class="plan">
    <h2>Monthly</h2>
    <p class="price">$12<span>/mo</span></p>
    <form method="POST" action="/signup">
      <input type="hidden" name="plan" value="monthly" />
      <button type="submit">Start free trial</button>
    </form>
  </section>`;

const ANNUAL_CARD = `
  <section class="plan featured">
    <h2>Annual</h2>
    <p class="price">$120<span>/yr</span></p>
    <p class="badge">Save 17%</p>
    <form method="POST" action="/signup">
      <input type="hidden" name="plan" value="annual" />
      <button type="submit">Start free trial</button>
    </form>
  </section>`;

/** Render the pricing page. The annual plan is shown first when the experiment
 *  serves the `annual_first` variant; otherwise the monthly plan is first. */
function renderPage(flag, userId) {
  const variant = flag?.variant ?? 'control';
  const experimentName = flag?.experiment?.name ?? 'none';
  const cards = variant === 'annual_first' ? ANNUAL_CARD + MONTHLY_CARD : MONTHLY_CARD + ANNUAL_CARD;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Demo Shop — pricing</title>
<style>
  :root { color-scheme: light; font-family: system-ui, -apple-system, sans-serif; }
  body { margin: 0; background: #f6f7fb; color: #14203a; }
  main { max-width: 880px; margin: 4rem auto; padding: 0 1rem; }
  h1 { text-align: center; }
  .plans { display: flex; gap: 1.5rem; justify-content: center; flex-wrap: wrap; }
  .plan { background: #fff; border: 1px solid #e3e7f0; border-radius: 12px; padding: 2rem; width: 260px; text-align: center; }
  .plan.featured { border-color: #7b61ff; box-shadow: 0 8px 24px rgba(123, 97, 255, .15); }
  .price { font-size: 2.4rem; margin: 1rem 0 0; }
  .price span { font-size: 1rem; color: #6b7280; }
  .badge { display: inline-block; background: #eef; color: #5b4bd8; border-radius: 999px; padding: .2rem .7rem; font-size: .85rem; }
  button { background: #5b4bd8; color: #fff; border: 0; border-radius: 8px; padding: .7rem 1.2rem; font-size: 1rem; cursor: pointer; }
  footer { text-align: center; margin-top: 3rem; font-size: .85rem; color: #6b7280; }
</style>
</head>
<body>
<main>
  <h1>Pricing</h1>
  <div class="plans">${cards}</div>
  <footer>experiment: ${escapeHtml(experimentName)}, variant: ${escapeHtml(variant)}, user: ${escapeHtml(userId.slice(0, 8))}</footer>
</main>
</body>
</html>`;
}

const THANKS_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Thanks — Demo Shop</title>
<style>
  body { margin: 0; background: #f6f7fb; color: #14203a; font-family: system-ui, sans-serif; display: grid; place-items: center; min-height: 100vh; }
  main { text-align: center; }
  a { color: #5b4bd8; }
</style>
</head>
<body>
<main>
  <h1>Thanks — you're signed up</h1>
  <p>A <code>signup_completed</code> event was sent to Flagsmith.</p>
  <p><a href="/">Back to pricing</a></p>
</main>
</body>
</html>`;

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq !== -1 && trimmed.slice(0, eq) === name) {
      return trimmed.slice(eq + 1);
    }
  }
  return null;
}

/** Return the user id from the cookie, assigning a new UUID on first visit. */
function getUserId(req, res) {
  const existing = readCookie(req, 'uid');
  if (existing) return existing;
  const userId = randomUUID();
  res.setHeader('Set-Cookie', `uid=${userId}; HttpOnly; SameSite=Lax; Path=/`);
  return userId;
}

function sendHtml(res, status, html) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const requestUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  if (req.method === 'GET' && requestUrl.pathname === '/') {
    const userId = getUserId(req, res);
    let flag = null;
    try {
      flag = await flagsmith.getExperimentFlag('pricing_cta', userId);
    } catch (error) {
      // The shop must keep serving even if Flagsmith is unreachable; fall back
      // to the control order so the demo never hard-crashes.
      console.error('Flagsmith getExperimentFlag failed; using control order:', error);
    }
    sendHtml(res, 200, renderPage(flag, userId));
    return;
  }

  if (req.method === 'POST' && requestUrl.pathname === '/signup') {
    const userId = getUserId(req, res);
    await readBody(req); // the chosen plan is cosmetic; the conversion event is what matters
    try {
      await flagsmith.trackEvent('signup_completed', { identifier: userId });
    } catch (error) {
      console.error('Flagsmith trackEvent failed:', error);
    }
    sendHtml(res, 200, THANKS_PAGE);
    return;
  }

  sendHtml(res, 404, '<!doctype html><html><body><h1>Not found</h1></body></html>');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    try {
      // Flush buffered events before exit so conversions are never dropped.
      await flagsmith.close();
    } catch (error) {
      console.error('Flagsmith close failed:', error);
    }
    server.close(() => process.exit(0));
  });
}

server.listen(port, () => {
  console.log(`Demo shop listening on http://localhost:${port}`);
});
