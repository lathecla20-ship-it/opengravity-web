import { NextResponse, type NextRequest } from 'next/server';
import {
  acquireTaskLock,
  appendLog,
  getSyncState,
  isCloudStoreConfigured,
  saveSyncState,
} from '@/lib/cloud-store';
import type { DesktopQueuedTask } from '@/lib/ecosystem-types';

export async function GET() {
  const state = await getSyncState();
  return NextResponse.json({
    cloudConfigured: isCloudStoreConfigured(),
    state,
  });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as {
    action?: 'sync' | 'heartbeat' | 'enqueue_desktop' | 'claim_task' | 'complete_task';
    deviceId?: string;
    baseVersion?: number;
    sessions?: unknown[];
    projects?: string[];
    rules?: string;
    memory?: string;
    task?: Partial<DesktopQueuedTask>;
    taskId?: string;
    result?: string;
    failed?: boolean;
  };

  const current = await getSyncState();
  const now = Date.now();
  const deviceId = body.deviceId || 'web';

  // Desktop heartbeat
  if (body.action === 'heartbeat') {
    current.desktopLastHeartbeat = now;
    current.desktopDeviceId = deviceId;
    await saveSyncState(current);
    const pendingTasks = current.desktopQueue.filter((t) => t.status === 'pending');
    return NextResponse.json({
      ok: true,
      serverTime: now,
      version: current.version,
      pendingDesktopTasks: pendingTasks,
    });
  }

  // Queue a local Windows task while Desktop may be offline
  if (body.action === 'enqueue_desktop' && body.task) {
    const idempotencyKey =
      body.task.idempotencyKey || `desk_${now}_${Math.random().toString(36).slice(2, 7)}`;
    if (current.desktopQueue.some((t) => t.idempotencyKey === idempotencyKey)) {
      return NextResponse.json({ ok: true, deduplicated: true, version: current.version });
    }
    const newTask: DesktopQueuedTask = {
      taskId: `dtask_${now}_${Math.random().toString(36).slice(2, 6)}`,
      idempotencyKey,
      title: body.task.title || 'Tarea local Windows',
      commandType: body.task.commandType || 'agent_local',
      payload: body.task.payload || {},
      requiresApproval: body.task.requiresApproval !== false,
      status: 'pending',
      createdAt: now,
    };
    current.desktopQueue.unshift(newTask);
    current.version += 1;
    current.updatedAt = now;
    await saveSyncState(current);
    await appendLog('cloud', 'info', `Tarea encolada para Desktop: ${newTask.title}`, {
      taskId: newTask.taskId,
    });
    return NextResponse.json({ ok: true, task: newTask, version: current.version });
  }

  // Desktop claims a queued task with distributed lock (prevents double execution on reconnect!)
  if (body.action === 'claim_task' && body.taskId) {
    const locked = await acquireTaskLock(`desktop:${body.taskId}`, 600);
    if (!locked) {
      return NextResponse.json(
        { ok: false, error: 'Tarea ya reclamada por otra instancia.' },
        { status: 409 }
      );
    }
    const task = current.desktopQueue.find((t) => t.taskId === body.taskId);
    if (!task || task.status !== 'pending') {
      return NextResponse.json({ ok: false, error: 'Tarea no disponible.' }, { status: 409 });
    }
    task.status = 'claimed';
    task.claimedByDevice = deviceId;
    task.claimedAt = now;
    current.version += 1;
    current.updatedAt = now;
    await saveSyncState(current);
    return NextResponse.json({ ok: true, task });
  }

  // Desktop reports completion
  if (body.action === 'complete_task' && body.taskId) {
    const task = current.desktopQueue.find((t) => t.taskId === body.taskId);
    if (!task) return NextResponse.json({ ok: false, error: 'Tarea no encontrada.' }, { status: 404 });
    task.status = body.failed ? 'failed' : 'completed';
    task.completedAt = now;
    task.result = body.result || '';
    current.version += 1;
    current.updatedAt = now;
    await saveSyncState(current);
    await appendLog(
      'desktop',
      body.failed ? 'error' : 'info',
      `Tarea Desktop ${task.status}: ${task.title}`,
      { taskId: task.taskId }
    );
    return NextResponse.json({ ok: true, task });
  }

  // Versioned state merge (conflict-safe)
  if (typeof body.baseVersion === 'number' && body.baseVersion < current.version) {
    return NextResponse.json(
      {
        ok: false,
        conflict: true,
        serverState: current,
        error: 'Conflicto de versión: descargá el estado más reciente antes de guardar.',
      },
      { status: 409 }
    );
  }

  const next = {
    ...current,
    version: current.version + 1,
    updatedAt: now,
    updatedByDevice: deviceId,
    sessions: Array.isArray(body.sessions) ? body.sessions : current.sessions,
    projects: Array.isArray(body.projects) ? body.projects : current.projects,
    rules: typeof body.rules === 'string' ? body.rules : current.rules,
    memory: typeof body.memory === 'string' ? body.memory : current.memory,
  };
  const persisted = await saveSyncState(next);
  return NextResponse.json({ ok: true, persistedToCloud: persisted, state: next });
}
