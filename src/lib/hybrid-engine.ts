import crypto from 'node:crypto';
import { storeGet, storeSet } from './cloud-store';

export type HybridExecutor = 'opengravity-web' | 'linux-worker' | 'desktop-agent';
export type HybridJobStatus =
  | 'queued'
  | 'awaiting_approval'
  | 'running'
  | 'completed'
  | 'failed'
  | 'canceled';

export interface HybridJob {
  id: string;
  title: string;
  executor: HybridExecutor;
  category: 'dev' | 'multimedia' | 'deploy' | 'automation' | 'system';
  command?: string;
  prompt: string;
  status: HybridJobStatus;
  requiresApproval: boolean;
  approved: boolean;
  workerId?: string;
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  finishedAt?: number;
  stdout?: string;
  stderr?: string;
  exitCode?: number | null;
  error?: string;
}

export interface HybridWorkerNode {
  id: string;
  name: string;
  platform: string;
  capabilities: string[];
  lastHeartbeatAt: number;
  status: 'online' | 'offline';
}

interface HybridStoreState {
  version: number;
  updatedAt: number;
  jobs: HybridJob[];
  workers: Record<string, HybridWorkerNode>;
}

const HYBRID_KEY = 'og:hybrid-engine:v1';

const DESTRUCTIVE_PATTERNS = [
  /\brm\s+-rf\s+\/(\s|$)/i,
  /\bmkfs\b/i,
  /\bdd\s+if=/i,
  /\bshutdown\b|\breboot\b/i,
  /\bDROP\s+DATABASE\b|\bDROP\s+TABLE\b/i,
  /\bgit\s+push\s+--force\b/i,
];

export function isDestructiveCommand(text: string): boolean {
  return DESTRUCTIVE_PATTERNS.some((rx) => rx.test(text));
}

export interface HybridRouteDecision {
  executor: HybridExecutor;
  category: HybridJob['category'];
  reason: string;
  suggestedTools: string[];
  requiresApproval: boolean;
}

export function classifyHybridExecution(prompt: string): HybridRouteDecision {
  const p = (prompt || '').toLowerCase();
  const destructive = isDestructiveCommand(p);

  if (/\b(ffmpeg|moviepy|auto-editor|whisper|subt[ií]tul|editar\s+v[ií]deo|renderizar|convertir\s+video|mp4|mkv)\b/i.test(p)) {
    return {
      executor: 'linux-worker',
      category: 'multimedia',
      reason: 'Procesamiento multimedia pesado (FFmpeg / audio / video) requiere Worker Linux.',
      suggestedTools: ['ffmpeg', 'faster-whisper', 'python3'],
      requiresApproval: destructive,
    };
  }

  if (/\b(docker|dockerfile|compose|npm\s+build|npm\s+install|pip\s+install|playwright|puppeteer|compilar|\.exe|electron-builder|git\s+clone)\b/i.test(p)) {
    return {
      executor: 'linux-worker',
      category: 'dev',
      reason: 'Compilación, instalación de paquetes o contenedores requiere Worker Linux persistente.',
      suggestedTools: ['bash', 'git', 'node', 'npm', 'python3', 'docker'],
      requiresApproval: destructive,
    };
  }

  if (/\b(mi\s+compu|mi\s+pc|windows|carpeta\s+descargas|escritorio|abrir\s+programa|archivo\s+local|d:\\|c:\\)\b/i.test(p)) {
    return {
      executor: 'desktop-agent',
      category: 'system',
      reason: 'Acceso a archivos o programas locales de Windows requiere OpenGravity Desktop (.exe).',
      suggestedTools: ['desktop-fs', 'desktop-shell'],
      requiresApproval: true,
    };
  }

  return {
    executor: 'opengravity-web',
    category: 'dev',
    reason: 'Ejecución directa en OpenGravity Web (LLM multimodelo, lectura web/GitHub, memoria persistente y despliegue Vercel).',
    suggestedTools: ['smart-api-pool', 'github-reader', 'web-reader', 'vercel-deploy', 'memory'],
    requiresApproval: destructive,
  };
}

