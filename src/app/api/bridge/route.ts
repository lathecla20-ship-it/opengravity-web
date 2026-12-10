import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/owner-auth';
import {
  ackBridgeTaskResult,
  approveBridgeTask,
  claimNextBridgeTask,
  enqueueBridgeTask,
  getBridgeState,
  getBridgeSummary,
  recordOpenBotHeartbeat,
  type AutonomyLevel,
  type BridgeTask,
} from '@/lib/cloud-bridge';
import { getUsageAnalytics, recordModelUsage } from '@/lib/usage-tracker';

async function isBridgeAuthorized(request: NextRequest): Promise<'owner' | 'worker' | null> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const auth = request.headers.get('authorization');
  if (cronSecret && auth === `Bearer ${cronSecret}`) return 'worker';

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const sessionSecret = process.env.AUTH_SESSION_SECRET?.trim() || '';
  if (token && sessionSecret && (await verifySessionToken(token, sessionSecret))) {
    return 'owner';
  }
  return null;
}

export async function GET(request: NextRequest) {
  const role = await isBridgeAuthorized(request);
  if (!role) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const [state, usage] = await Promise.all([getBridgeState(), getUsageAnalytics()]);
  return NextResponse.json({
    ok: true,
    summary: getBridgeSummary(state),
    tasks: state.tasks,
    usage,
  });
}

export async function POST(request: NextRequest) {
  const role = await isBridgeAuthorized(request);
  if (!role) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = (await request.json()) as {
    action: 'enqueue' | 'claim' | 'ack' | 'heartbeat' | 'approve' | 'cancel';
    workerId?: string;
    taskId?: string;
    idempotencyKey?: string;
    title?: string;
    instruction?: string;
    projectId?: string;
    assignedAgentId?: string;
    taskCategory?: BridgeTask['taskCategory'];
    autonomyLevel?: AutonomyLevel;
    priority?: BridgeTask['priority'];
    providerId?: string;
    model?: string;
    ok?: boolean;
    result?: string;
    error?: string;
    tokensUsed?: number;
    estimatedCostUsd?: number;
    uptimeSec?: number;
    processedCount?: number;
    version?: string;
  };

  if (body.action === 'heartbeat') {
    const state = await recordOpenBotHeartbeat({
      workerId: body.workerId || 'openbot-cloud',
      uptimeSec: body.uptimeSec,
      processedCount: body.processedCount,
      version: body.version,
    });
    return NextResponse.json({ ok: true, summary: getBridgeSummary(state) });
  }

  if (body.action === 'enqueue') {
    if (!body.title || !body.instruction) {
      return NextResponse.json({ error: 'Faltan title e instruction' }, { status: 400 });
    }
    const res = await enqueueBridgeTask({
      idempotencyKey: body.idempotencyKey,
      title: body.title,
      instruction: body.instruction,
      projectId: body.projectId || 'opengravity-os',
      assignedAgentId: body.assignedAgentId || 'spec-investigador',
      taskCategory: body.taskCategory,
      autonomyLevel: body.autonomyLevel,
      priority: body.priority,
      providerId: body.providerId,
      model: body.model,
    });
    return NextResponse.json(res, { status: res.deduplicated ? 200 : 201 });
  }

  if (body.action === 'claim') {
    const res = await claimNextBridgeTask(body.workerId || 'openbot-cloud');
    return NextResponse.json(res);
  }

  if (body.action === 'ack' && body.taskId) {
    const res = await ackBridgeTaskResult({
      taskId: body.taskId,
      workerId: body.workerId || 'openbot-cloud',
      ok: body.ok !== false,
      result: body.result,
      error: body.error,
      providerId: body.providerId,
      model: body.model,
      tokensUsed: body.tokensUsed,
      estimatedCostUsd: body.estimatedCostUsd,
    });
    if (res.ok && res.task) {
      await recordModelUsage({
        providerId: res.task.providerId || 'free-pool',
        model: res.task.model || 'auto-free-best',
        agentId: res.task.assignedAgentId,
        projectId: res.task.projectId,
        tokens: body.tokensUsed || 0,
        reportedCostUsd: body.estimatedCostUsd,
      });
    }
    return NextResponse.json(res, { status: res.ok ? 200 : 404 });
  }

  if ((body.action === 'approve' || body.action === 'cancel') && body.taskId) {
    if (role !== 'owner') {
      return NextResponse.json({ error: 'Solo el propietario puede aprobar o cancelar.' }, { status: 403 });
    }
    const res = await approveBridgeTask(body.taskId, body.action === 'approve');
    return NextResponse.json(res, { status: res.ok ? 200 : 404 });
  }

  return NextResponse.json({ error: 'Acción inválida' }, { status: 400 });
}
