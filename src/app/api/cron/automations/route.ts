import { NextResponse, type NextRequest } from 'next/server';

interface AutomationTask {
  id: string;
  name: string;
  prompt: string;
  schedule: string;
  providerId?: string;
  model?: string;
  enabled: boolean;
  lastRunAt?: number;
  lastResult?: string;
}

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get('authorization');
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    return NextResponse.json({
      ok: true,
      ran: 0,
      note: 'Configurá UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN en Vercel para ejecutar automatizaciones 24/7 en segundo plano.',
    });
  }

  const getRes = await fetch(`${url}/get/${encodeURIComponent('opengravity:automations:v1')}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  const raw = (await getRes.json()) as { result?: string | null };
  const tasks: AutomationTask[] = raw.result ? JSON.parse(raw.result) : [];

  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  let ran = 0;

  for (const task of tasks) {
    if (!task.enabled || !apiKey) continue;
    try {
      const model = task.model || 'gemini-2.5-flash';
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: task.prompt }] }],
          }),
        }
      );
      const data = await res.json();
      const text =
        data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('') ||
        'Sin respuesta';
      task.lastRunAt = Date.now();
      task.lastResult = text.slice(0, 2000);
      ran += 1;
    } catch (err) {
      task.lastRunAt = Date.now();
      task.lastResult = `Error: ${err instanceof Error ? err.message : 'desconocido'}`;
    }
  }

  await fetch(`${url}/set/${encodeURIComponent('opengravity:automations:v1')}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(JSON.stringify(tasks)),
  });

  return NextResponse.json({ ok: true, ran, total: tasks.length });
}
