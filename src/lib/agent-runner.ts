import { findCatalogProvider } from './providers';
import {
  acquireTaskLock,
  appendLog,
  getVaultSecrets,
  listAgents,
  saveAgents,
} from './cloud-store';
import type { AutonomousAgent, AgentRunRecord } from './ecosystem-types';

const CORE_AGENT_RULES = [
  'REGLAS PERMANENTES DE OPENGRAVITY:',
  '1. PRESERVACIÓN: Si una funcionalidad ya funciona, no la modifiques innecesariamente.',
  '2. TRANSPARENCIA: Explicá exactamente qué se hizo, qué falta y si hubo errores. Nunca inventes resultados.',
  '3. SEGURIDAD: Nunca expongas claves ni ejecutes acciones destructivas sin autorización.',
].join('\n');

export async function runProviderCompletion(params: {
  providerId: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
}): Promise<{ ok: boolean; text: string; error?: string }> {
  const catalog = findCatalogProvider(params.providerId);
  const vault = await getVaultSecrets();
  const apiKey =
    vault[params.providerId] ||
    (catalog?.envKey ? process.env[catalog.envKey]?.trim() || '' : '') ||
    process.env.GEMINI_API_KEY?.trim() ||
    '';

  const effectiveProvider = catalog || findCatalogProvider('gemini')!;
  const baseUrl = effectiveProvider.baseUrl.replace(/\/+$/, '');
  const model = params.model || effectiveProvider.defaultModels[0] || 'gemini-2.5-flash';

  if (!apiKey && effectiveProvider.kind !== 'ollama') {
    return {
      ok: false,
      text: '',
      error: `Falta clave API para ${effectiveProvider.label} (cargala en /api/secrets o variables de Vercel).`,
    };
  }

  try {
    if (effectiveProvider.kind === 'gemini') {
      const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: params.userPrompt }] }],
        }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, text: '', error: data?.error?.message || `Gemini HTTP ${res.status}` };
      }
      const text =
        data?.candidates?.[0]?.content?.parts
          ?.map((p: { text?: string }) => p.text || '')
          .join('') || '';
      return { ok: true, text };
    }

    if (effectiveProvider.kind === 'anthropic') {
      const res = await fetch(`${baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 2048,
          system: params.systemPrompt,
          messages: [{ role: 'user', content: params.userPrompt }],
        }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, text: '', error: data?.error?.message || `Anthropic HTTP ${res.status}` };
      }
      const text =
        (data?.content || [])
          .filter((b: { type?: string }) => b.type === 'text')
          .map((b: { text?: string }) => b.text || '')
          .join('') || '';
      return { ok: true, text };
    }

    // OpenAI-compatible
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(30000),
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, text: '', error: data?.error?.message || `Provider HTTP ${res.status}` };
    }
    return { ok: true, text: data?.choices?.[0]?.message?.content || '' };
  } catch (err) {
    return {
      ok: false,
      text: '',
      error: err instanceof Error ? err.message : 'Error ejecutando modelo',
    };
  }
}

export async function executeAutonomousAgent(
  agentId: string,
  triggerSource: 'web' | 'cloud' | 'telegram' | 'whatsapp' | 'cron',
  customPrompt?: string
): Promise<{ ok: boolean; agent?: AutonomousAgent; report?: string; error?: string }> {
  const locked = await acquireTaskLock(`agent:${agentId}`, 120);
  if (!locked) {
    return { ok: false, error: 'El agente ya está en ejecución (protección anti-duplicados).' };
  }

  const agents = await listAgents();
  const idx = agents.findIndex((a) => a.id === agentId);
  if (idx < 0) return { ok: false, error: 'Agente no encontrado.' };

  const agent = agents[idx];
  if (agent.budgetUsd > 0 && agent.spentUsd >= agent.budgetUsd) {
    return { ok: false, error: 'Presupuesto del agente alcanzado.' };
  }

  const startedAt = Date.now();
  agent.status = 'working';
  agent.updatedAt = startedAt;
  await saveAgents(agents);

  const systemPrompt = [
    CORE_AGENT_RULES,
    `IDENTIDAD DEL AGENTE: ${agent.name} — ${agent.identity}`,
    `OBJETIVO PRINCIPAL: ${agent.objective}`,
    `INSTRUCCIONES PERMANENTES:\n${agent.instructions}`,
    agent.memory ? `MEMORIA ACUMULADA:\n${agent.memory}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const userPrompt =
    customPrompt?.trim() ||
    `Ejecutá tu tarea programada según tu objetivo: "${agent.objective}". Entregá un informe concreto, claro y accionable en español.`;

  const res = await runProviderCompletion({
    providerId: agent.providerId,
    model: agent.model,
    systemPrompt,
    userPrompt,
  });

  const finishedAt = Date.now();
  const record: AgentRunRecord = {
    runId: `run_${startedAt}`,
    startedAt,
    finishedAt,
    status: res.ok ? 'ok' : 'error',
    summary: res.ok ? res.text.slice(0, 1800) : `Error: ${res.error}`,
    error: res.ok ? undefined : res.error,
    providerId: agent.providerId,
    model: agent.model,
  };

  agent.lastRunAt = finishedAt;
  agent.status = res.ok ? 'scheduled' : 'error';
  agent.lastReport = record.summary;
  agent.history = [record, ...(agent.history || [])].slice(0, 25);
  agent.updatedAt = finishedAt;

  agents[idx] = agent;
  await saveAgents(agents);
  await appendLog(
    triggerSource,
    res.ok ? 'info' : 'error',
    res.ok
      ? `Agente "${agent.name}" completó ejecución.`
      : `Agente "${agent.name}" falló: ${res.error}`,
    { agentId: agent.id }
  );

  return { ok: res.ok, agent, report: record.summary, error: res.error };
}
