import { NextResponse, type NextRequest } from 'next/server';
import { ensureEcosystemBootstrapped, jarvisDelegateObjective } from '@/lib/ecosystem-os';
import { ackBridgeTaskResult, claimNextBridgeTask, type AutonomyLevel, type BridgeTask } from '@/lib/cloud-bridge';
import { runProviderCompletion } from '@/lib/agent-runner';
import { recordModelUsage } from '@/lib/usage-tracker';

export async function GET() {
  const { projects, agents } = await ensureEcosystemBootstrapped();
  return NextResponse.json({
    ok: true,
    director: agents.find((a) => a.id === 'jarvis') || null,
    totalAgents: agents.length,
    totalProjects: projects.length,
  });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as {
    objective?: string;
    projectId?: string;
    autonomyLevel?: AutonomyLevel;
    priority?: BridgeTask['priority'];
    idempotencyKey?: string;
    executeNow?: boolean;
  };

  if (!body.objective?.trim()) {
    return NextResponse.json({ error: 'Falta objective para Jarvis.' }, { status: 400 });
  }

  const delegation = await jarvisDelegateObjective({
    objective: body.objective.trim(),
    projectId: body.projectId,
    autonomyLevel: body.autonomyLevel,
    priority: body.priority,
    idempotencyKey: body.idempotencyKey,
  });

  // Si el usuario pidió ejecución inmediata y la tarea es Nivel 1 (autónoma), ejecutar un ciclo en Cloud Bridge
  if (body.executeNow && delegation.task.status === 'pending') {
    const claimed = await claimNextBridgeTask('openbot-inline-cloud');
    if (claimed.task && claimed.task.taskId === delegation.task.taskId) {
      const comp = await runProviderCompletion({
        providerId: 'gemini',
        model: 'gemini-2.5-flash',
        systemPrompt: `Sos el agente especialista ${claimed.task.assignedAgentId} ejecutando una tarea delegada por Jarvis para el proyecto ${claimed.task.projectId}. Respondé en español concreto y verificable.`,
        userPrompt: claimed.task.instruction,
      });
      const ack = await ackBridgeTaskResult({
        taskId: claimed.task.taskId,
        workerId: 'openbot-inline-cloud',
        ok: comp.ok,
        result: comp.text,
        error: comp.error,
        providerId: 'gemini',
        model: 'gemini-2.5-flash',
      });
      await recordModelUsage({
        providerId: 'gemini',
        model: 'gemini-2.5-flash',
        agentId: claimed.task.assignedAgentId,
        projectId: claimed.task.projectId,
      });
      return NextResponse.json({ ...delegation, executed: true, task: ack.task });
    }
  }

  return NextResponse.json({ ...delegation, executed: false }, { status: 201 });
}