export async function getHybridState(): Promise<HybridStoreState> {
  const state = await storeGet<HybridStoreState>(HYBRID_KEY, {
    version: 1,
    updatedAt: Date.now(),
    jobs: [],
    workers: {},
  });

  const now = Date.now();
  for (const w of Object.values(state.workers)) {
    w.status = now - w.lastHeartbeatAt < 90_000 ? 'online' : 'offline';
  }
  return state;
}

export async function enqueueHybridJob(params: {
  title: string;
  prompt: string;
  executor?: HybridExecutor;
  category?: HybridJob['category'];
  command?: string;
  approved?: boolean;
}): Promise<HybridJob> {
  const state = await getHybridState();
  const route = classifyHybridExecution(`${params.prompt} ${params.command || ''}`);
  const requiresApproval = route.requiresApproval || isDestructiveCommand(params.command || '');
  const now = Date.now();

  const job: HybridJob = {
    id: `job_${crypto.randomBytes(6).toString('hex')}`,
    title: params.title.slice(0, 100),
    executor: params.executor || route.executor,
    category: params.category || route.category,
    command: params.command,
    prompt: params.prompt.slice(0, 2000),
    status: requiresApproval && !params.approved ? 'awaiting_approval' : 'queued',
    requiresApproval,
    approved: Boolean(params.approved) || !requiresApproval,
    createdAt: now,
    updatedAt: now,
  };

  state.jobs.unshift(job);
  state.jobs = state.jobs.slice(0, 100);
  state.updatedAt = now;
  await storeSet(HYBRID_KEY, state);
  return job;
}

export async function registerWorkerHeartbeat(params: {
  id: string;
  name: string;
  platform: string;
  capabilities: string[];
}): Promise<HybridWorkerNode> {
  const state = await getHybridState();
  const now = Date.now();
  const node: HybridWorkerNode = {
    id: params.id,
    name: params.name,
    platform: params.platform,
    capabilities: params.capabilities,
    lastHeartbeatAt: now,
    status: 'online',
  };
  state.workers[params.id] = node;
  state.updatedAt = now;
  await storeSet(HYBRID_KEY, state);
  return node;
}

export async function claimNextQueuedJob(workerId: string): Promise<HybridJob | null> {
  const state = await getHybridState();
  const next = state.jobs.find(
    (j) => j.executor === 'linux-worker' && j.status === 'queued' && j.approved
  );
  if (!next) return null;

  const now = Date.now();
  next.status = 'running';
  next.workerId = workerId;
  next.startedAt = now;
  next.updatedAt = now;
  state.updatedAt = now;
  await storeSet(HYBRID_KEY, state);
  return next;
}

export async function updateHybridJob(params: {
  jobId: string;
  status?: HybridJobStatus;
  approved?: boolean;
  stdout?: string;
  stderr?: string;
  exitCode?: number | null;
  error?: string;
}): Promise<HybridJob | null> {
  const state = await getHybridState();
  const job = state.jobs.find((j) => j.id === params.jobId);
  if (!job) return null;

  const now = Date.now();
  if (typeof params.approved === 'boolean') {
    job.approved = params.approved;
    if (params.approved && job.status === 'awaiting_approval') {
      job.status = 'queued';
    }
  }
  if (params.status) job.status = params.status;
  if (typeof params.stdout === 'string') job.stdout = params.stdout.slice(-8000);
  if (typeof params.stderr === 'string') job.stderr = params.stderr.slice(-4000);
  if (params.exitCode !== undefined) job.exitCode = params.exitCode;
  if (typeof params.error === 'string') job.error = params.error.slice(0, 500);
  if (job.status === 'completed' || job.status === 'failed' || job.status === 'canceled') {
    job.finishedAt = now;
  }
  job.updatedAt = now;
  state.updatedAt = now;
  await storeSet(HYBRID_KEY, state);
  return job;
}
