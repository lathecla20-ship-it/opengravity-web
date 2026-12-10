export type AgentStatus =
  | 'active'
  | 'working'
  | 'waiting'
  | 'scheduled'
  | 'paused'
  | 'completed'
  | 'error';

export interface AgentRunRecord {
  runId: string;
  startedAt: number;
  finishedAt?: number;
  status: 'ok' | 'error';
  summary: string;
  error?: string;
  providerId: string;
  model: string;
  tokensUsed?: number;
}

export interface AutonomousAgent {
  id: string;
  name: string;
  identity: string;
  objective: string;
  instructions: string;
  providerId: string;
  model: string;
  tools: string[];
  memory: string;
  schedule: string;
  frequency: 'manual' | 'hourly' | 'daily' | 'weekly' | 'monthly';
  status: AgentStatus;
  budgetUsd: number;
  spentUsd: number;
  lastRunAt?: number;
  lastReport?: string;
  history: AgentRunRecord[];
  createdAt: number;
  updatedAt: number;
}

export interface DesktopQueuedTask {
  taskId: string;
  idempotencyKey: string;
  title: string;
  commandType: 'open_project' | 'run_script' | 'file_op' | 'agent_local';
  payload: Record<string, unknown>;
  requiresApproval: boolean;
  status: 'pending' | 'claimed' | 'completed' | 'failed';
  claimedByDevice?: string;
  claimedAt?: number;
  completedAt?: number;
  result?: string;
  createdAt: number;
}

export interface SyncStateEnvelope {
  version: number;
  updatedAt: number;
  updatedByDevice: string;
  desktopLastHeartbeat?: number;
  desktopDeviceId?: string;
  sessions: unknown[];
  projects: string[];
  rules: string;
  memory: string;
  desktopQueue: DesktopQueuedTask[];
}

export interface ActivityLogEntry {
  id: string;
  timestamp: number;
  source: 'web' | 'cloud' | 'desktop' | 'telegram' | 'whatsapp' | 'cron';
  level: 'info' | 'warn' | 'error';
  message: string;
  meta?: Record<string, unknown>;
}
