import crypto from 'node:crypto';
import type {
  ActivityLogEntry,
  AutonomousAgent,
  SyncStateEnvelope,
} from './ecosystem-types';

const REDIS_URL = () => process.env.UPSTASH_REDIS_REST_URL?.trim() || '';
const REDIS_TOKEN = () => process.env.UPSTASH_REDIS_REST_TOKEN?.trim() || '';

export function isCloudStoreConfigured(): boolean {
  return Boolean(REDIS_URL() && REDIS_TOKEN());
}

// In-memory fallback for dev/testing when Upstash Redis is not yet configured
const memStore = new Map<string, string>();

export async function storeGet<T>(key: string, fallback: T): Promise<T> {
  const url = REDIS_URL();
  const token = REDIS_TOKEN();
  if (!url || !token) {
    const local = memStore.get(key);
    return local ? (JSON.parse(local) as T) : fallback;
  }
  try {
    const res = await fetch(`${url}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return fallback;
    const data = (await res.json()) as { result?: string | null };
    return data.result ? (JSON.parse(data.result) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function storeSet(key: string, value: unknown): Promise<boolean> {
  const serialized = JSON.stringify(value);
  const url = REDIS_URL();
  const token = REDIS_TOKEN();
  if (!url || !token) {
    memStore.set(key, serialized);
    return false;
  }
  try {
    const res = await fetch(`${url}/set/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(serialized),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Distributed idempotency lock (SET NX EX) to prevent duplicate task executions
 * when Desktop reconnects or Cron/Worker overlap.
 */
export async function acquireTaskLock(lockKey: string, ttlSeconds = 300): Promise<boolean> {
  const fullKey = `og:lock:${lockKey}`;
  const url = REDIS_URL();
  const token = REDIS_TOKEN();
  if (!url || !token) {
    const existing = memStore.get(fullKey);
    if (existing && Number(existing) > Date.now()) return false;
    memStore.set(fullKey, String(Date.now() + ttlSeconds * 1000));
    return true;
  }
  try {
    const res = await fetch(
      `${url}/set/${encodeURIComponent(fullKey)}/1?NX=true&EX=${ttlSeconds}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    const data = (await res.json()) as { result?: string | null };
    return data.result === 'OK';
  } catch {
    return false;
  }
}

// --- AES-256-GCM encryption for server-side API Keys ---
function deriveEncryptionKey(): Buffer {
  const base = process.env.AUTH_SESSION_SECRET || 'opengravity-dev-fallback-key';
  return crypto.createHash('sha256').update(base).digest();
}

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptSecret(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return '';
  const iv = Buffer.from(parts[1], 'hex');
  const tag = Buffer.from(parts[2], 'hex');
  const data = Buffer.from(parts[3], 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveEncryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

// --- High-level domain helpers ---
export const AGENTS_KEY = 'og:agents:v1';
export const SYNC_KEY = 'og:sync:v2';
export const LOGS_KEY = 'og:logs:v1';
export const VAULT_KEY = 'og:vault:v1';

export async function listAgents(): Promise<AutonomousAgent[]> {
  return storeGet<AutonomousAgent[]>(AGENTS_KEY, []);
}

export async function saveAgents(agents: AutonomousAgent[]): Promise<boolean> {
  return storeSet(AGENTS_KEY, agents);
}

export async function getSyncState(): Promise<SyncStateEnvelope> {
  return storeGet<SyncStateEnvelope>(SYNC_KEY, {
    version: 1,
    updatedAt: 0,
    updatedByDevice: 'cloud',
    sessions: [],
    projects: [],
    rules: '',
    memory: '',
    desktopQueue: [],
  });
}

export async function saveSyncState(state: SyncStateEnvelope): Promise<boolean> {
  return storeSet(SYNC_KEY, state);
}

export async function appendLog(
  source: ActivityLogEntry['source'],
  level: ActivityLogEntry['level'],
  message: string,
  meta?: Record<string, unknown>
): Promise<void> {
  const logs = await storeGet<ActivityLogEntry[]>(LOGS_KEY, []);
  logs.unshift({
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    source,
    level,
    message,
    meta,
  });
  await storeSet(LOGS_KEY, logs.slice(0, 100));
}

export async function getLogs(): Promise<ActivityLogEntry[]> {
  return storeGet<ActivityLogEntry[]>(LOGS_KEY, []);
}

export async function getVaultSecrets(): Promise<Record<string, string>> {
  const raw = await storeGet<Record<string, string>>(VAULT_KEY, {});
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    try {
      const dec = decryptSecret(v);
      if (dec) out[k] = dec;
    } catch {
      // skip corrupted entry
    }
  }
  return out;
}

export async function setVaultSecret(providerId: string, apiKey: string): Promise<boolean> {
  const raw = await storeGet<Record<string, string>>(VAULT_KEY, {});
  if (!apiKey.trim()) {
    delete raw[providerId];
  } else {
    raw[providerId] = encryptSecret(apiKey.trim());
  }
  return storeSet(VAULT_KEY, raw);
}
