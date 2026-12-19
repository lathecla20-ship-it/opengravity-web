#!/usr/bin/env node
/**
 * OpenGravity Ollama Outbound Pull-Worker
 *
 * Comunicación 100% saliente por HTTPS hacia OpenGravity Web (`/api/hybrid/jobs`).
 * NO abre puertos entrantes ni túneles. Procesa trabajos mientras este entorno esté activo.
 *
 * Uso:
 *   OPENGRAVITY_URL=https://opengravity-web-kohl.vercel.app \
 *   WORKER_SECRET=tu_secret \
 *   OLLAMA_MODEL=qwen3.5:2b \
 *   node worker/ollama-pull-worker.mjs
 */

const CLOUD_URL = (process.env.OPENGRAVITY_URL || 'https://opengravity-web-kohl.vercel.app').replace(/\/+$/, '');
const OLLAMA_URL = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen3.5:2b';
const WORKER_SECRET = process.env.WORKER_SECRET || process.env.CRON_SECRET || '';
const WORKER_ID = process.env.WORKER_ID || `ollama-antigravity-${process.pid}`;
const POLL_MS = Number(process.env.POLL_MS || 5000);
const ONCE = process.argv.includes('--once');

function authHeaders() {
  const h = { 'Content-Type': 'application/json' };
  if (WORKER_SECRET) h['Authorization'] = `Bearer ${WORKER_SECRET}`;
  return h;
}

async function heartbeat() {
  try {
    await fetch(`${CLOUD_URL}/api/hybrid/jobs`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        action: 'heartbeat',
        workerId: WORKER_ID,
        capabilities: ['ollama', OLLAMA_MODEL, 'think-false'],
      }),
    });
  } catch (err) {
    console.error('[ollama-worker] heartbeat error:', err.message);
  }
}

async function claimNextJob() {
  const res = await fetch(`${CLOUD_URL}/api/hybrid/jobs`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ action: 'claim', workerId: WORKER_ID }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`claim HTTP ${res.status}: ${txt.slice(0, 200)}`);
  }
  const data = await res.json();
  return data?.job || null;
}

async function runOllamaPrompt(prompt, options = {}) {
  const t0 = Date.now();
  const res = await fetch(`${OLLAMA_URL}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: options.model || OLLAMA_MODEL,
      prompt,
      stream: false,
      think: options.think === true,
      options: { num_predict: options.maxTokens || 256 },
    }),
  });
  if (!res.ok) {
    throw new Error(`Ollama HTTP ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  const elapsedMs = Date.now() - t0;
  const tps = data.eval_duration
    ? Number((data.eval_count / (data.eval_duration / 1e9)).toFixed(2))
    : 0;
  return {
    text: String(data.response || '').trim(),
    model: data.model || OLLAMA_MODEL,
    evalCount: data.eval_count || 0,
    tokPerSec: tps,
    elapsedMs,
  };
}

async function reportJob(jobId, status, result, error) {
  await fetch(`${CLOUD_URL}/api/hybrid/jobs`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify({ jobId, status, result, error }),
  });
}

async function tick() {
  await heartbeat();
  const job = await claimNextJob();
  if (!job) return false;

  console.log(`[ollama-worker] procesando job ${job.id}: ${job.title || job.prompt?.slice(0, 60)}`);
  try {
    const out = await runOllamaPrompt(job.prompt || job.title || '');
    const formatted = `${out.text}\n\n_(Ollama ${out.model} · ${out.tokPerSec} tok/s · ${(out.elapsedMs / 1000).toFixed(1)}s)_`;
    await reportJob(job.id, 'completed', formatted);
    console.log(`[ollama-worker] job ${job.id} completado (${out.tokPerSec} tok/s)`);
  } catch (err) {
    await reportJob(job.id, 'failed', '', err.message || 'Error ejecutando Ollama');
    console.error(`[ollama-worker] job ${job.id} falló:`, err.message);
  }
  return true;
}

console.log(`[ollama-worker] iniciado (${WORKER_ID}) -> ${CLOUD_URL} | modelo=${OLLAMA_MODEL} | think=false`);
if (ONCE) {
  await tick();
  process.exit(0);
}
while (true) {
  try {
    await tick();
  } catch (err) {
    console.error('[ollama-worker] error de ciclo:', err.message);
  }
  await new Promise((r) => setTimeout(r, POLL_MS));
}
