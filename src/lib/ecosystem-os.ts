import { appendLog, listAgents, saveAgents, storeGet, storeSet } from './cloud-store';
import type { AutonomousAgent } from './ecosystem-types';
import { enqueueBridgeTask, type AutonomyLevel, type BridgeTask } from './cloud-bridge';

export interface EcosystemProject {
  id: string;
  name: string;
  objective: string;
  status: 'active' | 'queued' | 'paused' | 'completed';
  priorityRank: number;
  progressPct: number;
  directorAgentId: string;
  assignedAgentIds: string[];
  budgetUsd: number;
  spentUsd: number;
  handoff: {
    currentState: string;
    lastChanges: string;
    pendingWork: string;
    issues: string;
    decisions: string;
    nextAction: string;
    updatedAt: number;
  };
}

export interface MemoryVaultState {
  version: number;
  updatedAt: number;
  global: {
    content: string;
    updatedAt: number;
    decisions: Array<{ id: string; date: string; summary: string; author: string }>;
  };
  projects: Record<string, { content: string; updatedAt: number }>;
  agents: Record<string, { content: string; updatedAt: number }>;
}

const PROJECTS_KEY = 'og:ecosystem:projects:v1';
const MEMORY_KEY = 'og:ecosystem:memory:v1';

const INITIAL_PROJECTS: EcosystemProject[] = [
  {
    id: 'opengravity-os',
    name: 'OpenGravity Ecosystem OS',
    objective: 'Centro de mando unificado (OpenGravity + OpenBot 24/7 + Obsidian + Cloud Bridge + Dashboard).',
    status: 'active',
    priorityRank: 1,
    progressPct: 82,
    directorAgentId: 'jarvis',
    assignedAgentIds: ['jarvis', 'spec-programador', 'spec-auditor'],
    budgetUsd: 10,
    spentUsd: 0,
    handoff: {
      currentState: 'Cloud Bridge, OpenBot Worker, Jarvis, Memoria 3 niveles y Dashboard operativo.',
      lastChanges: 'Implementación del protocolo idempotente Cloud Bridge y jerarquía multiagente.',
      pendingWork: 'Conectar credenciales de Redis/GCP para ejecución 24/7 en la nube.',
      issues: 'Sin bloqueos de código.',
      decisions: 'Modelos gratuitos primero; regla del 80% antes de promocionar siguiente proyecto.',
      nextAction: 'Verificar ejecución real Cloud Bridge <-> OpenBot.',
      updatedAt: 0,
    },
  },
  {
    id: 'jarvis',
    name: 'Jarvis',
    objective: 'Director General / Chief of Staff que coordina, delega y audita todos los proyectos.',
    status: 'active',
    priorityRank: 2,
    progressPct: 80,
    directorAgentId: 'jarvis',
    assignedAgentIds: ['jarvis'],
    budgetUsd: 5,
    spentUsd: 0,
    handoff: {
      currentState: 'Motor de delegación conectado a Cloud Bridge.',
      lastChanges: 'Estructura jerárquica con Directores y Especialistas.',
      pendingWork: 'Calibrar reportes diarios automáticos.',
      issues: 'Ninguno.',
      decisions: 'Jarvis delega siempre a especialistas; no ejecuta indiscriminadamente.',
      nextAction: 'Ejecutar primera delegación real.',
      updatedAt: 0,
    },
  },
  {
    id: 'sponsorya',
    name: 'SPONSORYA',
    objective: 'Plataforma de gestión y monetización de sponsors y oportunidades comerciales.',
    status: 'queued',
    priorityRank: 3,
    progressPct: 35,
    directorAgentId: 'dir-sponsorya',
    assignedAgentIds: ['dir-sponsorya', 'spec-investigador', 'spec-finanzas'],
    budgetUsd: 10,
    spentUsd: 0,
    handoff: {
      currentState: 'En cola prioritaria esperando hito 80% de proyecto activo.',
      lastChanges: 'Registrado en ecosistema central con memoria aislada.',
      pendingWork: 'Investigación de campañas activas y patrocinadores.',
      issues: 'Ninguno.',
      decisions: 'Memoria separada de otros negocios.',
      nextAction: 'Activar agente investigador de campañas.',
      updatedAt: 0,
    },
  },
  {
    id: 'fabrica-autonoma',
    name: 'Fábrica Autónoma',
    objective: 'Pipeline autónomo de producción, edición y publicación de video.',
    status: 'queued',
    priorityRank: 4,
    progressPct: 45,
    directorAgentId: 'dir-fabrica',
    assignedAgentIds: ['dir-fabrica', 'spec-contenido'],
    budgetUsd: 10,
    spentUsd: 0,
    handoff: {
      currentState: 'Watcher de Google Drive 01_CRUDOS configurado (Lun-Sáb 17:00-02:00 c/30m).',
      lastChanges: 'Separación estricta entre subida de originales y edición.',
      pendingWork: 'Activar ejecución programada con cron/worker.',
      issues: 'Ninguno.',
      decisions: 'Nunca modificar archivos originales.',
      nextAction: 'Validar detección de nuevos crudos sin duplicados.',
      updatedAt: 0,
    },
  },
  {
    id: 'matiascyt',
    name: 'MatiasCYT',
    objective: 'Canal principal: Finanzas, Emprendimiento e Inversiones.',
    status: 'queued',
    priorityRank: 5,
    progressPct: 50,
    directorAgentId: 'dir-youtube',
    assignedAgentIds: ['dir-youtube', 'spec-finanzas', 'spec-seo'],
    budgetUsd: 5,
    spentUsd: 0,
    handoff: {
      currentState: 'Línea editorial Finanzas separada de IA.',
      lastChanges: 'Motor de reviews y campañas de referidos integrado.',
      pendingWork: 'Verificar campañas activas de exchanges y fintech.',
      issues: 'Ninguno.',
      decisions: 'Nunca inventar recompensas ni campañas sin fuente oficial.',
      nextAction: 'Correr investigación semanal de fintech.',
      updatedAt: 0,
    },
  },
  {
    id: 'matiascyt-lab',
    name: 'MatiasCYT Lab',
    objective: 'Canal/Laboratorio: Inteligencia Artificial, Herramientas y Automatización.',
    status: 'queued',
    priorityRank: 6,
    progressPct: 50,
    directorAgentId: 'dir-youtube',
    assignedAgentIds: ['dir-youtube', 'spec-investigador', 'spec-contenido'],
    budgetUsd: 5,
    spentUsd: 0,
    handoff: {
      currentState: 'Línea editorial IA independiente.',
      lastChanges: 'Vault Obsidian conectado en estructura documental.',
      pendingWork: 'Curar lanzamientos de modelos gratuitos y agentes.',
      issues: 'Ninguno.',
      decisions: 'Priorizar reviews con utilidad real y potencial de búsqueda.',
      nextAction: 'Preparar lista de reviews IA de la semana.',
      updatedAt: 0,
    },
  },
  {
    id: 'edc-news',
    name: 'EDC NEWS',
    objective: 'Portal de noticias y análisis automatizado.',
    status: 'queued',
    priorityRank: 7,
    progressPct: 40,
    directorAgentId: 'dir-investigacion',
    assignedAgentIds: ['dir-investigacion', 'spec-investigador'],
    budgetUsd: 5,
    spentUsd: 0,
    handoff: {
      currentState: 'Registrado en ecosistema central.',
      lastChanges: 'Memoria de proyecto aislada.',
      pendingWork: 'Conectar resumen diario de novedades.',
      issues: 'Ninguno.',
      decisions: 'Diferenciar noticias de oportunidades de review.',
      nextAction: 'Definir fuentes verificadas.',
      updatedAt: 0,
    },
  },
  {
    id: 'ingreso-rapido',
    name: 'Ingreso Rápido',
    objective: 'Detección y validación de oportunidades de monetización ágil.',
    status: 'queued',
    priorityRank: 8,
    progressPct: 25,
    directorAgentId: 'dir-finanzas',
    assignedAgentIds: ['dir-finanzas', 'spec-finanzas'],
    budgetUsd: 5,
    spentUsd: 0,
    handoff: {
      currentState: 'En cola prioritaria.',
      lastChanges: 'Alta inicial en OpenGravity Ecosystem OS.',
      pendingWork: 'Evaluar campañas de referidos verificadas.',
      issues: 'Ninguno.',
      decisions: 'Requiere aprobación Nivel 3 para cualquier acción financiera.',
      nextAction: 'Esperar turno según regla del 80%.',
      updatedAt: 0,
    },
  },
  {
    id: 'gestor-contenido',
    name: 'Gestor de Contenido',
    objective: 'Planificación, guiones, títulos, SEO y miniaturas.',
    status: 'queued',
    priorityRank: 9,
    progressPct: 40,
    directorAgentId: 'dir-youtube',
    assignedAgentIds: ['dir-youtube', 'spec-contenido', 'spec-seo'],
    budgetUsd: 5,
    spentUsd: 0,
    handoff: {
      currentState: 'Integrado al calendario editorial.',
      lastChanges: 'Conectado a biblioteca de prompts en Obsidian.',
      pendingWork: 'Sincronizar backlog de guiones.',
      issues: 'Ninguno.',
      decisions: 'Separar líneas editoriales Finanzas vs IA.',
      nextAction: 'Revisar pipeline de guiones.',
      updatedAt: 0,
    },
  },
  {
    id: 'opportun-crisis',
    name: 'OPPORTUN-CRISIS',
    objective: 'Análisis de oportunidades en escenarios de volatilidad y crisis.',
    status: 'queued',
    priorityRank: 10,
    progressPct: 30,
    directorAgentId: 'dir-finanzas',
    assignedAgentIds: ['dir-finanzas', 'spec-finanzas'],
    budgetUsd: 5,
    spentUsd: 0,
    handoff: {
      currentState: 'En cola prioritaria.',
      lastChanges: 'Alta en ecosistema central.',
      pendingWork: 'Definir indicadores de monitoreo.',
      issues: 'Ninguno.',
      decisions: 'Memoria aislada.',
      nextAction: 'Esperar turno según regla del 80%.',
      updatedAt: 0,
    },
  },
  {
    id: 'stream-hoy',
    name: 'Stream Hoy',
    objective: 'Operación, horarios y difusión de streams en vivo.',
    status: 'queued',
    priorityRank: 11,
    progressPct: 35,
    directorAgentId: 'dir-automatizaciones',
    assignedAgentIds: ['dir-automatizaciones', 'spec-contenido'],
    budgetUsd: 5,
    spentUsd: 0,
    handoff: {
      currentState: 'En cola prioritaria.',
      lastChanges: 'Alta en ecosistema central.',
      pendingWork: 'Automatizar anuncios y clips post-stream.',
      issues: 'Ninguno.',
      decisions: 'Reutilizar material fijo de Google Drive.',
      nextAction: 'Esperar turno según regla del 80%.',
      updatedAt: 0,
    },
  },
];

