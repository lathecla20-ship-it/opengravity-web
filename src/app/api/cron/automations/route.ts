import { NextResponse, type NextRequest } from 'next/server';
import { listAgents } from '@/lib/cloud-store';
import { executeAutonomousAgent } from '@/lib/agent-runner';

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get('authorization');
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const agents = await listAgents();
  const runnable = agents.filter((a) => a.status === 'scheduled' || a.status === 'active');

  const results: Array<{ id: string; name: string; ok: boolean; error?: string }> = [];
  for (const agent of runnable) {
    const res = await executeAutonomousAgent(agent.id, 'cron');
    results.push({ id: agent.id, name: agent.name, ok: res.ok, error: res.error });
  }

  return NextResponse.json({
    ok: true,
    ran: results.length,
    results,
  });
}
