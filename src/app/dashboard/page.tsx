'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  DollarSign,
  FolderKanban,
  Play,
  Pause,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  FileText,
  ArrowLeft,
  Radio,
} from 'lucide-react';

interface BridgeSummary {
  cloudStoreConfigured: boolean;
  bridgeVersion: number;
  lastSyncAt: number | null;
  openBot: {
    status: string;
    workerId: string | null;
    lastSeenAt: number | null;
    uptimeSec: number;
    processedCount: number;
  };
  counts: {
    total: number;
    pending: number;
    awaitingApproval: number;
    running: number;
    completed: number;
    failed: number;
  };
}

interface BridgeTask {
  taskId: string;
  title: string;
  instruction: string;
  projectId: string;
  assignedAgentId: string;
  taskCategory: string;
  autonomyLevel: number;
  status: string;
  priority: string;
  providerId?: string;
  model?: string;
  createdAt: number;
  completedAt?: number;
  result?: string;
  error?: string;
}

interface AgentItem {
  id: string;
  name: string;
  identity: string;
  objective: string;
  providerId: string;
  model: string;
  status: string;
  lastRunAt?: number;
  lastReport?: string;
  spentUsd?: number;
}

interface ProjectItem {
  id: string;
  name: string;
  objective: string;
  status: string;
  priorityRank: number;
  progressPct: number;
  directorAgentId: string;
  handoff: { nextAction: string; currentState: string };
}

interface UsageData {
  totalCalls: number;
  dailyTokens: number;
  dailyCostUsd: number;
  monthlyTokens: number;
  monthlyCostUsd: number;
  byModel: Record<string, { calls: number; tokens: number; costUsd: number }>;
  byAgent: Record<string, { calls: number; tokens: number; costUsd: number }>;
  byProject: Record<string, { calls: number; tokens: number; costUsd: number }>;
}

interface PoolProviderItem {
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
  avgLatencyMs: number;
  lastError: string | null;
  status: string;
  priority: number;
  reservePct: number;
}

interface PoolSummary {
  totalCatalog: number;
  connectedCount: number;
  availableCount: number;
  exhaustedOrCooldownCount: number;
  cacheHits: number;
  totalTokensUsed: number;
  totalEstimatedMonthlyTokens: number;
  providers: PoolProviderItem[];
}

interface InfraData {
  services: Record<string, { status: string }>;
  recentLogs: Array<{ id: string; timestamp: number; source: string; level: string; message: string }>;
  recentErrors: Array<{ id: string; timestamp: number; source: string; message: string }>;
}

