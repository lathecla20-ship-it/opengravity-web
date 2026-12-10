import { NextResponse, type NextRequest } from 'next/server';
import { appendLog, listAgents, saveAgents } from '@/lib/cloud-store';
import { executeAutonomousAgent } from '@/lib/agent-runner';
import { ensureEcosystemBootstrapped } from '@/lib/ecosystem-os';
import type { AutonomousAgent } from '@/lib/ecosystem-types';

export async function GET() {
  const { agents } = await ensureEcosystemBootstrapped();
  return NextResponse.json({ agents });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as Partial<AutonomousAgent> & {
    action?: 'run';
    agentId?: string;
    prompt?: string;
  };

  if (body.action === 'run' && body.agentId) {
    const result = await executeAutonomousAgent(body.agentId, 'web', body.prompt);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  const now = Date.now();
  const agent: AutonomousAgent = {
    id: body.id || `agt_${now}_${Math.random().toString(36).slice(2, 6)}`,
    name: (body.name || 'Nuevo Agente').trim(),
    identity: (body.identity || 'Especialista autónomo de OpenGravity').trim(),
    objective: (body.objective || '').trim(),
    instructions: (body.instructions || '').trim(),
    providerId: body.providerId || 'gemini',
    model: body.model || 'gemini-2.5-flash',
    tools: Array.isArray(body.tools) ? body.tools : ['research', 'report'],
    memory: body.memory || '',
    schedule: body.schedule || '0 12 * * *',
    frequency: body.frequency || 'daily',
    status: body.status || 'scheduled',
    budgetUsd: Number(body.budgetUsd) || 5,
    spentUsd: Number(body.spentUsd) || 0,
    history: [],
    createdAt: now,
    updatedAt: now,
  };

  const agents = await listAgents();
  agents.unshift(agent);
  await saveAgents(agents);
  await appendLog('web', 'info', `Agente autónomo creado: ${agent.name}`, { agentId: agent.id });
  return NextResponse.json({ ok: true, agent }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const body = (await request.json()) as Partial<AutonomousAgent> & { id: string };
  if (!body.id) return NextResponse.json({ error: 'Falta id' }, { status: 400 });

  const agents = await listAgents();
  const idx = agents.findIndex((a) => a.id === body.id);
  if (idx < 0) return NextResponse.json({ error: 'Agente no encontrado' }, { status: 404 });

  agents[idx] = { ...agents[idx], ...body, id: agents[idx].id, updatedAt: Date.now() };
  await saveAgents(agents);
  return NextResponse.json({ ok: true, agent: agents[idx] });
}

export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Falta id' }, { status: 400 });
  const agents = (await listAgents()).filter((a) => a.id !== id);
  await saveAgents(agents);
  await appendLog('web', 'info', `Agente eliminado: ${id}`);
  return NextResponse.json({ ok: true });
}
