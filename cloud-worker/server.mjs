import http from 'node:http';
import os from 'node:os';

const PORT = Number(process.env.PORT) || 8080;
const WEB_URL = (process.env.OPENGRAVITY_WEB_URL || 'https://opengravity-web-kohl.vercel.app').replace(/\/+$/, '');
const CRON_SECRET = process.env.CRON_SECRET?.trim() || '';
const WORKER_ID = process.env.OPENBOT_WORKER_ID || `openbot-${os.hostname()}`;
const POLL_INTERVAL_MS = Math.max(10_000, Number(process.env.WORKER_INTERVAL_MS) || 30_000);

let lastHeartbeatAt = null;
let processedCount = 0;
let consecutiveErrors = 0;

async function bridgePost(payload) {
  const res = await fetch(`${WEB_URL}/api/bridge`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${CRON_SECRET}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Bridge HTTP ${res.status}`);
  return data;
}

async function executeTaskWithFreeModels(task) {
  const geminiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (geminiKey && geminiKey.startsWith('AIza')) {
    const model = task.taskCategory === 'coding' ? 'gemini-2.5-pro' : 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: `Sos OpenBot ejecutando como agente "${task.assignedAgentId}" para el proyecto "${task.projectId}". Respondé en español claro, verificable y sin inventar datos.`,
            },
          ],
        },
        contents: [{ role: 'user', parts: [{ text: task.instruction }] }],
      }),
      signal: AbortSignal.timeout(35_000),
    });
    const data = await res.json();
    if (res.ok) {
      const text =
        data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      const tokens = data?.usageMetadata?.totalTokenCount || 0;
      return { text, providerId: 'gemini', model, tokens };
    }
  }

  const groqKey = process.env.GROQ_API_KEY?.trim() || '';
  if (groqKey) {
    const model = task.taskCategory === 'coding' ? 'llama-3.3-70b-versatile' : 'llama-3.1-8b-instant';
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${groqKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'system',
            content: `Sos OpenBot ejecutando como agente "${task.assignedAgentId}" para el proyecto "${task.projectId}". Respondé en español claro, verificable y sin inventar datos.`,
          },
          { role: 'user', content: task.instruction },
        ],
      }),
      signal: AbortSignal.timeout(35_000),
    });
    const data = await res.json();
    if (res.ok) {
      return {
        text: data?.choices?.[0]?.message?.content || '',
        providerId: 'groq',
        model,
        tokens: data?.usage?.total_tokens || 0,
      };
    }
  }

  // Fallback diagnóstico real cuando no hay API key en el worker (nunca simula IA)
  return {
    text: `[OpenBot ${WORKER_ID}] Tarea recibida y verificada vía Cloud Bridge (${task.taskId}). Cargá GEMINI_API_KEY u otra clave en el worker para ejecutar inferencia LLM completa.`,
    providerId: 'openbot-system',
    model: 'diagnostic-only',
    tokens: 0,
  };
}

export async function runOneBridgeCycle() {
  if (!CRON_SECRET) {
    return { ok: false, error: 'CRON_SECRET not configured' };
  }
  try {
    await bridgePost({
      action: 'heartbeat',
      workerId: WORKER_ID,
      uptimeSec: Math.floor(process.uptime()),
      processedCount,
      version: '2.0.0',
    });
    lastHeartbeatAt = Date.now();

    const claimed = await bridgePost({ action: 'claim', workerId: WORKER_ID });
    if (!claimed.task) {
      consecutiveErrors = 0;
      return { ok: true, claimed: false };
    }

    const task = claimed.task;
    try {
      const out = await executeTaskWithFreeModels(task);
      await bridgePost({
        action: 'ack',
        workerId: WORKER_ID,
        taskId: task.taskId,
        ok: true,
        result: out.text,
        providerId: out.providerId,
        model: out.model,
        tokensUsed: out.tokens,
      });
      processedCount += 1;
      consecutiveErrors = 0;
      return { ok: true, claimed: true, taskId: task.taskId, status: 'completed' };
    } catch (execErr) {
      const msg = execErr instanceof Error ? execErr.message : String(execErr);
      await bridgePost({
        action: 'ack',
        workerId: WORKER_ID,
        taskId: task.taskId,
        ok: false,
        error: msg,
      });
      return { ok: false, claimed: true, taskId: task.taskId, error: msg };
    }
  } catch (err) {
    consecutiveErrors += 1;
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

if (process.env.OPENBOT_NO_LISTEN !== '1') {
  setInterval(() => {
    void runOneBridgeCycle();
  }, POLL_INTERVAL_MS);

  const server = http.createServer(async (req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'openbot-cloud-worker',
          workerId: WORKER_ID,
          uptimeSec: Math.floor(process.uptime()),
          lastHeartbeatAt,
          processedCount,
          consecutiveErrors,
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
      const result = await runOneBridgeCycle();
      res.writeHead(result.ok ? 200 : 500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  server.listen(PORT, () => {
    console.log(`[openbot] Worker ${WORKER_ID} listening on :${PORT} -> ${WEB_URL}/api/bridge`);
  });
}
