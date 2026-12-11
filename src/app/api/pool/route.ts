import { NextResponse, type NextRequest } from 'next/server';
import {
  getPoolState,
  summarizePool,
  updatePoolProviderConfig,
} from '@/lib/smart-api-pool';

export async function GET() {
  const state = await getPoolState();
  return NextResponse.json({
    ok: true,
    pool: summarizePool(state),
  });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as {
    providerId?: string;
    action?: 'reset' | 'update';
    priority?: number;
    reservePct?: number;
  };
  if (!body.providerId || !body.action) {
    return NextResponse.json({ error: 'Faltan providerId y action' }, { status: 400 });
  }
  const state = await updatePoolProviderConfig({
    providerId: body.providerId,
    action: body.action,
    priority: body.priority,
    reservePct: body.reservePct,
  });
  return NextResponse.json({ ok: true, pool: summarizePool(state) });
}
