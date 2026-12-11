import crypto from 'node:crypto';
import { findCatalogProvider, PROVIDER_CATALOG } from './providers';
import { getVaultSecrets, storeGet, storeSet } from './cloud-store';

export type TaskCategory =
  | 'coding'
  | 'research'
  | 'writing'
  | 'complex_analysis'
  | 'simple'
  | 'bulk';

export type PoolProviderStatus =
  | 'available'
  | 'cooldown'
  | 'exhausted'
  | 'circuit_open'
  | 'unconfigured';

export interface ProviderQuotaRecord {
  providerId: string;
  label: string;
  models: string[];
  tokensUsed: number;
  tokensRemaining: number | null;
  limitDaily: number | null;
  limitWeekly: number | null;
  limitMonthly: number | null;
  limitSource: 'reported' | 'estimated';
  resetAt: number | null;
  requestsCount: number;
  errorsCount: number;
  consecutiveFailures: number;
  avgLatencyMs: number;
  lastError: string | null;
  lastUsedAt: number | null;
  status: PoolProviderStatus;
  priority: number; // 1 = highest
  reservePct: number; // % reserved for complex_analysis / coding
}

interface PoolStoreState {
  version: number;
  updatedAt: number;
  cacheHits: number;
  providers: Record<string, ProviderQuotaRecord>;
}

const POOL_KEY = 'og:smart-pool:v1';

const POOL_CANDIDATE_IDS = [
  'gemini',
  'nvidia-nim',
  'groq',
  'openrouter',
  'opencode-zen',
  'cerebras',
  'zai',
  'cloudflare-ai',
  'minimax',
  'xiaomi-mimo',
];

const TASK_MODEL_PREFERENCES: Record<string, Record<TaskCategory, string>> = {
  gemini: {
    coding: 'gemini-2.5-pro',
    complex_analysis: 'gemini-2.5-pro',
    research: 'gemini-2.5-flash',
    writing: 'gemini-2.5-flash',
    simple: 'gemini-2.0-flash',
    bulk: 'gemini-2.0-flash-lite',
  },
  'nvidia-nim': {
    coding: 'qwen/qwen2.5-coder-32b-instruct',
    complex_analysis: 'deepseek-ai/deepseek-r1',
    research: 'deepseek-ai/deepseek-r1',
    writing: 'meta/llama-3.3-70b-instruct',
    simple: 'meta/llama-3.3-70b-instruct',
    bulk: 'meta/llama-3.3-70b-instruct',
  },
  groq: {
    coding: 'llama-3.3-70b-versatile',
    complex_analysis: 'llama-3.3-70b-versatile',
    research: 'llama-3.3-70b-versatile',
    writing: 'llama-3.3-70b-versatile',
    simple: 'llama-3.1-8b-instant',
    bulk: 'llama-3.1-8b-instant',
  },
  openrouter: {
    coding: 'qwen/qwen-2.5-coder-32b-instruct:free',
    complex_analysis: 'deepseek/deepseek-r1:free',
    research: 'meta-llama/llama-3.3-70b-instruct:free',
    writing: 'meta-llama/llama-3.3-70b-instruct:free',
    simple: 'meta-llama/llama-3.3-70b-instruct:free',
    bulk: 'meta-llama/llama-3.3-70b-instruct:free',
  },
  'opencode-zen': {
    coding: 'minimax-m2.5-free',
    complex_analysis: 'deepseek-v4.1-flash-free',
    research: 'trinity-large-preview-free',
    writing: 'trinity-large-preview-free',
    simple: 'deepseek-v4.1-flash-free',
    bulk: 'deepseek-v4.1-flash-free',
  },
  cerebras: {
    coding: 'llama-3.3-70b',
    complex_analysis: 'llama-3.3-70b',
    research: 'llama-3.3-70b',
    writing: 'llama-3.3-70b',
    simple: 'llama3.1-8b',
    bulk: 'llama3.1-8b',
  },
  zai: {
    coding: 'glm-4.5',
    complex_analysis: 'glm-4.5',
    research: 'glm-4.5',
    writing: 'glm-4-plus',
    simple: 'glm-4-plus',
    bulk: 'glm-4-plus',
  },
  'cloudflare-ai': {
    coding: '@cf/qwen/qwen2.5-coder-32b-instruct',
    complex_analysis: '@cf/deepseek-ai/deepseek-r1-distill-qwen-32b',
    research: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    writing: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    simple: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    bulk: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  },
  minimax: {
    coding: 'MiniMax-M1',
    complex_analysis: 'MiniMax-M1',
    research: 'MiniMax-Text-01',
    writing: 'MiniMax-Text-01',
    simple: 'MiniMax-Text-01',
    bulk: 'MiniMax-Text-01',
  },
  'xiaomi-mimo': {
    coding: 'xiaomi/mimo-v2-flash:free',
    complex_analysis: 'xiaomi/mimo-v2-flash:free',
    research: 'xiaomi/mimo-v2-flash:free',
    writing: 'xiaomi/mimo-v2-flash:free',
    simple: 'xiaomi/mimo-v2-flash:free',
    bulk: 'xiaomi/mimo-v2-flash:free',
  },
};

