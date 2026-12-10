import { acquireTaskLock, appendLog, isCloudStoreConfigured, storeGet, storeSet } from './cloud-store';

export type AutonomyLevel = 1 | 2 | 3;

export type BridgeTaskStatus =
  | 'pending'
  | 'awaiting_approval'
  | 'claimed'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface BridgeTask {
  taskId: string;
  idempotencyKey: string;
  title: string;
  instruction: string;
  projectId: string;
  assignedAgentId: string;
  assignedBy: string;
  taskCategory: 'coding' | 'research' | 'reasoning' | 'writing' | 'automation' | 'analysis';
  autonomyLevel: AutonomyLevel;
  requiresApproval: boolean;
  approvedAt?: number;
  status: BridgeTaskStatus;
  priority: 'critical' | 'high' | 'normal' | 'low';
  providerId?: string;
  model?: string;
  workerId?: string;
  retries: number;
  maxRetries: number;
  createdAt: number;
  claimedAt?: number;
  completedAt?: number;
  result?: string;
  error?: string;
  tokensUsed?: number;
  estimatedCostUsd?: number;
}

export interface OpenBotHeartbeat {
  workerId: string;
  lastSeenAt: number;
  status: 'online' | 'busy' | 'idle';
  uptimeSec: number;
  processedCount: number;
  version: string;
}

export interface BridgeState {
  version: number;
  updatedAt: number;
  lastSyncAt: number;
  openBot: OpenBotHeartbeat | null;
  tasks: BridgeTask[];
}

const BRIDGE_KEY = 'og:bridge:v1';

export async function getBridgeState(): Promise<BridgeState> {
  return storeGet<BridgeState>(BRIDGE_KEY, {
    version: 1,
    updatedAt: 0,
    lastSyncAt: 0,
    openBot: null,
    tasks: [],
  });
}

export async function saveBridgeState(state: BridgeState): Promise<boolean> {
  state.version += 1;
  state.updatedAt = Date.now();
  return storeSet(BRIDGE_KEY, state);
}

export async function enqueueBridgeTask(input: {
  idempotencyKey?: string;
  title: string;
  instruction: string;
  projectId: string;
  assignedAgentId: string;
  assignedBy?: string;
  taskCategory?: BridgeTask['taskCategory'];
  autonomyLevel?: AutonomyLevel;
  priority?: BridgeTask['priority'];
  providerId?: string;
  model?: string;
}): Promise<{ ok: boolean; deduplicated: boolean; task: BridgeTask }> {
  const state = await getBridgeState();
  const now = Date.now();
  const idempotencyKey =
    input.idempotencyKey?.trim() ||
    `task_${input.projectId}_${input.assignedAgentId}_${now}_${Math.random().toString(36).slice(2, 6)}`;

  const existing = state.tasks.find((t) => t.idempotencyKey === idempotencyKey);
  if (existing) {
    return { ok: true, deduplicated: true, task: existing };
  }

  const autonomyLevel: AutonomyLevel = input.autonomyLevel ?? 1;
  const requiresApproval = autonomyLevel >= 2;
  const task: BridgeTask = {
    taskId: `bt_${now}_${Math.random().toString(36).slice(2, 7)}`,
    idempotencyKey,
    title: input.title.trim(),
    instruction: input.instruction.trim(),
    projectId: input.projectId,
    assignedAgentId: input.assignedAgentId,
    assignedBy: input.assignedBy || 'jarvis',
    taskCategory: input.taskCategory || 'research',
    autonomyLevel,
    requiresApproval,
    status: requiresApproval ? 'awaiting_approval' : 'pending',
    priority: input.priority || 'normal',
    providerId: input.providerId,
    model: input.model,
    retries: 0,
    maxRetries: 3,
    createdAt: now,
  };

  state.tasks.unshift(task);
  state.tasks = state.tasks.slice(0, 200);
  state.lastSyncAt = now;
  await saveBridgeState(state);
  await appendLog('cloud', 'info', `Cloud Bridge encoló tarea "${task.title}" (${task.status})`, {
    taskId: task.taskId,
    projectId: task.projectId,
    assignedAgentId: task.assignedAgentId,
  });

  return { ok: true, deduplicated: false, task };
}

export async function claimNextBridgeTask(
  workerId: string
): Promise<{ ok: boolean; task: BridgeTask | null }> {
  const state = await getBridgeState();
  const priorityOrder: Record<BridgeTask['priority'], number> = {
    critical: 0,
    high: 1,
    normal: 2,
    low: 3,
  };

  const candidates = state.tasks
    .filter((t) => t.status === 'pending')
    .sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority] || a.createdAt - b.createdAt);

  for (const candidate of candidates) {
    const locked = await acquireTaskLock(`bridge:${candidate.taskId}`, 300);
    if (!locked) continue;
    candidate.status = 'running';
    candidate.workerId = workerId;
    candidate.claimedAt = Date.now();
    state.lastSyncAt = Date.now();
    await saveBridgeState(state);
    await appendLog('cloud', 'info', `OpenBot (${workerId}) reclamó tarea "${candidate.title}"`, {
      taskId: candidate.taskId,
    });
    return { ok: true, task: candidate };
  }

  return { ok: true, task: null };
}