export default function EcosystemDashboardPage() {
  const [tab, setTab] = useState<'overview' | 'pool' | 'agents' | 'projects' | 'activity' | 'costs'>('overview');
  const [loading, setLoading] = useState(true);
  const [bridgeSummary, setBridgeSummary] = useState<BridgeSummary | null>(null);
  const [tasks, setTasks] = useState<BridgeTask[]>([]);
  const [usage, setUsage] = useState<UsageData | null>(null);
  const [agents, setAgents] = useState<AgentItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [priorityRule, setPriorityRule] = useState<{ canPromoteNext: boolean; rule: string } | null>(null);
  const [infra, setInfra] = useState<InfraData | null>(null);
  const [pool, setPool] = useState<PoolSummary | null>(null);

  // Jarvis command form
  const [objective, setObjective] = useState('');
  const [selectedProject, setSelectedProject] = useState('opengravity-os');
  const [autonomyLevel, setAutonomyLevel] = useState<1 | 2 | 3>(1);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');

  const loadAll = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const [brRes, agRes, prRes, infRes, poolRes] = await Promise.all([
        fetch('/api/bridge'),
        fetch('/api/agents'),
        fetch('/api/projects'),
        fetch('/api/infra/status'),
        fetch('/api/pool'),
      ]);
      if (brRes.ok) {
        const d = await brRes.json();
        setBridgeSummary(d.summary);
        setTasks(d.tasks || []);
        setUsage(d.usage || null);
      }
      if (agRes.ok) {
        const d = await agRes.json();
        setAgents(d.agents || []);
      }
      if (prRes.ok) {
        const d = await prRes.json();
        setProjects(d.projects || []);
        setPriorityRule(d.priorityRule || null);
      }
      if (infRes.ok) {
        setInfra(await infRes.json());
      }
      if (poolRes.ok) {
        const d = await poolRes.json();
        setPool(d.pool || null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void loadAll(false), 0);
    return () => clearTimeout(t);
  }, [loadAll]);

  async function handleJarvisSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!objective.trim() || submitting) return;
    setSubmitting(true);
    setFeedback('');
    try {
      const res = await fetch('/api/jarvis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          objective: objective.trim(),
          projectId: selectedProject,
          autonomyLevel,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setFeedback(`Error: ${d.error || res.status}`);
      } else {
        setFeedback(
          `Jarvis delegó a "${d.delegatedTo}" (${d.category}) → tarea ${d.task.taskId} (${d.task.status}).`
        );
        setObjective('');
        await loadAll();
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAgentAction(agent: AgentItem, action: 'run' | 'pause' | 'resume') {
    setFeedback('');
    if (action === 'run') {
      const res = await fetch('/api/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run', agentId: agent.id }),
      });
      const d = await res.json();
      setFeedback(d.ok ? `Agente "${agent.name}" ejecutado.` : `Error: ${d.error}`);
    } else {
      await fetch('/api/agents', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: agent.id, status: action === 'pause' ? 'paused' : 'scheduled' }),
      });
      setFeedback(`Agente "${agent.name}" ${action === 'pause' ? 'pausado' : 'reactivado'}.`);
    }
    await loadAll();
  }

  async function handleTaskApproval(taskId: string, action: 'approve' | 'cancel') {
    await fetch('/api/bridge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, taskId }),
    });
    await loadAll();
  }

  async function handlePoolReset(providerId: string) {
    await fetch('/api/pool', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId, action: 'reset' }),
    });
    setFeedback(`Circuito y estado de "${providerId}" restablecidos.`);
    await loadAll();
  }

  const badgeClass = (status: string) => {
    if (['online', 'active', 'available', 'completed', 'configured'].includes(status))
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    if (['working', 'running', 'scheduled', 'pending'].includes(status))
      return 'bg-violet-500/15 text-violet-300 border-violet-500/30';
    if (['awaiting_approval', 'paused', 'waiting', 'queued', 'cooldown', 'unconfigured'].includes(status))
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
  };

  return (
    <div className="min-h-screen bg-[#070812] text-slate-100 flex">
      {/* Sidebar */}
      <aside className="w-60 shrink-0 border-r border-slate-800/80 bg-[#0b0c18] p-4 flex flex-col gap-2">
        <div className="flex items-center gap-2.5 pb-4 border-b border-slate-800/80">
          <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center">
            <Sparkles className="h-4 w-4 text-white" />
          </div>
          <div>
            <div className="text-sm font-bold text-white leading-tight">OpenGravity OS</div>
            <div className="text-[11px] text-violet-300/80">Centro de Operaciones</div>
          </div>
        </div>

        {[
          { id: 'overview', label: 'Panel Principal', icon: Radio },
          { id: 'pool', label: `Smart API Pool (${pool?.availableCount ?? 0}/${pool?.connectedCount ?? 0})`, icon: Cpu },
          { id: 'agents', label: `Agentes (${agents.length})`, icon: Bot },
          { id: 'projects', label: `Proyectos (${projects.length})`, icon: FolderKanban },
          { id: 'activity', label: 'Actividad y Cola', icon: Activity },
          { id: 'costs', label: 'Modelos y Costos', icon: DollarSign },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id as typeof tab)}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-2 transition ${
                tab === item.id
                  ? 'bg-violet-600/25 text-violet-200 border border-violet-500/35'
                  : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
              }`}
            >
              <Icon className="h-4 w-4" /> {item.label}
            </button>
          );
        })}

        <div className="mt-auto pt-4 border-t border-slate-800/80 space-y-2">
          <a
            href="/api/memory?format=contexto-md"
            target="_blank"
            rel="noreferrer"
            className="w-full px-3 py-2 rounded-lg bg-[#121427] hover:bg-slate-800 border border-slate-700/70 text-xs text-slate-300 flex items-center gap-2"
          >
            <FileText className="h-3.5 w-3.5 text-violet-400" /> CONTEXTO_UNIFICADO
          </a>
          <Link
            href="/"
            className="w-full px-3 py-2 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/35 text-xs text-violet-200 flex items-center gap-2"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Volver a OpenGravity
          </Link>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-6 overflow-y-auto space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-white">OpenGravity Ecosystem OS</h1>
            <p className="text-xs text-slate-400">
              Datos reales en vivo · Sin métricas simuladas · Última sync:{' '}
              {bridgeSummary?.lastSyncAt
                ? new Date(bridgeSummary.lastSyncAt).toLocaleString('es-AR')
                : 'Sin sincronizaciones aún'}
            </p>
          </div>
          <button
            onClick={() => void loadAll()}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg bg-[#121427] hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Actualizar
          </button>
        </div>

        {feedback && (
          <div className="rounded-xl border border-violet-500/40 bg-violet-500/10 px-4 py-2.5 text-xs text-violet-200">
            {feedback}
          </div>
        )}

        {/* OVERVIEW */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: 'OpenGravity Web', val: infra?.services.vercel?.status || 'online', icon: Cpu },
                { label: 'OpenBot Cloud', val: bridgeSummary?.openBot.status || 'not_connected', icon: Bot },
                { label: 'Cloud Store (Redis)', val: bridgeSummary?.cloudStoreConfigured ? 'online' : 'not_configured', icon: Database },
                { label: 'Desktop Windows', val: infra?.services.desktop?.status || 'offline', icon: CheckCircle2 },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <div key={card.label} className="rounded-xl border border-slate-800 bg-[#0e1020] p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs text-slate-400">{card.label}</span>
                      <Icon className="h-4 w-4 text-violet-400" />
                    </div>
                    <span className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-full border ${badgeClass(card.val)}`}>
                      {card.val}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              {[
                { label: 'Agentes activos', val: agents.filter((a) => ['active', 'scheduled', 'working'].includes(a.status)).length },
                { label: 'Tareas pendientes', val: bridgeSummary?.counts.pending ?? 0 },
                { label: 'Por aprobar', val: bridgeSummary?.counts.awaitingApproval ?? 0 },
                { label: 'Completadas', val: bridgeSummary?.counts.completed ?? 0 },
                { label: 'Errores / Fallidas', val: (bridgeSummary?.counts.failed ?? 0) + (infra?.recentErrors.length ?? 0) },
              ].map((m) => (
                <div key={m.label} className="rounded-xl border border-slate-800 bg-[#0e1020] p-3.5">
                  <div className="text-[11px] text-slate-400">{m.label}</div>
                  <div className="text-2xl font-bold text-white mt-1">{m.val}</div>
                </div>
              ))}
            </div>

            {/* Consola Jarvis */}
            <form onSubmit={handleJarvisSubmit} className="rounded-xl border border-violet-500/30 bg-[#0e1020] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-violet-400" /> Consola de Jarvis (Director General)
                </h2>
                <span className="text-[11px] text-slate-400">Delega automáticamente vía Cloud Bridge</span>
              </div>
              <textarea
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                rows={2}
                placeholder="Ej: Investigá las novedades de modelos gratuitos de IA esta semana y prepará un informe..."
                className="w-full rounded-lg bg-[#080914] border border-slate-700 p-2.5 text-xs text-white focus:border-violet-500 focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={selectedProject}
                  onChange={(e) => setSelectedProject(e.target.value)}
                  className="rounded-lg bg-[#080914] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      #{p.priorityRank} {p.name}
                    </option>
                  ))}
                </select>
                <select
                  value={autonomyLevel}
                  onChange={(e) => setAutonomyLevel(Number(e.target.value) as 1 | 2 | 3)}
                  className="rounded-lg bg-[#080914] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200"
                >
                  <option value={1}>Nivel 1 · Autónomo</option>
                  <option value={2}>Nivel 2 · Supervisado (requiere aprobación)</option>
                  <option value={3}>Nivel 3 · Restringido</option>
                </select>
                <button
                  type="submit"
                  disabled={submitting || !objective.trim()}
                  className="ml-auto px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <Send className="h-3.5 w-3.5" /> Delegar a Jarvis
                </button>
              </div>
            </form>
          </div>
        )}

        {/* SMART API POOL */}
        {tab === 'pool' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <div className="rounded-xl border border-slate-800 bg-[#0e1020] p-3.5">
                <div className="text-[11px] text-slate-400">Proveedores conectados</div>
                <div className="text-2xl font-bold text-white mt-1">{pool?.connectedCount ?? 0}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0e1020] p-3.5">
                <div className="text-[11px] text-slate-400">Disponibles</div>
                <div className="text-2xl font-bold text-emerald-300 mt-1">{pool?.availableCount ?? 0}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0e1020] p-3.5">
                <div className="text-[11px] text-slate-400">Agotados / Cooldown</div>
                <div className="text-2xl font-bold text-amber-300 mt-1">{pool?.exhaustedOrCooldownCount ?? 0}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0e1020] p-3.5">
                <div className="text-[11px] text-slate-400">Capacidad mensual est.</div>
                <div className="text-xl font-bold text-violet-300 mt-1">
                  {((pool?.totalEstimatedMonthlyTokens ?? 0) / 1_000_000).toFixed(1)}M tok
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0e1020] p-3.5">
                <div className="text-[11px] text-slate-400">Ahorro por caché</div>
                <div className="text-2xl font-bold text-white mt-1">{pool?.cacheHits ?? 0} hits</div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#0e1020] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-[11px] text-slate-400">
                  <tr>
                    <th className="p-3">Proveedor</th>
                    <th className="p-3">Estado</th>
                    <th className="p-3">Tokens usados</th>
                    <th className="p-3">Límites (D / S / M)</th>
                    <th className="p-3">Solicitudes / Err</th>
                    <th className="p-3">Latencia</th>
                    <th className="p-3">Reinicio / Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {(pool?.providers || []).map((p) => (
                    <tr key={p.providerId} className="hover:bg-slate-900/40">
                      <td className="p-3">
                        <div className="font-semibold text-white">{p.label}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          P{p.priority} · Reserva {p.reservePct}% · {p.models[0] || '—'}
                        </div>
                      </td>
                      <td className="p-3">
                        <span className={`text-[10px] px-2 py-0.5 rounded-full border ${badgeClass(p.status)}`}>
                          {p.status}
                        </span>
                        {p.lastError && (
                          <div className="text-[10px] text-rose-300/80 mt-1 max-w-[180px] truncate" title={p.lastError}>
                            {p.lastError}
                          </div>
                        )}
                      </td>
                      <td className="p-3 font-mono">
                        <div>{p.tokensUsed.toLocaleString('es-AR')}</div>
                        {p.tokensRemaining !== null && (
                          <div className="text-[10px] text-emerald-400">
                            Rest: {p.tokensRemaining.toLocaleString('es-AR')}
                          </div>
                        )}
                      </td>
                      <td className="p-3 font-mono text-[11px]">
                        <div>
                          {((p.limitDaily || 0) / 1000).toFixed(0)}k /{' '}
                          {((p.limitWeekly || 0) / 1000).toFixed(0)}k /{' '}
                          {((p.limitMonthly || 0) / 1_000_000).toFixed(1)}M
                        </div>
                        <div className="text-[10px] text-slate-500">
                          ({p.limitSource === 'reported' ? 'reportado' : 'estimado'})
                        </div>
                      </td>
                      <td className="p-3 font-mono">
                        {p.requestsCount} / <span className="text-rose-300">{p.errorsCount}</span>
                      </td>
                      <td className="p-3 font-mono">{p.avgLatencyMs ? `${p.avgLatencyMs} ms` : '—'}</td>
                      <td className="p-3">
                        {p.resetAt && (
                          <div className="text-[10px] text-amber-300 mb-1">
                            {new Date(p.resetAt).toLocaleTimeString('es-AR')}
                          </div>
                        )}
                        {['cooldown', 'exhausted', 'circuit_open'].includes(p.status) && (
                          <button
                            onClick={() => void handlePoolReset(p.providerId)}
                            className="px-2 py-1 rounded bg-violet-600/25 border border-violet-500/40 text-[10px] text-violet-200"
                          >
                            Reactivar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* AGENTS */}
        {tab === 'agents' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {agents.map((a) => (
              <div key={a.id} className="rounded-xl border border-slate-800 bg-[#0e1020] p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-white">{a.name}</div>
                    <div className="text-[11px] text-violet-300/80">{a.identity}</div>
                  </div>
                  <span className={`text-[11px] px-2 py-0.5 rounded-full border ${badgeClass(a.status)}`}>
                    {a.status}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{a.objective}</p>
                <div className="text-[11px] text-slate-400 font-mono">
                  Modelo: {a.providerId}/{a.model} · ID: {a.id}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={() => void handleAgentAction(a, 'run')}
                    className="px-2.5 py-1 rounded-lg bg-violet-600/25 hover:bg-violet-600/40 border border-violet-500/40 text-xs text-violet-200 flex items-center gap-1"
                  >
                    <Play className="h-3 w-3" /> Ejecutar
                  </button>
                  <button
                    onClick={() => void handleAgentAction(a, a.status === 'paused' ? 'resume' : 'pause')}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1"
                  >
                    <Pause className="h-3 w-3" /> {a.status === 'paused' ? 'Reanudar' : 'Pausar'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* PROJECTS */}
        {tab === 'projects' && (
          <div className="space-y-4">
            {priorityRule && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>
                  {priorityRule.rule} Estado actual:{' '}
                  <strong>{priorityRule.canPromoteNext ? 'Habilitado para promover' : 'Bloqueado hasta 80%'}</strong>
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {projects.map((p) => (
                <div key={p.id} className="rounded-xl border border-slate-800 bg-[#0e1020] p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-bold text-white">
                      #{p.priorityRank} {p.name}
                    </div>
                    <span className={`text-[11px] px-2 py-0.5 rounded-full border ${badgeClass(p.status)}`}>
                      {p.status} · {p.progressPct}%
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">{p.objective}</p>
                  <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-violet-500 to-indigo-500"
                      style={{ width: `${Math.min(100, p.progressPct)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between pt-1 text-[11px] text-slate-400">
                    <span>Director: {p.directorAgentId}</span>
                    <a
                      href={`/api/projects?handoff=${encodeURIComponent(p.id)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-violet-300 hover:underline"
                    >
                      Ver HANDOFF.md
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ACTIVITY & QUEUE */}
        {tab === 'activity' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-800 bg-[#0e1020] p-4 space-y-3">
              <h2 className="text-sm font-bold text-white">Cola Cloud Bridge ({tasks.length})</h2>
              {tasks.length === 0 && (
                <p className="text-xs text-slate-500">Sin tareas registradas todavía.</p>
              )}
              {tasks.map((t) => (
                <div key={t.taskId} className="rounded-lg border border-slate-800 bg-[#080914] p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">{t.title}</span>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full border ${badgeClass(t.status)}`}>
                      {t.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Agente: {t.assignedAgentId} · Proyecto: {t.projectId} · Nivel {t.autonomyLevel}
                  </div>
                  {t.result && (
                    <div className="text-[11px] text-emerald-300/90 bg-emerald-950/30 p-2 rounded whitespace-pre-wrap">
                      {t.result.slice(0, 350)}
                    </div>
                  )}
                  {t.status === 'awaiting_approval' && (
                    <div className="flex gap-2 pt-1">
                      <button
                        onClick={() => void handleTaskApproval(t.taskId, 'approve')}
                        className="px-2.5 py-1 rounded bg-emerald-600/25 border border-emerald-500/40 text-[11px] text-emerald-200"
                      >
                        Aprobar
                      </button>
                      <button
                        onClick={() => void handleTaskApproval(t.taskId, 'cancel')}
                        className="px-2.5 py-1 rounded bg-rose-600/25 border border-rose-500/40 text-[11px] text-rose-200"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#0e1020] p-4 space-y-2">
              <h2 className="text-sm font-bold text-white">Registro Cronológico Real</h2>
              {(infra?.recentLogs || []).length === 0 && (
                <p className="text-xs text-slate-500">Sin eventos registrados todavía.</p>
              )}
              {(infra?.recentLogs || []).map((l) => (
                <div key={l.id} className="text-xs border-b border-slate-800/70 pb-2">
                  <span className="text-[10px] font-mono text-slate-500 mr-2">
                    {new Date(l.timestamp).toLocaleTimeString('es-AR')}
                  </span>
                  <span className="text-violet-300 font-semibold mr-1.5">[{l.source}]</span>
                  <span className={l.level === 'error' ? 'text-rose-300' : 'text-slate-200'}>
                    {l.message}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* COSTS */}
        {tab === 'costs' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded-xl border border-slate-800 bg-[#0e1020] p-4">
                <div className="text-[11px] text-slate-400">Llamadas registradas</div>
                <div className="text-2xl font-bold text-white mt-1">{usage?.totalCalls ?? 0}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0e1020] p-4">
                <div className="text-[11px] text-slate-400">Tokens hoy</div>
                <div className="text-2xl font-bold text-white mt-1">{usage?.dailyTokens ?? 0}</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0e1020] p-4">
                <div className="text-[11px] text-slate-400">Costo estimado hoy</div>
                <div className="text-2xl font-bold text-emerald-300 mt-1">
                  ${(usage?.dailyCostUsd ?? 0).toFixed(4)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0e1020] p-4">
                <div className="text-[11px] text-slate-400">Costo estimado mes</div>
                <div className="text-2xl font-bold text-emerald-300 mt-1">
                  ${(usage?.monthlyCostUsd ?? 0).toFixed(4)}
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0e1020] p-4">
              <h2 className="text-sm font-bold text-white mb-2">Consumo por Modelo (Reales)</h2>
              {Object.keys(usage?.byModel || {}).length === 0 ? (
                <p className="text-xs text-slate-500">
                  Sin consumo registrado aún. Las llamadas gratuitas se registran con costo $0.0000.
                </p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {Object.entries(usage!.byModel).map(([k, v]) => (
                    <div key={k} className="flex justify-between border-b border-slate-800/70 py-1.5">
                      <span className="font-mono text-violet-200">{k}</span>
                      <span className="text-slate-300">
                        {v.calls} llamadas · {v.tokens} tokens · ${v.costUsd.toFixed(4)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