export const INITIAL_HIERARCHICAL_AGENTS: Array<Omit<AutonomousAgent, 'createdAt' | 'updatedAt'>> = [
  {
    id: 'jarvis',
    name: 'Jarvis',
    identity: 'Director General / Chief of Staff / Orquestador de IA',
    objective: 'Recibir objetivos, dividir tareas, delegar a Directores y Especialistas, supervisar y reportar avances.',
    instructions: 'Nunca ejecutes todo vos mismo: analizá, dividí y delegá al especialista correcto. Respetá la regla del 80% entre proyectos y los niveles de autonomía.',
    providerId: 'free-pool',
    model: 'auto-free-best',
    tools: ['delegate', 'audit', 'report', 'memory_read'],
    memory: 'Director General del ecosistema OpenGravity.',
    schedule: '0 12 * * *',
    frequency: 'daily',
    status: 'active',
    budgetUsd: 5,
    spentUsd: 0,
    history: [],
  },
  {
    id: 'dir-sponsorya',
    name: 'Director de SPONSORYA',
    identity: 'Director de Proyecto — SPONSORYA',
    objective: 'Coordinar prospección de patrocinadores, campañas de afiliados y monetización comercial.',
    instructions: 'Mantené aislada la memoria de SPONSORYA y verificá toda fuente oficial antes de reportar una campaña.',
    providerId: 'free-pool',
    model: 'auto-free-best',
    tools: ['research', 'report'],
    memory: 'Responsable de SPONSORYA.',
    schedule: '0 14 * * 1-5',
    frequency: 'daily',
    status: 'scheduled',
    budgetUsd: 5,
    spentUsd: 0,
    history: [],
  },
  {
    id: 'dir-fabrica',
    name: 'Director de Fábrica Autónoma',
    identity: 'Director de Proyecto — Producción y Edición',
    objective: 'Supervisar subida de crudos a Drive, cola de edición y entrega sin modificar originales.',
    instructions: 'La subida es independiente de la edición. Nunca modificar ni borrar archivos originales.',
    providerId: 'free-pool',
    model: 'auto-free-fast',
    tools: ['drive_watch', 'report'],
    memory: 'Responsable de Fábrica Autónoma.',
    schedule: '*/30 17-23 * * 1-6',
    frequency: 'hourly',
    status: 'scheduled',
    budgetUsd: 5,
    spentUsd: 0,
    history: [],
  },
  {
    id: 'dir-youtube',
    name: 'Director de YouTube',
    identity: 'Director Editorial — MatiasCYT y MatiasCYT Lab',
    objective: 'Mantener separadas las líneas Finanzas vs IA y aprobar guiones, títulos, SEO y reviews.',
    instructions: 'No confundir noticias con oportunidades de review. Separar Finanzas de IA.',
    providerId: 'free-pool',
    model: 'auto-free-best',
    tools: ['research', 'content', 'seo'],
    memory: 'Responsable editorial de YouTube.',
    schedule: '0 15 * * *',
    frequency: 'daily',
    status: 'scheduled',
    budgetUsd: 5,
    spentUsd: 0,
    history: [],
  },
  {
    id: 'dir-finanzas',
    name: 'Director de Finanzas',
    identity: 'Director de Proyecto — Finanzas e Inversiones',
    objective: 'Analizar exchanges, wallets, fintech, brokers y campañas de referidos verificadas.',
    instructions: 'Nivel 3 en operaciones financieras: nunca ejecutar acciones con dinero sin aprobación explícita.',
    providerId: 'free-pool',
    model: 'auto-free-best',
    tools: ['research', 'analysis'],
    memory: 'Responsable de Finanzas.',
    schedule: '0 13 * * 1-5',
    frequency: 'daily',
    status: 'scheduled',
    budgetUsd: 5,
    spentUsd: 0,
    history: [],
  },
  {
    id: 'dir-investigacion',
    name: 'Director de Investigación',
    identity: 'Director de Inteligencia y Tendencias',
    objective: 'Detectar novedades reales de IA, herramientas SaaS y plataformas con potencial de review.',
    instructions: 'Contrastá fuentes oficiales y diferenciá campañas activas de no confirmadas.',
    providerId: 'free-pool',
    model: 'auto-free-best',
    tools: ['research', 'report'],
    memory: 'Responsable de Investigación.',
    schedule: '0 11 * * *',
    frequency: 'daily',
    status: 'scheduled',
    budgetUsd: 5,
    spentUsd: 0,
    history: [],
  },
  {
    id: 'dir-automatizaciones',
    name: 'Director de Automatizaciones',
    identity: 'Director de Infraestructura y Flujos 24/7',
    objective: 'Vigilar Cloud Bridge, OpenBot, crons, sincronización Obsidian y alertas de fallos.',
    instructions: 'Garantizá idempotencia y cero ejecuciones duplicadas ante reconexiones.',
    providerId: 'free-pool',
    model: 'auto-free-fast',
    tools: ['monitor', 'sync', 'report'],
    memory: 'Responsable de Automatizaciones.',
    schedule: '0 */6 * * *',
    frequency: 'hourly',
    status: 'active',
    budgetUsd: 5,
    spentUsd: 0,
    history: [],
  },
  {
    id: 'spec-investigador',
    name: 'Especialista Investigador',
    identity: 'Agente Especialista — Investigación y Fuentes',
    objective: 'Investigar plataformas, modelos de IA, exchanges y campañas verificadas.',
    instructions: 'Incluí siempre URL oficial, fecha de verificación y nivel de certeza.',
    providerId: 'free-pool',
    model: 'auto-free-best',
    tools: ['research'],
    memory: '',
    schedule: '0 12 * * *',
    frequency: 'manual',
    status: 'waiting',
    budgetUsd: 3,
    spentUsd: 0,
    history: [],
  },
  {
    id: 'spec-programador',
    name: 'Especialista Programador',
    identity: 'Agente Especialista — Ingeniería de Software',
    objective: 'Implementar código limpio, APIs, automatizaciones y fixes sin romper funciones existentes.',
    instructions: 'Regla de preservación: nunca modificar código estable sin necesidad técnica ni pruebas.',
    providerId: 'free-pool',
    model: 'auto-free-coding',
    tools: ['code', 'test'],
    memory: '',
    schedule: '0 12 * * *',
    frequency: 'manual',
    status: 'waiting',
    budgetUsd: 5,
    spentUsd: 0,
    history: [],
  },
  {
    id: 'spec-finanzas',
    name: 'Especialista Analista Financiero',
    identity: 'Agente Especialista — Fintech, Crypto y Referidos',
    objective: 'Evaluar plataformas financieras, comisiones, países habilitados y programas de referidos.',
    instructions: 'Nunca inventar recompensas. Clasificar siempre: activa_verificada, con_condiciones, no_confirmada o finalizada.',
    providerId: 'free-pool',
    model: 'auto-free-best',
    tools: ['analysis'],
    memory: '',
    schedule: '0 12 * * *',
    frequency: 'manual',
    status: 'waiting',
    budgetUsd: 3,
    spentUsd: 0,
    history: [],
  },
  {
    id: 'spec-contenido',
    name: 'Especialista Creador de Contenido',
    identity: 'Agente Especialista — Guiones, Reviews y Hooks',
    objective: 'Preparar guiones de YouTube, reviews de 10 puntos, títulos y propuestas de miniaturas.',
    instructions: 'Mantener tono directo, estructura de retención y cero relleno.',
    providerId: 'free-pool',
    model: 'auto-free-best',
    tools: ['writing'],
    memory: '',
    schedule: '0 12 * * *',
    frequency: 'manual',
    status: 'waiting',
    budgetUsd: 3,
    spentUsd: 0,
    history: [],
  },
  {
    id: 'spec-auditor',
    name: 'Especialista Auditor y Tester',
    identity: 'Agente Especialista — QA, Seguridad y Regresión',
    objective: 'Auditar entregables, validar seguridad, detectar datos ficticios y verificar pruebas reales.',
    instructions: 'Nunca aprobar un entregable sin evidencia verificable de ejecución.',
    providerId: 'free-pool',
    model: 'auto-free-coding',
    tools: ['audit', 'test'],
    memory: '',
    schedule: '0 12 * * *',
    frequency: 'manual',
    status: 'waiting',
    budgetUsd: 3,
    spentUsd: 0,
    history: [],
  },
];

