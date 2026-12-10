import http from 'node:http';

const PORT = Number(process.env.PORT) || 8080;
const WEB_URL = (process.env.OPENGRAVITY_WEB_URL || 'https://opengravity-web-kohl.vercel.app').replace(/\/+$/, '');
const CRON_SECRET = process.env.CRON_SECRET?.trim() || '';
const INTERVAL_MS = Math.max(60_000, Number(process.env.WORKER_INTERVAL_MS) || 300_000);

let lastTickAt = null;
let lastTickResult = null;
let consecutiveErrors = 0;

async function runTickWithRetry(maxAttempts = 3) {
  if (!CRON_SECRET) {
    lastTickResult = { ok: false, error: 'CRON_SECRET not configured' };
    return lastTickResult;
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(`${WEB_URL}/api/cron/automations`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${CRON_SECRET}` },
        signal: AbortSignal.timeout(45_000),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      lastTickAt = Date.now();
      lastTickResult = { ok: true, data };
      consecutiveErrors = 0;
      console.log(`[worker] tick ok ran=${data.ran}`);
      return lastTickResult;
    } catch (err) {
      consecutiveErrors += 1;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[worker] attempt ${attempt}/${maxAttempts} failed: ${msg}`);
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 1500 * Math.pow(2, attempt)));
      } else {
        lastTickAt = Date.now();
        lastTickResult = { ok: false, error: msg };
      }
    }
  }
  return lastTickResult;
}

// Persistent background loop when running on Cloud Run with min-instances=1
setInterval(() => {
  void runTickWithRetry(3);
}, INTERVAL_MS);

const server = http.createServer(async (req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        service: 'opengravity-cloud-worker',
        uptimeSec: Math.floor(process.uptime()),
        lastTickAt,
        consecutiveErrors,
        lastTickResult,
      })
    );
    return;
  }

  if (req.url === '/tick' && req.method === 'POST') {
    const auth = req.headers.authorization;
    if (!CRON_SECRET || auth !== `Bearer ${CRON_SECRET}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    const result = await runTickWithRetry(2);
    res.writeHead(result?.ok ? 200 : 500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, () => {
  console.log(`[worker] OpenGravity Cloud Worker listening on :${PORT} (interval=${INTERVAL_MS}ms)`);
});
