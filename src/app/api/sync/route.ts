import { NextResponse, type NextRequest } from 'next/server';

const SYNC_KEY = 'opengravity:sync:v1';

export async function GET() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    return NextResponse.json({ synced: false, state: null });
  }
  try {
    const res = await fetch(`${url}/get/${encodeURIComponent(SYNC_KEY)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    const data = (await res.json()) as { result?: string | null };
    return NextResponse.json({
      synced: true,
      state: data.result ? JSON.parse(data.result) : null,
    });
  } catch {
    return NextResponse.json({ synced: false, state: null });
  }
}

export async function POST(request: NextRequest) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  const body = await request.json();
  if (!url || !token) {
    return NextResponse.json({ synced: false, note: 'Sin Redis configurado; guardado local.' });
  }
  await fetch(`${url}/set/${encodeURIComponent(SYNC_KEY)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(JSON.stringify({ ...body, updatedAt: Date.now() })),
  });
  return NextResponse.json({ synced: true, updatedAt: Date.now() });
}