// Estimaciones conservadoras locales (claramente marcadas como 'estimated')
const CONSERVATIVE_ESTIMATES: Record<string, { daily: number; weekly: number; monthly: number }> = {
  gemini: { daily: 250_000, weekly: 1_500_000, monthly: 5_000_000 },
  'nvidia-nim': { daily: 100_000, weekly: 500_000, monthly: 2_000_000 },
  groq: { daily: 100_000, weekly: 500_000, monthly: 1_500_000 },
  openrouter: { daily: 50_000, weekly: 300_000, monthly: 1_000_000 },
  cerebras: { daily: 100_000, weekly: 500_000, monthly: 1_500_000 },
  zai: { daily: 80_000, weekly: 400_000, monthly: 1_200_000 },
  'cloudflare-ai': { daily: 50_000, weekly: 300_000, monthly: 1_000_000 },
  'opencode-zen': { daily: 100_000, weekly: 500_000, monthly: 1_500_000 },
  minimax: { daily: 50_000, weekly: 250_000, monthly: 800_000 },
  'xiaomi-mimo': { daily: 50_000, weekly: 250_000, monthly: 800_000 },
};

// In-memory short-TTL response cache to avoid duplicate consumption
const responseCache = new Map<string, { expiresAt: number; payload: { content: string; providerId: string; model: string } }>();

export function buildCacheKey(model: string, messages: Array<{ role: string; content: string }>): string {
  const raw = JSON.stringify({ model, messages: messages.slice(-6) });
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function getCachedResponse(key: string) {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    responseCache.delete(key);
    return null;
  }
  return entry.payload;
}

export function setCachedResponse(
  key: string,
  payload: { content: string; providerId: string; model: string },
  ttlMs = 60_000
) {
  if (responseCache.size > 100) {
    const first = responseCache.keys().next().value;
    if (first) responseCache.delete(first);
  }
  responseCache.set(key, { expiresAt: Date.now() + ttlMs, payload });
}

export function inferTaskCategory(
  requestedModel: string,
  messages: Array<{ role: string; content: string }>
): TaskCategory {
  if (requestedModel === 'auto-free-coding') return 'coding';
  if (requestedModel === 'auto-free-fast') return 'simple';
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content?.toLowerCase() || '';
  if (/c[oó]digo|bug|error|typescript|react|python|api|script|deploy|sql|html|css/.test(lastUser)) {
    return 'coding';
  }
  if (/investig|fuente|compar|mercado|tendencia|noticia|informe/.test(lastUser)) {
    return 'research';
  }
  if (/analiz|estrategia|arquitectura|auditor|eval[uú]a|profundo/.test(lastUser)) {
    return 'complex_analysis';
  }
  if (/guion|redact|escrib|post|email|resum/.test(lastUser)) {
    return 'writing';
  }
  if (lastUser.length < 80) return 'simple';
  return 'research';
}

function createInitialRecord(providerId: string, index: number): ProviderQuotaRecord {
  const spec = findCatalogProvider(providerId);
  const est = CONSERVATIVE_ESTIMATES[providerId] || { daily: 50_000, weekly: 250_000, monthly: 1_000_000 };
  const hasEnv = Boolean(spec?.envKey && process.env[spec.envKey]?.trim());
  return {
    providerId,
    label: spec?.label || providerId,
    models: spec?.defaultModels || [],
    tokensUsed: 0,
    tokensRemaining: null,
    limitDaily: est.daily,
    limitWeekly: est.weekly,
    limitMonthly: est.monthly,
    limitSource: 'estimated',
    resetAt: null,
    requestsCount: 0,
    errorsCount: 0,
    consecutiveFailures: 0,
    avgLatencyMs: 0,
    lastError: null,
    lastUsedAt: null,
    status: hasEnv ? 'available' : 'unconfigured',
    priority: index + 1,
    reservePct: providerId === 'gemini' || providerId === 'nvidia-nim' ? 15 : 0,
  };
}

