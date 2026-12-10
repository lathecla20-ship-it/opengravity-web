import { appendLog, getLogs, getSyncState, listAgents, saveAgents } from './cloud-store';
import { executeAutonomousAgent, runProviderCompletion } from './agent-runner';
import type { AutonomousAgent } from './ecosystem-types';

export async function handleOwnerMessage(
  channel: 'telegram' | 'whatsapp',
  rawText: string
): Promise<string> {
  const text = rawText.trim();
  const lower = text.toLowerCase();

  await appendLog(channel, 'info', `Mensaje recibido: ${text.slice(0, 120)}`);

  if (lower === '/start' || lower === '/ayuda' || lower === 'ayuda') {
    return [
      'OpenGravity conectado (Nube 24/7).',
      'Comandos rápidos:',
      '• /estado — Estado de agentes, Desktop y errores',
      '• /agentes — Lista de agentes autónomos',
      '• /errores — Últimos errores registrados',
      '• /pausar <id> | /activar <id> | /ejecutar <id>',
      '• O enviame cualquier instrucción por texto o nota de voz.',
    ].join('\n');
  }

  if (lower === '/estado' || lower.includes('qué están haciendo mis agentes') || lower.includes('como esta opengravity')) {
    const [agents, sync, logs] = await Promise.all([listAgents(), getSyncState(), getLogs()]);
    const desktopOnline = Boolean(
      sync.desktopLastHeartbeat && Date.now() - sync.desktopLastHeartbeat < 120_000
    );
    const errors = logs.filter((l) => l.level === 'error').length;
    const lines = [
      `Estado OpenGravity:`,
      `• Agentes: ${agents.length} total (${agents.filter((a) => a.status === 'scheduled' || a.status === 'active').length} activos, ${agents.filter((a) => a.status === 'working').length} trabajando)`,
      `• Desktop Windows: ${desktopOnline ? 'Conectado' : 'Desconectado'} (${sync.desktopQueue.filter((t) => t.status === 'pending').length} tareas locales pendientes)`,
      `• Errores recientes: ${errors}`,
    ];
    return lines.join('\n');
  }

  if (lower === '/agentes') {
    const agents = await listAgents();
    if (agents.length === 0) {
      return 'Todavía no tenés agentes autónomos creados. Decime por ejemplo: "Creá un agente diario para investigar noticias de IA".';
    }
    return agents
      .map((a) => `• [${a.status}] ${a.name} (${a.id}) — ${a.providerId}/${a.model}\n  Objetivo: ${a.objective}`)
      .join('\n');
  }

  if (lower === '/errores' || lower.includes('qué errores hubo')) {
    const errs = (await getLogs()).filter((l) => l.level === 'error').slice(0, 6);
    if (errs.length === 0) return 'No se registraron errores recientes.';
    return errs.map((e) => `• [${e.source}] ${e.message}`).join('\n');
  }

  if (lower.startsWith('/pausar ') || lower.startsWith('/activar ')) {
    const pause = lower.startsWith('/pausar ');
    const id = text.split(/\s+/)[1]?.trim();
    const agents = await listAgents();
    const idx = agents.findIndex((a) => a.id === id);
    if (idx < 0) return `No encontré el agente ${id}.`;
    agents[idx].status = pause ? 'paused' : 'scheduled';
    agents[idx].updatedAt = Date.now();
    await saveAgents(agents);
    return `Agente "${agents[idx].name}" ${pause ? 'pausado' : 'reactivado'}.`;
  }

  if (lower.startsWith('/ejecutar ')) {
    const id = text.split(/\s+/)[1]?.trim();
    const res = await executeAutonomousAgent(id, channel);
    return res.ok
      ? `Agente ejecutado:\n\n${res.report}`
      : `No se pudo ejecutar el agente: ${res.error}`;
  }

  // Natural-language creation of a daily/scheduled agent
  if (/^(cre[aá]|arm[aá])\s+(un\s+)?(agente|tarea)/i.test(text)) {
    const now = Date.now();
    const agent: AutonomousAgent = {
      id: `agt_${now}_${Math.random().toString(36).slice(2, 5)}`,
      name: text.slice(0, 48),
      identity: 'Agente autónomo creado desde mensajería',
      objective: text,
      instructions: text,
      providerId: 'gemini',
      model: 'gemini-2.5-flash',
      tools: ['research', 'report'],
      memory: '',
      schedule: '0 12 * * *',
      frequency: lower.includes('semanal') ? 'weekly' : lower.includes('hora') ? 'hourly' : 'daily',
      status: 'scheduled',
      budgetUsd: 5,
      spentUsd: 0,
      history: [],
      createdAt: now,
      updatedAt: now,
    };
    const agents = await listAgents();
    agents.unshift(agent);
    await saveAgents(agents);
    await appendLog(channel, 'info', `Agente creado por mensaje: ${agent.name}`);
    return `Agente autónomo creado y programado (${agent.frequency}): "${agent.name}" (ID: ${agent.id}).`;
  }

  // General conversational query using shared cloud memory + configured provider
  const sync = await getSyncState();
  const completion = await runProviderCompletion({
    providerId: 'gemini',
    model: 'gemini-2.5-flash',
    systemPrompt: [
      'Sos OpenGravity respondiendo al propietario por mensajería móvil.',
      'Respondé en español claro, directo y útil. Respetá las reglas permanentes (no romper lo que funciona, transparencia total).',
      sync.memory ? `MEMORIA COMPARTIDA:\n${sync.memory}` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    userPrompt: text,
  });

  if (!completion.ok) {
    await appendLog(channel, 'error', `Error respondiendo mensaje: ${completion.error}`);
    return `No pude procesar la consulta: ${completion.error}`;
  }

  return completion.text;
}