export async function ensureEcosystemBootstrapped(): Promise<{
  projects: EcosystemProject[];
  agents: AutonomousAgent[];
}> {
  let projects = await storeGet<EcosystemProject[]>(PROJECTS_KEY, []);
  if (projects.length === 0) {
    const now = Date.now();
    projects = INITIAL_PROJECTS.map((p) => ({
      ...p,
      handoff: { ...p.handoff, updatedAt: now },
    }));
    await storeSet(PROJECTS_KEY, projects);
  }

  let agents = await listAgents();
  if (agents.length === 0) {
    const now = Date.now();
    agents = INITIAL_HIERARCHICAL_AGENTS.map((a) => ({
      ...a,
      createdAt: now,
      updatedAt: now,
    }));
    await saveAgents(agents);
  }

  return { projects, agents };
}

export async function getProjects(): Promise<EcosystemProject[]> {
  const { projects } = await ensureEcosystemBootstrapped();
  return projects;
}

export async function saveProjects(projects: EcosystemProject[]): Promise<boolean> {
  return storeSet(PROJECTS_KEY, projects);
}

/**
 * Regla del 80%: el proyecto prioritario activo debe alcanzar >= 80% antes de promover otro.
 */
export function evaluatePriorityRule(projects: EcosystemProject[]) {
  const active = projects
    .filter((p) => p.status === 'active')
    .sort((a, b) => a.priorityRank - b.priorityRank);
  const lead = active[0] || null;
  const canPromoteNext = !lead || lead.progressPct >= 80;
  return {
    leadProject: lead ? { id: lead.id, name: lead.name, progressPct: lead.progressPct } : null,
    canPromoteNext,
    rule: 'El proyecto prioritario debe alcanzar >= 80% antes de promover el siguiente a ejecución prioritaria.',
  };
}

