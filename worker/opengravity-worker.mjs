#!/usr/bin/env node
/**
 * OpenGravity Linux Worker (Hybrid Execution Engine)
 * Ejecuta tareas pesadas (git, npm build, python, ffmpeg, docker) de forma
 * segura y aislada, reportando heartbeats y resultados a OpenGravity Web.
 *
 * Variables requeridas:
 *   OPENGRAVITY_URL=https://opengravity-web-kohl.vercel.app
 *   WORKER_SECRET=<mismo secreto configurado en Vercel>
 */
import { exec } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = (process.env.OPENGRAVITY_URL || 'https://opengravity-web-kohl.vercel.app').replace(/\/+$/, '');
const WORKER_SECRET = process.env.WORKER_SECRET || '';
const WORKER_ID = process.env.WORKER_ID || `linux-${os.hostname()}`;
const WORKSPACE_DIR = process.env.WORKER_WORKSPACE || '/tmp/opengravity-worker';
const POLL_MS = Number(process.env.WORKER_POLL_MS || 5000);
const TIMEOUT_MS = Number(process.env.WORKER_TIMEOUT_MS || 180_000);

if (!WORKER_SECRET) {
  console.error('[OpenGravity Worker] Falta WORKER_SECRET en variables de entorno.');
  process.exit(1);
}

fs.mkdirSync(WORKSPACE_DIR, { recursive: true });

const DESTRUCTIVE = /\b(rm\s+-rf\s+\/|mkfs|dd\s+if=|shutdown|reboot)\b/i;

function runCommand(cmd, cwd) {
  return new Promise((resolve) => {
    exec(cmd, { cwd, timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({
        exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        stdout: String(stdout || ''),
        stderr: String(stderr || (err ? err.message : '')),
      });
    });
  });
}

async function api(method, endpoint, body) {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${WORKER_SECRET}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json().catch(() => ({}));
}

async function loop() {
  try {
    const claim = await api('POST', '/api/hybrid/jobs', {
      action: 'claim',
      workerId: WORKER_ID,
      workerName: `Linux Worker (${os.hostname()})`,
      platform: `${os.platform()}/${os.arch()}`,
      capabilities: ['bash', 'git', 'node', 'npm', 'python3', 'ffmpeg'],
    });

    const job = claim?.job;
    if (job) {
      console.log(`[Worker] Ejecutando ${job.id}: ${job.title}`);
      const jobDir = path.join(WORKSPACE_DIR, job.id);
      fs.mkdirSync(jobDir, { recursive: true });

      if (!job.command || DESTRUCTIVE.test(job.command)) {
        await api('PATCH', '/api/hybrid/jobs', {
          jobId: job.id,
          status: 'failed',
          error: !job.command ? 'Sin comando ejecutable' : 'Comando bloqueado por política de seguridad',
        });
      } else {
        const result = await runCommand(job.command, jobDir);
        await api('PATCH', '/api/hybrid/jobs', {
          jobId: job.id,
          status: result.exitCode === 0 ? 'completed' : 'failed',
          stdout: result.stdout,
          stderr: result.stderr,
          exitCode: result.exitCode,
        });
        console.log(`[Worker] Finalizado ${job.id} (exit=${result.exitCode})`);
      }
    }
  } catch (err) {
    console.error('[Worker] Error en ciclo:', err?.message || err);
  } finally {
    setTimeout(loop, POLL_MS);
  }
}

console.log(`[OpenGravity Worker] Iniciado (${WORKER_ID}) -> ${BASE_URL}`);
loop();