export async function getPoolState(poolKeys?: Record<string, string>): Promise<PoolStoreState> {
  const state = await storeGet<PoolStoreState>(POOL_KEY, {
    version: 1,
    updatedAt: Date.now(),
    cacheHits: 0,
    providers: {},
  });
  const vault = await getVaultSecrets();

  const now = Date.now();
  let changed = false;

  POOL_CANDIDATE_IDS.forEach((id, idx) => {
    if (!state.providers[id]) {
      state.providers[id] = createInitialRecord(id, idx);
      changed = true;
    }
    const rec = state.providers[id];
    const spec = findCatalogProvider(id);
    const hasKey = Boolean(
      poolKeys?.[id]?.trim() ||
        vault?.[id]?.trim() ||
        (spec?.envKey && process.env[spec.envKey]?.trim())
    );

    if (!hasKey) {
      if (rec.status !== 'unconfigured') {
        rec.status = 'unconfigured';
        changed = true;
      }
    } else {
      // Auto-recover when cooldown / circuit / exhaustion resetAt has passed
      if (
        (rec.status === 'cooldown' || rec.status === 'exhausted' || rec.status === 'circuit_open') &&
        rec.resetAt &&
        now >= rec.resetAt
      ) {
        rec.status = 'available';
        rec.consecutiveFailures = 0;
        rec.resetAt = null;
        rec.lastError = null;
        changed = true;
      } else if (rec.status === 'unconfigured') {
        rec.status = 'available';
        changed = true;
      }
    }
  });

  if (changed) {
    state.updatedAt = now;
    await storeSet(POOL_KEY, state);
  }
  return state;
}

export async function selectSmartCandidates(params: {
  category: TaskCategory;
  poolKeys?: Record<string, string>;
  poolBaseUrls?: Record<string, string>;
}): Promise<Array<{ providerId: string; model: string; baseUrl: string; apiKey: string }>> {
  const state = await getPoolState(params.poolKeys);
  const vault = await getVaultSecrets();
  const candidates: Array<{
    score: number;
    providerId: string;
    model: string;
    baseUrl: string;
    apiKey: string;
  }> = [];

  for (const id of POOL_CANDIDATE_IDS) {
    const rec = state.providers[id];
    const spec = findCatalogProvider(id);
    if (!rec || !spec) continue;
    if (rec.status !== 'available') continue;

    const apiKey =
      params.poolKeys?.[id]?.trim() ||
      vault?.[id]?.trim() ||
      (spec.envKey ? process.env[spec.envKey]?.trim() || '' : '');
    if (!apiKey) continue;

    const baseUrl = (params.poolBaseUrls?.[id]?.trim() || spec.baseUrl).replace(/\/+$/, '');
    if (!baseUrl || (id === 'cloudflare-ai' && baseUrl.includes('TU_ACCOUNT_ID'))) continue;

    // Quota protection: reservePct protects powerful quotas from simple/bulk tasks
    if (
      rec.reservePct > 0 &&
      rec.limitDaily &&
      (params.category === 'simple' || params.category === 'bulk')
    ) {
      const usedPct = (rec.tokensUsed / rec.limitDaily) * 100;
      if (usedPct >= 100 - rec.reservePct) continue;
    }

    const model =
      TASK_MODEL_PREFERENCES[id]?.[params.category] || spec.defaultModels[0] || '';
    if (!model) continue;

    // Intelligent scoring (lower = better): priority + load balancing + latency penalty
    const loadScore = rec.requestsCount * 2;
    const latencyScore = rec.avgLatencyMs ? Math.min(20, rec.avgLatencyMs / 250) : 0;
    const priorityScore = rec.priority * 5;
    const categoryBonus =
      params.category === 'coding' && (id === 'nvidia-nim' || id === 'gemini' || id === 'opencode-zen')
        ? -12
        : params.category === 'simple' && (id === 'groq' || id === 'cerebras' || id === 'cloudflare-ai')
          ? -10
          : 0;

    candidates.push({
      score: priorityScore + loadScore + latencyScore + categoryBonus,
      providerId: id,
      model,
      baseUrl,
      apiKey,
    });
  }

  candidates.sort((a, b) => a.score - b.score);
  return candidates.map(({ providerId, model, baseUrl, apiKey }) => ({
    providerId,
    model,
    baseUrl,
    apiKey,
  }));
}