export async function getThreeLevelMemory(): Promise<MemoryVaultState> {
  return storeGet<MemoryVaultState>(MEMORY_KEY, {
    version: 1,
    updatedAt: Date.now(),
    global: {
      content:
        'OpenGravity Ecosystem OS — Centro de mando unificado (OpenGravity + OpenBot 24/7 + Obsidian + Cloud Bridge). Priorizar modelos gratuitos primero, preservar lo que funciona y mantener memorias separadas por proyecto.',
      updatedAt: Date.now(),
      decisions: [
        {
          id: 'dec_init',
          date: '2026-12-10',
          summary: 'Arquitectura híbrida unificada con Cloud Bridge idempotente y regla del 80% de proyectos.',
          author: 'Matías / CTO',
        },
      ],
    },
    projects: {},
    agents: {},
  });
}

export async function updateThreeLevelMemory(params: {
  level: 'global' | 'project' | 'agent';
  targetId?: string;
  content: string;
  actor: string;
  decisionSummary?: string;
}): Promise<{ ok: boolean; memory?: MemoryVaultState; error?: string }> {
  // Seguridad: agentes no pueden sobrescribir memoria global sin rol owner/jarvis
  if (params.level === 'global' && params.actor !== 'owner' && params.actor !== 'jarvis') {
    return {
      ok: false,
      error: 'Permiso denegado: solo el propietario o Jarvis pueden modificar la memoria global.',
    };
  }

  const mem = await getThreeLevelMemory();
  const now = Date.now();
  if (params.level === 'global') {
    mem.global.content = params.content;
    mem.global.updatedAt = now;
    if (params.decisionSummary) {
      mem.global.decisions.unshift({
        id: `dec_${now}`,
        date: new Date(now).toISOString().slice(0, 10),
        summary: params.decisionSummary,
        author: params.actor,
      });
    }
  } else if (params.level === 'project' && params.targetId) {
    mem.projects[params.targetId] = { content: params.content, updatedAt: now };
  } else if (params.level === 'agent' && params.targetId) {
    mem.agents[params.targetId] = { content: params.content, updatedAt: now };
  } else {
    return { ok: false, error: 'Falta targetId para memoria de proyecto o agente.' };
  }

  mem.version += 1;
  mem.updatedAt = now;
  await storeSet(MEMORY_KEY, mem);
  await appendLog('cloud', 'info', `Memoria [${params.level}${params.targetId ? ':' + params.targetId : ''}] actualizada por ${params.actor}`);
  return { ok: true, memory: mem };
}