export async function ackBridgeTaskResult(params: {
  taskId: string;
  workerId: string;
  ok: boolean;
  result?: string;
  error?: string;
  providerId?: string;
  model?: string;
  tokensUsed?: number;
  estimatedCostUsd?: number;
}): Promise<{ ok: boolean; task?: BridgeTask; error?: string }> {
  const state = await getBridgeState();
  const task = state.tasks.find((t) => t.taskId === params.taskId);
  if (!task) return { ok: false, error: 'Tarea no encontrada.' };

  const now = Date.now();
  if (params.ok) {
    task.status = 'completed';
    task.completedAt = now;
    task.result = (params.result || '').slice(0, 8000);
    task.error = undefined;
  } else {
    task.retries += 1;
    task.error = params.error || 'Error en ejecución OpenBot';
    if (task.retries < task.maxRetries) {
      task.status = 'pending';
    } else {
      task.status = 'failed';
      task.completedAt = now;
    }
  }

  if (params.providerId) task.providerId = params.providerId;
  if (params.model) task.model = params.model;
  if (typeof params.tokensUsed === 'number') task.tokensUsed = params.tokensUsed;
  if (typeof params.estimatedCostUsd === 'number') task.estimatedCostUsd = params.estimatedCostUsd;

  state.lastSyncAt = now;
  await saveBridgeState(state);
  await appendLog(
    'cloud',
    params.ok ? 'info' : 'error',
    params.ok
      ? `OpenBot completó "${task.title}" (${task.providerId || 'auto'}/${task.model || 'auto'})`
      : `OpenBot falló en "${task.title}" (intento ${task.retries}/${task.maxRetries}): ${task.error}`,
    { taskId: task.taskId, workerId: params.workerId }
  );

  return { ok: true, task };
}

export async function approveBridgeTask(
  taskId: string,
  approved: boolean
): Promise<{ ok: boolean; task?: BridgeTask; error?: string }> {
  const state = await getBridgeState();
  const task = state.tasks.find((t) => t.taskId === taskId);
  if (!task) return { ok: false, error: 'Tarea no encontrada.' };
  if (approved) {
    task.status = 'pending';
    task.approvedAt = Date.now();
  } else {
    task.status = 'cancelled';
    task.completedAt = Date.now();
  }
  await saveBridgeState(state);
  await appendLog('web', 'info', `Tarea "${task.title}" ${approved ? 'aprobada' : 'cancelada'} por propietario.`);
  return { ok: true, task };
}

export async function recordOpenBotHeartbeat(hb: {
  workerId: string;
  status?: OpenBotHeartbeat['status'];
  uptimeSec?: number;
  processedCount?: number;
  version?: string;
}): Promise<BridgeState> {
  const state = await getBridgeState();
  const now = Date.now();
  state.openBot = {
    workerId: hb.workerId,
    lastSeenAt: now,
    status: hb.status || 'online',
    uptimeSec: hb.uptimeSec || 0,
    processedCount: hb.processedCount || 0,
    version: hb.version || '1.0.0',
  };
  state.lastSyncAt = now;
  await saveBridgeState(state);
  return state;
}

export function getBridgeSummary(state: BridgeState) {
  const now = Date.now();
  const openBotOnline = Boolean(state.openBot && now - state.openBot.lastSeenAt < 180_000);
  return {
    cloudStoreConfigured: isCloudStoreConfigured(),
    bridgeVersion: state.version,
    lastSyncAt: state.lastSyncAt || null,
    openBot: {
      status: !state.openBot ? 'not_connected' : openBotOnline ? 'online' : 'offline',
      workerId: state.openBot?.workerId || null,
      lastSeenAt: state.openBot?.lastSeenAt || null,
      uptimeSec: state.openBot?.uptimeSec || 0,
      processedCount: state.openBot?.processedCount || 0,
    },
    counts: {
      total: state.tasks.length,
      pending: state.tasks.filter((t) => t.status === 'pending').length,
      awaitingApproval: state.tasks.filter((t) => t.status === 'awaiting_approval').length,
      running: state.tasks.filter((t) => t.status === 'running' || t.status === 'claimed').length,
      completed: state.tasks.filter((t) => t.status === 'completed').length,
      failed: state.tasks.filter((t) => t.status === 'failed').length,
    },
  };
}