export async function recordPoolSuccess(params: {
  providerId: string;
  latencyMs: number;
  tokensUsed?: number;
  remainingTokensHeader?: string | null;
}): Promise<void> {
  const state = await getPoolState();
  const rec = state.providers[params.providerId];
  if (!rec) return;

  const now = Date.now();
  rec.requestsCount += 1;
  rec.consecutiveFailures = 0;
  rec.status = 'available';
  rec.lastError = null;
  rec.lastUsedAt = now;
  rec.avgLatencyMs =
    rec.avgLatencyMs === 0
      ? Math.round(params.latencyMs)
      : Math.round(rec.avgLatencyMs * 0.7 + params.latencyMs * 0.3);

  const tokens = Math.max(0, Number(params.tokensUsed) || 0);
  rec.tokensUsed += tokens;

  if (params.remainingTokensHeader && /^\d+$/.test(params.remainingTokensHeader)) {
    rec.tokensRemaining = Number(params.remainingTokensHeader);
    rec.limitSource = 'reported';
  }

  state.updatedAt = now;
  await storeSet(POOL_KEY, state);
}

export async function recordPoolFailure(params: {
  providerId: string;
  httpStatus: number;
  errorMessage: string;
  retryAfterHeader?: string | null;
}): Promise<void> {
  const state = await getPoolState();
  const rec = state.providers[params.providerId];
  if (!rec) return;

  const now = Date.now();
  rec.requestsCount += 1;
  rec.errorsCount += 1;
  rec.consecutiveFailures += 1;
  rec.lastError = params.errorMessage.slice(0, 200);
  rec.lastUsedAt = now;

  const retrySec =
    params.retryAfterHeader && /^\d+$/.test(params.retryAfterHeader)
      ? Number(params.retryAfterHeader)
      : 0;

  if (
    params.httpStatus === 429 ||
    params.httpStatus === 402 ||
    /quota|rate.?limit|exhausted|free usage|usage limit|limit reached|overloaded/i.test(params.errorMessage)
  ) {
    const waitMs = Math.max(60_000, retrySec * 1000 || 10 * 60_000);
    rec.status = /quota|insufficient|exceeded|free usage|usage limit|limit reached/i.test(params.errorMessage)
      ? 'exhausted'
      : 'cooldown';
    rec.resetAt = now + waitMs;
  } else if (params.httpStatus === 401 || params.httpStatus === 403) {
    rec.status = 'circuit_open';
    rec.resetAt = now + 30 * 60_000;
  } else if (rec.consecutiveFailures >= 3) {
    // Exponential circuit breaker: 2m, 4m, 8m...
    const backoffMs = Math.min(30 * 60_000, 120_000 * Math.pow(2, rec.consecutiveFailures - 3));
    rec.status = 'circuit_open';
    rec.resetAt = now + backoffMs;
  }

  state.updatedAt = now;
  await storeSet(POOL_KEY, state);
}

export async function incrementPoolCacheHit(): Promise<void> {
  const state = await getPoolState();
  state.cacheHits += 1;
  await storeSet(POOL_KEY, state);
}

export async function updatePoolProviderConfig(params: {
  providerId: string;
  action: 'reset' | 'update';
  priority?: number;
  reservePct?: number;
}): Promise<PoolStoreState> {
  const state = await getPoolState();
  const rec = state.providers[params.providerId];
  if (rec) {
    if (params.action === 'reset') {
      rec.status = 'available';
      rec.consecutiveFailures = 0;
      rec.resetAt = null;
      rec.lastError = null;
    } else {
      if (typeof params.priority === 'number') rec.priority = Math.max(1, Math.min(20, params.priority));
      if (typeof params.reservePct === 'number') rec.reservePct = Math.max(0, Math.min(80, params.reservePct));
    }
    state.updatedAt = Date.now();
    await storeSet(POOL_KEY, state);
  }
  return state;
}

export function summarizePool(state: PoolStoreState) {
  const list = Object.values(state.providers).sort((a, b) => a.priority - b.priority);
  const connected = list.filter((p) => p.status !== 'unconfigured');
  const available = connected.filter((p) => p.status === 'available');
  const exhaustedOrPaused = connected.filter(
    (p) => p.status === 'exhausted' || p.status === 'cooldown' || p.status === 'circuit_open'
  );
  const totalEstimatedMonthlyTokens = connected.reduce(
    (acc, p) => acc + (p.limitMonthly || 0),
    0
  );
  const totalTokensUsed = connected.reduce((acc, p) => acc + p.tokensUsed, 0);

  return {
    totalCatalog: PROVIDER_CATALOG.length,
    connectedCount: connected.length,
    availableCount: available.length,
    exhaustedOrCooldownCount: exhaustedOrPaused.length,
    cacheHits: state.cacheHits,
    totalTokensUsed,
    totalEstimatedMonthlyTokens,
    providers: list,
  };
}
