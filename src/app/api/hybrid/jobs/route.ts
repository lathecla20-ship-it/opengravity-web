import { NextResponse, type NextRequest } from 'next/server';
import {
  claimNextQueuedJob,
  enqueueHybridJob,
  getHybridState,
  registerWorkerHeartbeat,
  updateHybridJob,
  type HybridExecutor,
  type HybridJobStatus,
} from '@/lib/hybrid-engine';

function isWorkerAuthorized(request: NextRequest): boolean {
  const expected = process.env.WORKER_SECRET?.trim() || process.env.CRON_SECRET?.trim() || '';
  if (!expected) return false;
  const auth = request.headers.get('authorization') || '';
  return auth === `Bearer ${expected}`;
}

export async function GET() {
  const state = await getHybridState();
  const workers = Object.values(state.workers);
  return NextResponse.json({
    ok: true,
    onlineWorkers: workers.filter((w) => w.status === 'online').length,
    workers,
    jobs: state.jobs,
    updatedAt: state.updatedAt,
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      action?: 'enqueue' | 'heartbeat' | 'claim';
      title?: string;
      prompt?: string;
      executor?: HybridExecutor;
      command?: string;
      approved?: boolean;
      workerId?: string;
      workerName?: string;
      platform?: string;
      capabilities?: string[];
    };

    if (body.action === 'heartbeat' || body.action === 'claim') {
      if (!isWorkerAuthorized(request)) {
        return NextResponse.json({ error: 'Unauthorized worker' }, { status: 401 });
      }
      const workerId = body.workerId?.trim() || 'linux-worker-1';
      await registerWorkerHeartbeat({
        id: workerId,
        name: body.workerName || workerId,
        platform: body.platform || 'linux',
        capabilities: Array.isArray(body.capabilities) ? body.capabilities : ['bash', 'git', 'node'],
      });
      if (body.action === 'claim') {
        const job = await claimNextQueuedJob(workerId);
        return NextResponse.json({ ok: true, job });
      }
      return NextResponse.json({ ok: true, workerId });
    }

    if (!body.prompt?.trim()) {
      return NextResponse.json({ error: 'Falta prompt para crear la tarea híbrida.' }, { status: 400 });
    }

    const job = await enqueueHybridJob({
      title: body.title?.trim() || body.prompt.trim().slice(0, 60),
      prompt: body.prompt.trim(),
      executor: body.executor,
      command: body.command,
      approved: body.approved,
    });
    return NextResponse.json({ ok: true, job });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error en /api/hybrid/jobs' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      jobId?: string;
      status?: HybridJobStatus;
      approved?: boolean;
      stdout?: string;
      stderr?: string;
      exitCode?: number | null;
      error?: string;
    };

    if (!body.jobId) {
      return NextResponse.json({ error: 'Falta jobId' }, { status: 400 });
    }

    // Worker status reports require WORKER_SECRET; owner approval can update approved flag
    if (body.status && body.status !== 'canceled' && !isWorkerAuthorized(request)) {
      return NextResponse.json({ error: 'Unauthorized worker update' }, { status: 401 });
    }

    const job = await updateHybridJob({
      jobId: body.jobId,
      status: body.status,
      approved: body.approved,
      stdout: body.stdout,
      stderr: body.stderr,
      exitCode: body.exitCode,
      error: body.error,
    });
    if (!job) {
      return NextResponse.json({ error: 'Job no encontrado' }, { status: 404 });
    }
    return NextResponse.json({ ok: true, job });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error actualizando job' },
      { status: 500 }
    );
  }
}
