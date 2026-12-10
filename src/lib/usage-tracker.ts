import { storeGet, storeSet } from './cloud-store';

export interface UsageRecord {
  id: string;
  timestamp: number;
  providerId: string;
  model: string;
  agentId: string;
  projectId: string;
  tokens: number;
  estimatedCostUsd: number;
  isFreeTier: boolean;
  costSource: 'free_tier' | 'api_reported' | 'estimated';
}

const USAGE_KEY = 'og:usage:v1';

const FREE_PROVIDER_IDS = new Set([
  'free-pool',
  'gemini',
  'nvidia-nim',
  'groq',
  'cerebras',
  'cloudflare-ai',
  'ollama',
]);

export async function recordModelUsage(input: {
  providerId: string;
  model: string;
  agentId?: string;
  projectId?: string;
  tokens?: number;
  reportedCostUsd?: number;
}): Promise<void> {
  const list = await storeGet<UsageRecord[]>(USAGE_KEY, []);
  const isFree =
    FREE_PROVIDER_IDS.has(input.providerId) || input.model.endsWith(':free');
  const tokens = Math.max(0, Number(input.tokens) || 0);
  const estimatedCostUsd =
    typeof input.reportedCostUsd === 'number'
      ? input.reportedCostUsd
      : isFree
        ? 0
        : Number(((tokens / 1_000_000) * 1.5).toFixed(6));

  list.unshift({
    id: `usg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    providerId: input.providerId,
    model: input.model,
    agentId: input.agentId || 'web-chat',
    projectId: input.projectId || 'opengravity-os',
    tokens,
    estimatedCostUsd,
    isFreeTier: isFree,
    costSource:
      typeof input.reportedCostUsd === 'number'
        ? 'api_reported'
        : isFree
          ? 'free_tier'
          : 'estimated',
  });
  await storeSet(USAGE_KEY, list.slice(0, 500));
}

export async function getUsageAnalytics() {
  const records = await storeGet<UsageRecord[]>(USAGE_KEY, []);
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const monthMs = 30 * dayMs;

  const byModel: Record<string, { calls: number; tokens: number; costUsd: number }> = {};
  const byAgent: Record<string, { calls: number; tokens: number; costUsd: number }> = {};
  const byProject: Record<string, { calls: number; tokens: number; costUsd: number }> = {};

  let dailyTokens = 0;
  let dailyCostUsd = 0;
  let monthlyTokens = 0;
  let monthlyCostUsd = 0;

  for (const r of records) {
    const modelKey = `${r.providerId}/${r.model}`;
    byModel[modelKey] = byModel[modelKey] || { calls: 0, tokens: 0, costUsd: 0 };
    byModel[modelKey].calls += 1;
    byModel[modelKey].tokens += r.tokens;
    byModel[modelKey].costUsd += r.estimatedCostUsd;

    byAgent[r.agentId] = byAgent[r.agentId] || { calls: 0, tokens: 0, costUsd: 0 };
    byAgent[r.agentId].calls += 1;
    byAgent[r.agentId].tokens += r.tokens;
    byAgent[r.agentId].costUsd += r.estimatedCostUsd;

    byProject[r.projectId] = byProject[r.projectId] || { calls: 0, tokens: 0, costUsd: 0 };
    byProject[r.projectId].calls += 1;
    byProject[r.projectId].tokens += r.tokens;
    byProject[r.projectId].costUsd += r.estimatedCostUsd;

    if (now - r.timestamp <= dayMs) {
      dailyTokens += r.tokens;
      dailyCostUsd += r.estimatedCostUsd;
    }
    if (now - r.timestamp <= monthMs) {
      monthlyTokens += r.tokens;
      monthlyCostUsd += r.estimatedCostUsd;
    }
  }

  return {
    totalCalls: records.length,
    dailyTokens,
    dailyCostUsd: Number(dailyCostUsd.toFixed(6)),
    monthlyTokens,
    monthlyCostUsd: Number(monthlyCostUsd.toFixed(6)),
    byModel,
    byAgent,
    byProject,
    recent: records.slice(0, 20),
  };
}