export function buildContextoUnificadoMarkdown(
  memory: MemoryVaultState,
  projects: EcosystemProject[],
  agents: AutonomousAgent[]
): string {
  const lines = [
    '# CONTEXTO_UNIFICADO_WEB.md',
    '',
    `> Generado automáticamente por **OpenGravity Ecosystem OS** · Versión memoria v${memory.version} · ${new Date().toISOString()}`,
    '> Archivo puente para compartir contexto real y actualizado con OpenGravity, ChatGPT, Gemini, Grok y Obsidian (`D:\\YOUTUBE\\IA LAB\\SegundoCerebro`).',
    '',
    '## 1. Memoria Global del Ecosistema',
    memory.global.content,
    '',
    '## 2. Proyectos Activos y Prioridad (Regla del 80%)',
    ...projects.map(
      (p) =>
        `- **#${p.priorityRank} ${p.name}** (${p.status} · ${p.progressPct}%) — Director: \`${p.directorAgentId}\` — Próxima acción: ${p.handoff.nextAction}`
    ),
    '',
    '## 3. Jerarquía de Agentes',
    ...agents.map(
      (a) => `- **${a.name}** (\`${a.id}\`) [${a.status}] — Modelo: \`${a.providerId}/${a.model}\` — ${a.objective}`
    ),
    '',
    '## 4. Decisiones Recientes',
    ...memory.global.decisions.slice(0, 10).map((d) => `- [${d.date}] (${d.author}) ${d.summary}`),
    '',
  ];
  return lines.join('\n');
}

