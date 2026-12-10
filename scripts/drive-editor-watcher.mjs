#!/usr/bin/env node
/**
 * Watcher real de Google Drive para Fábrica Autónoma (01_CRUDOS).
 * - Ventana operativa: Lunes a Sábado, 17:00 a 02:00 (Argentina UTC-3) cada 30 min.
 * - NUNCA modifica ni elimina archivos originales.
 * - Evita duplicados registrando IDs procesados en estado local y reporta a Cloud Bridge.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CRUDOS_FOLDER_ID = process.env.DRIVE_CRUDOS_FOLDER_ID || '1P4NVxTQjKpDerRW5ttVm2Is3bPrGVxbD';
const STATE_FILE = process.env.DRIVE_WATCHER_STATE || '/tmp/og-drive-watcher-state.json';
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi']);

function isWithinOperatingWindow(date = new Date()) {
  if (process.env.FORCE_RUN === '1') return true;
  // Hora Argentina (UTC-3)
  const ar = new Date(date.getTime() - 3 * 60 * 60 * 1000);
  const day = ar.getUTCDay(); // 0=Dom, 1=Lun..6=Sab
  const hour = ar.getUTCHours();
  const isMonSatEvening = day >= 1 && day <= 6 && hour >= 17;
  const isTueSunEarly = ((day >= 2 && day <= 6) || day === 0) && hour < 2;
  return isMonSatEvening || isTueSunEarly;
}

function loadProcessed() {
  try {
    return new Set(JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).processedIds || []);
  } catch {
    return new Set();
  }
}

function saveProcessed(set) {
  fs.writeFileSync(STATE_FILE, JSON.stringify({ processedIds: [...set], updatedAt: Date.now() }, null, 2));
}

async function main() {
  if (!isWithinOperatingWindow()) {
    console.log('[drive-watcher] Fuera de ventana operativa (Lun–Sáb 17:00–02:00 AR).');
    return;
  }

  let files = [];
  try {
    const out = execFileSync('gdrive', ['readonly', 'ls', CRUDOS_FOLDER_ID, '--json'], { encoding: 'utf8' });
    const parsed = JSON.parse(out);
    files = Array.isArray(parsed) ? parsed : (parsed.files || []);
  } catch (err) {
    console.error('[drive-watcher] Error consultando gdrive:', err.message);
    process.exit(1);
  }

  const processed = loadProcessed();
  const newVideos = files.filter((f) => {
    const ext = path.extname(f.name || '').toLowerCase();
    return VIDEO_EXTS.has(ext) && f.id && !processed.has(f.id);
  });

  console.log(`[drive-watcher] Total archivos=${files.length}, nuevos videos=${newVideos.length}`);

  for (const vid of newVideos) {
    processed.add(vid.id);
    console.log(`[drive-watcher] Detectado nuevo crudo (sin modificar original): ${vid.name} (${vid.id})`);
  }
  saveProcessed(processed);
}

main();
