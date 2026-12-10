import { NextResponse } from 'next/server';
import { getLogs, getSyncState, isCloudStoreConfigured, listAgents } from '@/lib/cloud-store';

export async function GET() {
  const [agents, sync, logs] = await Promise.all([listAgents(), getSyncState(), getLogs()]);
  const now = Date.now();
  const desktopOnline = Boolean(
    sync.desktopLastHeartbeat && now - sync.desktopLastHeartbeat < 120_000
  );

  const workerUrl = process.env.CLOUD_WORKER_URL?.trim() || '';
  let workerReachable = false;
  if (workerUrl) {
    try {
      const r = await fetch(`${workerUrl.replace(/\/+$/, '')}/health`, {
        signal: AbortSignal.timeout(4000),
      });
      workerReachable = r.ok;
    } catch {
      workerReachable = false;
    }
  }

  return NextResponse.json({
    timestamp: now,
    services: {
      vercel: { status: 'online' },
      cloudStoreRedis: { status: isCloudStoreConfigured() ? 'online' : 'not_configured' },
      cloudRunWorker: {
        status: !workerUrl ? 'not_configured' : workerReachable ? 'online' : 'unreachable',
        urlConfigured: Boolean(workerUrl),
      },
      telegram: {
        status:
          process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_OWNER_ID
            ? 'configured'
            : 'not_configured',
      },
      whatsapp: {
        status:
          process.env.WHATSAPP_ACCESS_TOKEN &&
          process.env.WHATSAPP_PHONE_NUMBER_ID &&
          process.env.WHATSAPP_OWNER_PHONE
            ? 'configured'
            : 'not_configured',
      },
      desktop: {
        status: desktopOnline ? 'online' : 'offline',
        lastHeartbeat: sync.desktopLastHeartbeat || null,
        deviceId: sync.desktopDeviceId || null,
        pendingQueueCount: sync.desktopQueue.filter((t) => t.status === 'pending').length,
      },
    },
    agentsSummary: {
      total: agents.length,
      active: agents.filter((a) => a.status === 'active' || a.status === 'scheduled').length,
      working: agents.filter((a) => a.status === 'working').length,
      error: agents.filter((a) => a.status === 'error').length,
      spentUsd: agents.reduce((acc, a) => acc + (a.spentUsd || 0), 0),
    },
    recentErrors: logs.filter((l) => l.level === 'error').slice(0, 10),
    recentLogs: logs.slice(0, 20),
  });
}