/**
 * Jarvis: recibe un objetivo, selecciona el especialista adecuado y delega en Cloud Bridge.
 */
export async function jarvisDelegateObjective(params: {
  objective: string;
  projectId?: string;
  autonomyLevel?: AutonomyLevel;
  priority?: BridgeTask['priority'];
  idempotencyKey?: string;
}): Promise<{
  ok: boolean;
  delegatedTo: string;
  category: BridgeTask['taskCategory'];
  task: BridgeTask;
  deduplicated: boolean;
}> {
  await ensureEcosystemBootstrapped();
  const lower = params.objective.toLowerCase();

  let category: BridgeTask['taskCategory'] = 'research';
  let specialistId = 'spec-investigador';

  if (/c[oó]digo|api|bug|error|deploy|script|program|build|test/.test(lower)) {
    category = 'coding';
    specialistId = 'spec-programador';
  } else if (/finanz|crypto|cripto|exchange|wallet|referid|fintech|broker|d[oó]lar/.test(lower)) {
    category = 'analysis';
    specialistId = 'spec-finanzas';
  } else if (/guion|video|youtube|review|t[ií]tulo|seo|miniatura|contenido|reel/.test(lower)) {
    category = 'writing';
    specialistId = 'spec-contenido';
  } else if (/audit|seguridad|revis|regresi[oó]n|verificar/.test(lower)) {
    category = 'reasoning';
    specialistId = 'spec-auditor';
  } else if (/drive|cron|automat|sync|worker|obsidian/.test(lower)) {
    category = 'automation';
    specialistId = 'dir-automatizaciones';
  }

  // Enrutamiento inteligente: Modelos gratuitos primero según categoría
  const modelForCategory =
    category === 'coding'
      ? 'auto-free-coding'
      : category === 'automation'
        ? 'auto-free-fast'
        : 'auto-free-best';

  const res = await enqueueBridgeTask({
    idempotencyKey: params.idempotencyKey,
    title: params.objective.slice(0, 72),
    instruction: params.objective,
    projectId: params.projectId || 'opengravity-os',
    assignedAgentId: specialistId,
    assignedBy: 'jarvis',
    taskCategory: category,
    autonomyLevel: params.autonomyLevel ?? 1,
    priority: params.priority || 'normal',
    providerId: 'free-pool',
    model: modelForCategory,
  });

  await appendLog(
    'cloud',
    'info',
    `Jarvis delegó "${res.task.title}" a ${specialistId} (${category} -> free-pool/${modelForCategory})`,
    { taskId: res.task.taskId }
  );

  return {
    ok: true,
    delegatedTo: specialistId,
    category,
    task: res.task,
    deduplicated: res.deduplicated,
  };
}
