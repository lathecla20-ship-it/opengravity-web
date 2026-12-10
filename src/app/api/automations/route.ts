import { NextResponse, type NextRequest } from 'next/server';

export interface AutomationTask {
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

async function kvGet<T>(key: string, fallback: T): Promise<T> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return fallback;
  try {
    const res = await fetch(`${url}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    const data = (await res.json()) as { result?: string | null };
    return data.result ? (JSON.parse(data.result) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function kvSet(key: string, value: unknown): Promise<boolean> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return false;
  try {
    const res = await fetch(`${url}/set/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(JSON.stringify(value)),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const TASKS_KEY = 'opengravity:automations:v1';

export async function GET() {
  const tasks = await kvGet<AutomationTask[]>(TASKS_KEY, []);
  return NextResponse.json({
    tasks,
    cloudStorageConfigured: Boolean(
      process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ),
  });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as { tasks?: AutomationTask[]; task?: AutomationTask };
  if (Array.isArray(body.tasks)) {
    const saved = await kvSet(TASKS_KEY, body.tasks);
    return NextResponse.json({ ok: true, savedToCloud: saved, tasks: body.tasks });
  }
  if (body.task) {
    const existing = await kvGet<AutomationTask[]>(TASKS_KEY, []);
    const idx = existing.findIndex((t) => t.id === body.task!.id);
    if (idx >= 0) existing[idx] = body.task;
    else existing.unshift(body.task);
    const saved = await kvSet(TASKS_KEY, existing);
    return NextResponse.json({ ok: true, savedToCloud: saved, tasks: existing });
  }
  return NextResponse.json({ error: 'Payload inválido' }, { status: 400 });
}
