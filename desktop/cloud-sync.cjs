'use strict';

/**
 * OpenGravity Desktop <-> Cloud Bidirectional Sync & Auto-Start
 * Se carga desde electron/main.cjs en la compilación Windows (.exe).
 */
const os = require('node:os');

const CLOUD_URL = (process.env.OPENGRAVITY_CLOUD_URL || 'https://opengravity-web-kohl.vercel.app').replace(/\/+$/, '');
const DEVICE_ID = `win-${os.hostname()}`;
const HEARTBEAT_MS = 45_000;

function initOpenGravityDesktopSync(electronApp) {
  if (!electronApp) return;

  // 1. Inicio automático al prender Windows
  electronApp.whenReady().then(() => {
    try {
      if (process.platform === 'win32') {
        electronApp.setLoginItemSettings({ openAtLogin: true });
      }
    } catch (err) {
      console.error('[og-sync] auto-start error:', err);
    }

    // 2. Heartbeat periódico y consulta de tareas locales pendientes
    const sessionCookie = process.env.OPENGRAVITY_SESSION_COOKIE || '';
    if (!sessionCookie) {
      console.log('[og-sync] Esperando sesión autenticada para sincronización Cloud.');
      return;
    }

    const sendHeartbeat = async () => {
      try {
        const res = await fetch(`${CLOUD_URL}/api/sync`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `owner_session=${sessionCookie}`,
          },
          body: JSON.stringify({ action: 'heartbeat', deviceId: DEVICE_ID }),
        });
        if (!res.ok) return;
        const data = await res.json();
        const pending = Array.isArray(data.pendingDesktopTasks) ? data.pendingDesktopTasks : [];
        for (const task of pending) {
          // Seguridad: tareas marcadas requiresApproval no se ejecutan automáticamente sin confirmación del usuario
          if (task.requiresApproval) {
            console.log(`[og-sync] Tarea pendiente de aprobación manual: ${task.title} (${task.taskId})`);
            continue;
          }
          // Reclamo con lock distribuido (evita doble ejecución tras reconexión)
          const claimRes = await fetch(`${CLOUD_URL}/api/sync`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `owner_session=${sessionCookie}`,
            },
            body: JSON.stringify({ action: 'claim_task', deviceId: DEVICE_ID, taskId: task.taskId }),
          });
          if (!claimRes.ok) continue;

          await fetch(`${CLOUD_URL}/api/sync`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: `owner_session=${sessionCookie}`,
            },
            body: JSON.stringify({
              action: 'complete_task',
              deviceId: DEVICE_ID,
              taskId: task.taskId,
              result: `Recibida y sincronizada en ${DEVICE_ID}`,
            }),
          });
        }
      } catch {
        // Recuperación automática en el próximo intervalo tras desconexión
      }
    };

    void sendHeartbeat();
    setInterval(sendHeartbeat, HEARTBEAT_MS);
  });
}

module.exports = { initOpenGravityDesktopSync };
