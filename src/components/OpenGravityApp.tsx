'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  Sparkles,
  FolderOpen,
  FileCode2,
  Plus,
  Trash2,
  Settings,
  Send,
  Play,
  Eye,
  Code2,
  BookOpen,
  Brain,
  Sliders,
  LogOut,
  RefreshCw,
  Check,
  X,
  Download,
  Cpu,
  KeyRound,
  Layers,
  Wand2,
} from 'lucide-react';
import { PROVIDER_CATALOG, type ProviderKind } from '@/lib/providers';
import {
  DEFAULT_PERSONAS,
  buildLivePreviewHtml,
  createDefaultProject,
  parseFileOperations,
  type ChatTurn,
  type CustomProviderEntry,
  type FileOperation,
  type ProjectWorkspace,
  type ProviderUserConfig,
} from '@/lib/workspace-store';

const STORAGE_PROJECTS_KEY = 'og_web_projects_v1';
const STORAGE_SETTINGS_KEY = 'og_web_settings_v1';

interface SavedSettings {
  activeProviderId: string;
  activeModel: string;
  personaId: string;
  customSystemPrompt: string;
  temperature: number;
  maxTokens: number;
  autoApplyEdits: boolean;
  providerConfigs: Record<string, ProviderUserConfig>;
  customProviders: CustomProviderEntry[];
}

const DEFAULT_SETTINGS: SavedSettings = {
  activeProviderId: 'gemini',
  activeModel: 'gemini-2.5-flash',
  personaId: 'architect',
  customSystemPrompt: '',
  temperature: 0.4,
  maxTokens: 4096,
  autoApplyEdits: true,
  providerConfigs: {},
  customProviders: [],
};

export default function OpenGravityApp() {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);

  // Projects & Workspace
  const [projects, setProjects] = useState<ProjectWorkspace[]>([
    createDefaultProject('Mi Proyecto', 'proj_default'),
  ]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [activeFilePath, setActiveFilePath] = useState<string>('index.html');
  const [leftTab, setLeftTab] = useState<'files' | 'rules' | 'memory'>('files');
  const [centerMode, setCenterMode] = useState<'code' | 'split' | 'preview'>('split');

  // New file / project inputs
  const [newFileName, setNewFileName] = useState('');
  const [showNewFile, setShowNewFile] = useState(false);

  // Settings & AI Providers
  const [settings, setSettings] = useState<SavedSettings>(DEFAULT_SETTINGS);
  const [serverConfigured, setServerConfigured] = useState<Record<string, boolean>>({});
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'providers' | 'custom' | 'agent'>('providers');
  const [selectedConfigProviderId, setSelectedConfigProviderId] = useState<string>('gemini');
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [newCustomModelInput, setNewCustomModelInput] = useState('');

  // Custom provider form
  const [cpLabel, setCpLabel] = useState('');
  const [cpKind, setCpKind] = useState<ProviderKind>('openai');
  const [cpBaseUrl, setCpBaseUrl] = useState('');
  const [cpApiKey, setCpApiKey] = useState('');
  const [cpModels, setCpModels] = useState('');

  // Chat
  const [promptInput, setPromptInput] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState('');
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Hydrate from localStorage
  useEffect(() => {
    try {
      const rawProjects = localStorage.getItem(STORAGE_PROJECTS_KEY);
      if (rawProjects) {
        const parsed = JSON.parse(rawProjects) as ProjectWorkspace[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setProjects(parsed);
          setActiveProjectId(parsed[0].id);
          setActiveFilePath(parsed[0].files[0]?.path || '');
        }
      }
      const rawSettings = localStorage.getItem(STORAGE_SETTINGS_KEY);
      if (rawSettings) {
        setSettings((prev) => ({ ...prev, ...JSON.parse(rawSettings) }));
      }
    } catch {
      // ignore storage errors
    }
    setHydrated(true);

    fetch('/api/models')
      .then((r) => r.json())
      .then((d) => {
        if (d.serverConfigured) setServerConfigured(d.serverConfigured);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_PROJECTS_KEY, JSON.stringify(projects));
    } catch {
      // ignore quota
    }
  }, [projects, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore quota
    }
  }, [settings, hydrated]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );

  const activeFile = useMemo(
    () => activeProject.files.find((f) => f.path === activeFilePath) || activeProject.files[0],
    [activeProject, activeFilePath]
  );

  // Combined list of catalog + user custom providers
  const allProviders = useMemo(() => {
    const customMapped = settings.customProviders.map((cp) => ({
      id: cp.id,
      label: cp.label,
      kind: cp.kind,
      baseUrl: cp.baseUrl,
      envKey: null as string | null,
      defaultModels: cp.models,
      note: 'Proveedor personalizado por el usuario',
      isUserCustom: true,
      apiKey: cp.apiKey,
    }));
    return [
      ...PROVIDER_CATALOG.map((p) => ({ ...p, isUserCustom: false, apiKey: '' })),
      ...customMapped,
    ];
  }, [settings.customProviders]);

  const activeProvider = useMemo(
    () => allProviders.find((p) => p.id === settings.activeProviderId) || allProviders[0],
    [allProviders, settings.activeProviderId]
  );

  const activeProviderModels = useMemo(() => {
    const cfg = settings.providerConfigs[activeProvider.id];
    const set = new Set<string>([
      ...(cfg?.customModels || []),
      ...(cfg?.fetchedModels || []),
      ...(activeProvider.defaultModels || []),
    ]);
    return Array.from(set).filter(Boolean);
  }, [activeProvider, settings.providerConfigs]);

  const previewHtml = useMemo(
    () => buildLivePreviewHtml(activeProject.files),
    [activeProject.files]
  );

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeProject.messages.length, sending]);

  function updateActiveProject(updater: (proj: ProjectWorkspace) => ProjectWorkspace) {
    setProjects((prev) => prev.map((p) => (p.id === activeProject.id ? updater(p) : p)));
  }

  function handleFileContentChange(newContent: string) {
    if (!activeFile) return;
    updateActiveProject((proj) => ({
      ...proj,
      files: proj.files.map((f) =>
        f.path === activeFile.path ? { ...f, content: newContent, updatedAt: Date.now() } : f
      ),
    }));
  }

  function handleCreateFile(e: React.FormEvent) {
    e.preventDefault();
    const clean = newFileName.trim().replace(/^\/+/, '');
    if (!clean) return;
    if (activeProject.files.some((f) => f.path === clean)) {
      setActiveFilePath(clean);
      setNewFileName('');
      setShowNewFile(false);
      return;
    }
    updateActiveProject((proj) => ({
      ...proj,
      files: [...proj.files, { path: clean, content: '', updatedAt: Date.now() }],
    }));
    setActiveFilePath(clean);
    setNewFileName('');
    setShowNewFile(false);
  }

  function handleDeleteFile(path: string) {
    updateActiveProject((proj) => {
      const remaining = proj.files.filter((f) => f.path !== path);
      return { ...proj, files: remaining };
    });
    if (activeFilePath === path) {
      const next = activeProject.files.find((f) => f.path !== path);
      setActiveFilePath(next?.path || '');
    }
  }

  function applyFileOperations(ops: FileOperation[], turnId?: string) {
    if (ops.length === 0) return;
    updateActiveProject((proj) => {
      let nextFiles = [...proj.files];
      for (const op of ops) {
        if (op.type === 'delete') {
          nextFiles = nextFiles.filter((f) => f.path !== op.path);
        } else if (op.type === 'write') {
          const idx = nextFiles.findIndex((f) => f.path === op.path);
          if (idx >= 0) {
            nextFiles[idx] = { ...nextFiles[idx], content: op.content ?? '', updatedAt: Date.now() };
          } else {
            nextFiles.push({ path: op.path, content: op.content ?? '', updatedAt: Date.now() });
          }
        }
      }
      return {
        ...proj,
        files: nextFiles,
        messages: turnId
          ? proj.messages.map((m) => (m.id === turnId ? { ...m, appliedOps: true } : m))
          : proj.messages,
      };
    });
    const firstWrite = ops.find((o) => o.type === 'write');
    if (firstWrite) setActiveFilePath(firstWrite.path);
  }

  function updateProviderConfig(providerId: string, patch: Partial<ProviderUserConfig>) {
    setSettings((prev) => {
      const existing = prev.providerConfigs[providerId] || { apiKey: '', customModels: [] };
      return {
        ...prev,
        providerConfigs: {
          ...prev.providerConfigs,
          [providerId]: { ...existing, ...patch },
        },
      };
    });
  }

  async function handleFetchLiveModels(providerId: string) {
    setFetchingModels(true);
    setFetchError('');
    try {
      const prov = allProviders.find((p) => p.id === providerId);
      if (!prov) return;
      const cfg = settings.providerConfigs[providerId];
      const apiKey = cfg?.apiKey || (prov.isUserCustom ? prov.apiKey : '');
      const baseUrl = cfg?.baseUrl || prov.baseUrl;
      let extraHeaders: Record<string, string> | undefined;
      if (cfg?.extraHeadersJson?.trim()) {
        try {
          extraHeaders = JSON.parse(cfg.extraHeadersJson);
        } catch {
          // ignore invalid json
        }
      }

      const res = await fetch('/api/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: prov.id,
          kind: prov.kind,
          baseUrl,
          apiKey,
          extraHeaders,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFetchError(data.error || 'No se pudieron obtener los modelos.');
      } else if (Array.isArray(data.models)) {
        updateProviderConfig(providerId, { fetchedModels: data.models });
      }
    } catch {
      setFetchError('Error de red al consultar modelos.');
    } finally {
      setFetchingModels(false);
    }
  }

  function handleAddCustomModel(providerId: string) {
    const model = newCustomModelInput.trim();
    if (!model) return;
    const existing = settings.providerConfigs[providerId]?.customModels || [];
    if (!existing.includes(model)) {
      updateProviderConfig(providerId, { customModels: [model, ...existing] });
    }
    setNewCustomModelInput('');
  }

  function handleAddCustomProvider(e: React.FormEvent) {
    e.preventDefault();
    if (!cpLabel.trim() || !cpBaseUrl.trim()) return;
    const id = `custom_${Date.now()}`;
    const models = cpModels
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const entry: CustomProviderEntry = {
      id,
      label: cpLabel.trim(),
      kind: cpKind,
      baseUrl: cpBaseUrl.trim().replace(/\/+$/, ''),
      apiKey: cpApiKey.trim(),
      models: models.length > 0 ? models : ['custom-model'],
    };
    setSettings((prev) => ({
      ...prev,
      customProviders: [...prev.customProviders, entry],
      activeProviderId: id,
      activeModel: entry.models[0],
    }));
    setCpLabel('');
    setCpBaseUrl('');
    setCpApiKey('');
    setCpModels('');
  }

  async function handleSendPrompt(e?: React.FormEvent) {
    e?.preventDefault();
    const text = promptInput.trim();
    if (!text || sending) return;

    setChatError('');
    setPromptInput('');
    const userTurn: ChatTurn = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: Date.now(),
    };
    const nextHistory = [...activeProject.messages, userTurn];
    updateActiveProject((proj) => ({ ...proj, messages: nextHistory }));
    setSending(true);

    try {
      const persona = DEFAULT_PERSONAS.find((p) => p.id === settings.personaId) || DEFAULT_PERSONAS[0];
      const filesContext = activeProject.files
        .map((f) => `--- ARCHIVO: ${f.path} ---\n${f.content}\n--- FIN ${f.path} ---`)
        .join('\n\n');

      const systemPrompt = [
        persona.prompt,
        settings.customSystemPrompt.trim(),
        activeProject.rules.trim() ? `REGLAS DEL PROYECTO:\n${activeProject.rules}` : '',
        activeProject.skills.trim() ? `SKILLS ACTIVOS:\n${activeProject.skills}` : '',
        activeProject.memory.trim() ? `MEMORIA DEL PROYECTO:\n${activeProject.memory}` : '',
        `HERRAMIENTAS DE EDICIÓN DE ARCHIVOS:
Cuando quieras crear o modificar un archivo del workspace, usá exactamente este formato (podés incluir varios bloques en la misma respuesta):
<<<FILE:ruta/del/archivo.ext>>>
contenido completo del archivo aquí
<<<END_FILE>>>
Para eliminar un archivo usá:
<<<DELETE:ruta/del/archivo.ext>>>`,
        `ARCHIVOS ACTUALES DEL WORKSPACE (${activeProject.name}):\n${filesContext}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const cfg = settings.providerConfigs[activeProvider.id];
      const apiKey = cfg?.apiKey || (activeProvider.isUserCustom ? activeProvider.apiKey : '');
      const baseUrl = cfg?.baseUrl || activeProvider.baseUrl;
      let extraHeaders: Record<string, string> | undefined;
      if (cfg?.extraHeadersJson?.trim()) {
        try {
          extraHeaders = JSON.parse(cfg.extraHeadersJson);
        } catch {
          // ignore
        }
      }

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: activeProvider.id,
          kind: activeProvider.kind,
          baseUrl,
          apiKey,
          extraHeaders,
          model: settings.activeModel,
          temperature: settings.temperature,
          maxTokens: settings.maxTokens,
          messages: [
            { role: 'system', content: systemPrompt },
            ...nextHistory.slice(-16).map((m) => ({ role: m.role, content: m.content })),
          ],
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setChatError(data.error || 'Error ejecutando el agente.');
      } else {
        const replyText = String(data.content || '');
        const fileOps = parseFileOperations(replyText);
        const turnId = `a_${Date.now()}`;
        const assistantTurn: ChatTurn = {
          id: turnId,
          role: 'assistant',
          content: replyText,
          timestamp: Date.now(),
          providerId: activeProvider.id,
          model: settings.activeModel,
          fileOps,
          appliedOps: settings.autoApplyEdits && fileOps.length > 0,
        };
        updateActiveProject((proj) => ({
          ...proj,
          messages: [...proj.messages, assistantTurn],
        }));
        if (settings.autoApplyEdits && fileOps.length > 0) {
          applyFileOperations(fileOps, turnId);
        }
      }
    } catch {
      setChatError('Error de conexión con /api/chat.');
    } finally {
      setSending(false);
    }
  }

  function handleExportProject() {
    const blob = new Blob([JSON.stringify(activeProject, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject.name.toLowerCase().replace(/\s+/g, '-')}-opengravity.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  }

  const configProvider =
    allProviders.find((p) => p.id === selectedConfigProviderId) || allProviders[0];
  const configProviderState = settings.providerConfigs[configProvider.id] || {
    apiKey: '',
    customModels: [],
  };

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#070812] text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="h-12 shrink-0 border-b border-violet-500/20 bg-[#0c0d1b]/95 backdrop-blur px-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center shadow shadow-violet-500/30 shrink-0">
            <Sparkles className="h-4 w-4 text-white" />
          </div>
          <span className="font-bold text-sm tracking-tight text-white">OpenGravity</span>
          <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 border border-violet-500/30">
            Web Cloud
          </span>

          <div className="h-4 w-px bg-slate-700/70 mx-1" />

          {/* Project Selector */}
          <select
            value={activeProject.id}
            onChange={(e) => {
              const p = projects.find((x) => x.id === e.target.value);
              if (p) {
                setActiveProjectId(p.id);
                setActiveFilePath(p.files[0]?.path || '');
              }
            }}
            className="bg-[#121427] border border-slate-700/70 rounded-lg px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            onClick={() => {
              const name = prompt('Nombre del nuevo proyecto:');
              if (!name?.trim()) return;
              const proj = createDefaultProject(name.trim());
              setProjects((prev) => [proj, ...prev]);
              setActiveProjectId(proj.id);
              setActiveFilePath(proj.files[0]?.path || '');
            }}
            title="Nuevo proyecto"
            className="p-1.5 rounded-lg bg-[#121427] hover:bg-violet-600/25 border border-slate-700/70 text-slate-300 hover:text-white transition"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Center: Quick Provider + Model Selector */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 bg-[#121427] border border-violet-500/30 rounded-lg px-2 py-1">
            <Cpu className="h-3.5 w-3.5 text-violet-400" />
            <select
              value={settings.activeProviderId}
              onChange={(e) => {
                const nextId = e.target.value;
                const nextProv = allProviders.find((p) => p.id === nextId);
                const nextCfg = settings.providerConfigs[nextId];
                const firstModel =
                  nextCfg?.customModels?.[0] ||
                  nextCfg?.fetchedModels?.[0] ||
                  nextProv?.defaultModels?.[0] ||
                  '';
                setSettings((prev) => ({
                  ...prev,
                  activeProviderId: nextId,
                  activeModel: firstModel,
                }));
              }}
              className="bg-transparent text-xs font-medium text-violet-200 focus:outline-none"
            >
              {allProviders.map((p) => (
                <option key={p.id} value={p.id} className="bg-[#0e1020]">
                  {p.label}
                </option>
              ))}
            </select>
            <span className="text-slate-600">/</span>
            <select
              value={settings.activeModel}
              onChange={(e) => setSettings((prev) => ({ ...prev, activeModel: e.target.value }))}
              className="bg-transparent text-xs text-slate-200 max-w-[190px] focus:outline-none"
            >
              {!activeProviderModels.includes(settings.activeModel) && settings.activeModel && (
                <option value={settings.activeModel} className="bg-[#0e1020]">
                  {settings.activeModel}
                </option>
              )}
              {activeProviderModels.map((m) => (
                <option key={m} value={m} className="bg-[#0e1020]">
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center rounded-lg bg-[#121427] border border-slate-700/70 p-0.5 text-xs">
            <button
              onClick={() => setCenterMode('code')}
              className={`px-2 py-1 rounded-md flex items-center gap-1 ${
                centerMode === 'code' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" /> Código
            </button>
            <button
              onClick={() => setCenterMode('split')}
              className={`px-2 py-1 rounded-md flex items-center gap-1 ${
                centerMode === 'split' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Layers className="h-3.5 w-3.5" /> Split
            </button>
            <button
              onClick={() => setCenterMode('preview')}
              className={`px-2 py-1 rounded-md flex items-center gap-1 ${
                centerMode === 'preview' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Eye className="h-3.5 w-3.5" /> Preview
            </button>
          </div>

          <button
            onClick={handleExportProject}
            title="Exportar proyecto JSON"
            className="p-1.5 rounded-lg bg-[#121427] hover:bg-slate-800 border border-slate-700/70 text-slate-300"
          >
            <Download className="h-4 w-4" />
          </button>
          <button
            onClick={() => setShowSettings(true)}
            className="px-2.5 py-1.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/40 text-violet-200 text-xs font-medium flex items-center gap-1.5 transition"
          >
            <Settings className="h-3.5 w-3.5" /> Modelos y API
          </button>
          <button
            onClick={handleLogout}
            title="Cerrar sesión"
            className="p-1.5 rounded-lg bg-[#121427] hover:bg-rose-500/20 border border-slate-700/70 text-slate-400 hover:text-rose-300 transition"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main 3-Pane Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Sidebar */}
        <aside className="w-60 shrink-0 border-r border-violet-500/15 bg-[#0a0b16] flex flex-col">
          <div className="flex border-b border-slate-800/80 text-xs">
            <button
              onClick={() => setLeftTab('files')}
              className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition ${
                leftTab === 'files'
                  ? 'border-violet-500 text-violet-300 bg-violet-500/5'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5" /> Archivos
            </button>
            <button
              onClick={() => setLeftTab('rules')}
              className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition ${
                leftTab === 'rules'
                  ? 'border-violet-500 text-violet-300 bg-violet-500/5'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" /> Reglas
            </button>
            <button
              onClick={() => setLeftTab('memory')}
              className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition ${
                leftTab === 'memory'
                  ? 'border-violet-500 text-violet-300 bg-violet-500/5'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Brain className="h-3.5 w-3.5" /> Memoria
            </button>
          </div>

          {leftTab === 'files' && (
            <div className="flex-1 flex flex-col min-h-0 p-2">
              <div className="flex items-center justify-between px-1.5 mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Workspace ({activeProject.files.length})
                </span>
                <button
                  onClick={() => setShowNewFile((v) => !v)}
                  className="text-violet-400 hover:text-violet-300 p-0.5"
                  title="Crear archivo"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              {showNewFile && (
                <form onSubmit={handleCreateFile} className="mb-2 flex gap-1">
                  <input
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    placeholder="ej: src/utils.js"
                    autoFocus
                    className="flex-1 min-w-0 bg-[#121427] border border-violet-500/40 rounded px-2 py-1 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 rounded bg-violet-600 text-white text-xs"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                </form>
              )}

              <div className="flex-1 overflow-y-auto space-y-0.5">
                {activeProject.files.map((f) => (
                  <div
                    key={f.path}
                    onClick={() => setActiveFilePath(f.path)}
                    className={`group flex items-center justify-between px-2 py-1.5 rounded-lg text-xs cursor-pointer transition ${
                      activeFile?.path === f.path
                        ? 'bg-violet-600/25 text-violet-100 border border-violet-500/30'
                        : 'text-slate-300 hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileCode2 className="h-3.5 w-3.5 text-violet-400 shrink-0" />
                      <span className="truncate">{f.path}</span>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteFile(f.path);
                      }}
                      className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-400 p-0.5"
                      title="Eliminar archivo"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {leftTab === 'rules' && (
            <div className="flex-1 p-3 flex flex-col gap-3 overflow-y-auto">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-violet-300 block mb-1.5">
                  Reglas del Proyecto
                </label>
                <textarea
                  value={activeProject.rules}
                  onChange={(e) =>
                    updateActiveProject((p) => ({ ...p, rules: e.target.value }))
                  }
                  rows={7}
                  className="w-full rounded-lg bg-[#121427] border border-slate-700/70 p-2 text-xs text-slate-200 focus:border-violet-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-violet-300 block mb-1.5">
                  Skills Activos
                </label>
                <textarea
                  value={activeProject.skills}
                  onChange={(e) =>
                    updateActiveProject((p) => ({ ...p, skills: e.target.value }))
                  }
                  rows={7}
                  className="w-full rounded-lg bg-[#121427] border border-slate-700/70 p-2 text-xs text-slate-200 focus:border-violet-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          {leftTab === 'memory' && (
            <div className="flex-1 p-3 flex flex-col">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-violet-300 block mb-1.5">
                Memoria Persistente del Agente
              </label>
              <textarea
                value={activeProject.memory}
                onChange={(e) =>
                  updateActiveProject((p) => ({ ...p, memory: e.target.value }))
                }
                className="flex-1 w-full rounded-lg bg-[#121427] border border-slate-700/70 p-2.5 text-xs text-slate-200 focus:border-violet-500 focus:outline-none resize-none"
              />
            </div>
          )}
        </aside>

        {/* Center Pane: Editor + Live Preview */}
        <main className="flex-1 flex min-w-0 bg-[#080914]">
          {(centerMode === 'code' || centerMode === 'split') && (
            <div className="flex-1 flex flex-col min-w-0 border-r border-violet-500/15">
              <div className="h-9 shrink-0 border-b border-slate-800/80 bg-[#0c0d1b] px-3 flex items-center justify-between text-xs">
                <span className="font-mono text-violet-200 truncate">
                  {activeFile ? activeFile.path : 'Sin archivo seleccionado'}
                </span>
                <span className="text-[11px] text-slate-500">Autoguardado local</span>
              </div>
              {activeFile ? (
                <textarea
                  value={activeFile.content}
                  onChange={(e) => handleFileContentChange(e.target.value)}
                  spellCheck={false}
                  className="flex-1 w-full bg-[#080914] p-4 font-mono text-[13px] leading-6 text-slate-100 focus:outline-none resize-none"
                />
              ) : (
                <div className="flex-1 grid place-items-center text-slate-500 text-xs">
                  Creá o seleccioná un archivo en el panel izquierdo.
                </div>
              )}
            </div>
          )}

          {(centerMode === 'preview' || centerMode === 'split') && (
            <div className="flex-1 flex flex-col min-w-0 bg-[#0c0d1b]">
              <div className="h-9 shrink-0 border-b border-slate-800/80 px-3 flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-emerald-300 font-medium">
                  <Play className="h-3 w-3" /> Vista Previa en Vivo
                </span>
                <span className="text-[11px] text-slate-500">Sandbox HTML/CSS/JS</span>
              </div>
              <iframe
                title="OpenGravity Live Preview"
                srcDoc={previewHtml}
                sandbox="allow-scripts"
                className="flex-1 w-full bg-white"
              />
            </div>
          )}
        </main>

        {/* Right Pane: OpenGravity AI Agent */}
        <section className="w-[380px] xl:w-[420px] shrink-0 border-l border-violet-500/20 bg-[#0b0c18] flex flex-col">
          <div className="h-10 shrink-0 border-b border-slate-800/80 px-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-violet-400" />
              <span className="text-xs font-semibold text-white">Agente OpenGravity</span>
            </div>
            <select
              value={settings.personaId}
              onChange={(e) => setSettings((prev) => ({ ...prev, personaId: e.target.value }))}
              className="bg-[#121427] border border-slate-700/70 rounded px-2 py-0.5 text-[11px] text-slate-300 focus:outline-none"
            >
              {DEFAULT_PERSONAS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {activeProject.messages.length === 0 && (
              <div className="rounded-xl border border-violet-500/20 bg-violet-500/5 p-4 text-xs text-slate-300 space-y-2">
                <p className="font-semibold text-violet-200">
                  ¡Bienvenido a OpenGravity Web!
                </p>
                <p className="text-slate-400 leading-relaxed">
                  Elegí cualquier proveedor y modelo arriba (Gemini, OpenAI, Claude, Groq,
                  OpenRouter, DeepSeek o tu propio endpoint) en <strong>Modelos y API</strong> y
                  pedime que cree o edite archivos de tu proyecto automáticamente.
                </p>
              </div>
            )}

            {activeProject.messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-xl p-3 text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-violet-600/20 border border-violet-500/30 text-slate-100 ml-6'
                    : 'bg-[#121427] border border-slate-800 text-slate-200 mr-2'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5 text-[10px] text-slate-400">
                  <span className="font-semibold uppercase tracking-wider">
                    {m.role === 'user' ? 'Vos' : `${m.providerId || 'AI'} · ${m.model || ''}`}
                  </span>
                </div>
                <div className="whitespace-pre-wrap break-words font-sans">{m.content}</div>

                {m.fileOps && m.fileOps.length > 0 && (
                  <div className="mt-2.5 pt-2.5 border-t border-slate-700/60 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-emerald-300">
                      {m.fileOps.length} cambio(s) de archivo detectado(s)
                    </span>
                    <button
                      onClick={() => applyFileOperations(m.fileOps!, m.id)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/40 text-emerald-200 text-[11px] font-medium"
                    >
                      {m.appliedOps ? 'Re-aplicar cambios' : 'Aplicar al Workspace'}
                    </button>
                  </div>
                )}
              </div>
            ))}

            {sending && (
              <div className="rounded-xl bg-[#121427] border border-violet-500/25 p-3 text-xs text-violet-300 flex items-center gap-2">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                Pensando con {settings.activeModel}...
              </div>
            )}

            {chatError && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 text-xs text-rose-200">
                {chatError}
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={handleSendPrompt}
            className="p-3 border-t border-slate-800/80 bg-[#0c0d1b] space-y-2"
          >
            <textarea
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendPrompt();
                }
              }}
              rows={3}
              placeholder="Pedile a OpenGravity que construya, edite o depure tu proyecto... (Enter para enviar)"
              className="w-full rounded-xl bg-[#121427] border border-slate-700/80 p-2.5 text-xs text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none resize-none"
            />
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.autoApplyEdits}
                  onChange={(e) =>
                    setSettings((prev) => ({ ...prev, autoApplyEdits: e.target.checked }))
                  }
                  className="accent-violet-500"
                />
                Auto-aplicar ediciones
              </label>
              <button
                type="submit"
                disabled={sending || !promptInput.trim()}
                className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <Send className="h-3.5 w-3.5" /> Enviar
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Settings Modal: 100% Customizable Models & Providers */}
      {showSettings && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[88vh] rounded-2xl border border-violet-500/30 bg-[#0d0e1c] shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-violet-400" />
                <h2 className="text-sm font-bold text-white">
                  Configuración Total de Modelos, Proveedores y Agente
                </h2>
              </div>
              <button
                onClick={() => setShowSettings(false)}
                className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex border-b border-slate-800 px-5 gap-4 text-xs">
              <button
                onClick={() => setSettingsTab('providers')}
                className={`py-2.5 border-b-2 font-medium ${
                  settingsTab === 'providers'
                    ? 'border-violet-500 text-violet-300'
                    : 'border-transparent text-slate-400'
                }`}
              >
                Proveedores y Modelos ({allProviders.length})
              </button>
              <button
                onClick={() => setSettingsTab('custom')}
                className={`py-2.5 border-b-2 font-medium ${
                  settingsTab === 'custom'
                    ? 'border-violet-500 text-violet-300'
                    : 'border-transparent text-slate-400'
                }`}
              >
                + Nuevo Proveedor Personalizado
              </button>
              <button
                onClick={() => setSettingsTab('agent')}
                className={`py-2.5 border-b-2 font-medium ${
                  settingsTab === 'agent'
                    ? 'border-violet-500 text-violet-300'
                    : 'border-transparent text-slate-400'
                }`}
              >
                Parámetros del Agente
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {settingsTab === 'providers' && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1 max-h-[55vh] overflow-y-auto pr-1">
                    {allProviders.map((p) => {
                      const hasLocalKey = Boolean(
                        settings.providerConfigs[p.id]?.apiKey || (p.isUserCustom && p.apiKey)
                      );
                      const hasEnvKey = Boolean(serverConfigured[p.id]);
                      return (
                        <button
                          key={p.id}
                          onClick={() => {
                            setSelectedConfigProviderId(p.id);
                            setFetchError('');
                          }}
                          className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between transition ${
                            selectedConfigProviderId === p.id
                              ? 'bg-violet-600/25 border border-violet-500/40 text-white'
                              : 'bg-[#121427] border border-transparent text-slate-300 hover:bg-slate-800/70'
                          }`}
                        >
                          <span className="truncate font-medium">{p.label}</span>
                          {(hasLocalKey || hasEnvKey) && (
                            <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="md:col-span-2 bg-[#121427] border border-slate-800 rounded-xl p-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-white">{configProvider.label}</h3>
                        <p className="text-[11px] text-slate-400">
                          Protocolo: <code className="text-violet-300">{configProvider.kind}</code>
                          {configProvider.note ? ` · ${configProvider.note}` : ''}
                        </p>
                      </div>
                      <button
                        onClick={() => handleFetchLiveModels(configProvider.id)}
                        disabled={fetchingModels}
                        className="px-3 py-1.5 rounded-lg bg-violet-600/25 hover:bg-violet-600/40 border border-violet-500/40 text-xs text-violet-200 flex items-center gap-1.5"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${fetchingModels ? 'animate-spin' : ''}`}
                        />
                        Descubrir modelos en vivo
                      </button>
                    </div>

                    {fetchError && (
                      <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-2.5 text-xs text-rose-200">
                        {fetchError}
                      </div>
                    )}

                    <div className="space-y-3">
                      <div>
                        <label className="text-xs text-slate-300 flex items-center gap-1.5 mb-1">
                          <KeyRound className="h-3.5 w-3.5 text-violet-400" />
                          API Key{' '}
                          {serverConfigured[configProvider.id] && (
                            <span className="text-[10px] text-emerald-400">
                              (Configurada en servidor; podés sobrescribirla aquí)
                            </span>
                          )}
                        </label>
                        <input
                          type="password"
                          value={configProviderState.apiKey}
                          onChange={(e) =>
                            updateProviderConfig(configProvider.id, { apiKey: e.target.value })
                          }
                          placeholder="sk-... / AIza... / gsk_..."
                          className="w-full rounded-lg bg-[#090a15] border border-slate-700 px-3 py-2 text-xs text-white focus:border-violet-500 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="text-xs text-slate-300 block mb-1">
                          Base URL (sobrescribible)
                        </label>
                        <input
                          type="text"
                          value={configProviderState.baseUrl ?? configProvider.baseUrl}
                          onChange={(e) =>
                            updateProviderConfig(configProvider.id, { baseUrl: e.target.value })
                          }
                          placeholder="https://api.ejemplo.com/v1"
                          className="w-full rounded-lg bg-[#090a15] border border-slate-700 px-3 py-2 text-xs font-mono text-white focus:border-violet-500 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="text-xs text-slate-300 block mb-1">
                          Agregar ID de modelo personalizado
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={newCustomModelInput}
                            onChange={(e) => setNewCustomModelInput(e.target.value)}
                            placeholder="ej: gemini-2.5-pro-exp / gpt-5 / mi-modelo-finetune"
                            className="flex-1 rounded-lg bg-[#090a15] border border-slate-700 px-3 py-2 text-xs font-mono text-white focus:border-violet-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddCustomModel(configProvider.id)}
                            className="px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white"
                          >
                            Agregar
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="text-xs text-slate-300 block mb-1">
                          Modelos disponibles (clic para activar)
                        </label>
                        <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2 rounded-lg bg-[#090a15] border border-slate-800">
                          {Array.from(
                            new Set([
                              ...(configProviderState.customModels || []),
                              ...(configProviderState.fetchedModels || []),
                              ...(configProvider.defaultModels || []),
                            ])
                          ).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() =>
                                setSettings((prev) => ({
                                  ...prev,
                                  activeProviderId: configProvider.id,
                                  activeModel: m,
                                }))
                              }
                              className={`px-2 py-1 rounded text-[11px] font-mono border transition ${
                                settings.activeProviderId === configProvider.id &&
                                settings.activeModel === m
                                  ? 'bg-violet-600 border-violet-400 text-white'
                                  : 'bg-[#121427] border-slate-700 text-slate-300 hover:border-violet-500'
                              }`}
                            >
                              {m}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {settingsTab === 'custom' && (
                <form onSubmit={handleAddCustomProvider} className="max-w-lg space-y-3">
                  <p className="text-xs text-slate-400">
                    Conectá cualquier servidor o API externa compatible con OpenAI, Anthropic,
                    Gemini u Ollama.
                  </p>
                  <div>
                    <label className="text-xs text-slate-300 block mb-1">Nombre del proveedor</label>
                    <input
                      value={cpLabel}
                      onChange={(e) => setCpLabel(e.target.value)}
                      required
                      placeholder="Ej: Mi Servidor vLLM / Proxy Privado"
                      className="w-full rounded-lg bg-[#121427] border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-300 block mb-1">Protocolo</label>
                    <select
                      value={cpKind}
                      onChange={(e) => setCpKind(e.target.value as ProviderKind)}
                      className="w-full rounded-lg bg-[#121427] border border-slate-700 px-3 py-2 text-xs text-white"
                    >
                      <option value="openai">OpenAI Compatible (/chat/completions)</option>
                      <option value="anthropic">Anthropic Compatible (/messages)</option>
                      <option value="gemini">Google Gemini Compatible</option>
                      <option value="ollama">Ollama (/api/chat)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-slate-300 block mb-1">Base URL</label>
                    <input
                      value={cpBaseUrl}
                      onChange={(e) => setCpBaseUrl(e.target.value)}
                      required
                      placeholder="https://mi-endpoint.com/v1"
                      className="w-full rounded-lg bg-[#121427] border border-slate-700 px-3 py-2 text-xs font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-300 block mb-1">API Key (opcional)</label>
                    <input
                      type="password"
                      value={cpApiKey}
                      onChange={(e) => setCpApiKey(e.target.value)}
                      placeholder="sk-..."
                      className="w-full rounded-lg bg-[#121427] border border-slate-700 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-300 block mb-1">
                      Modelos (separados por coma)
                    </label>
                    <input
                      value={cpModels}
                      onChange={(e) => setCpModels(e.target.value)}
                      placeholder="qwen2.5-coder-32b, llama-3.3-70b"
                      className="w-full rounded-lg bg-[#121427] border border-slate-700 px-3 py-2 text-xs font-mono text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white"
                  >
                    Guardar y activar proveedor
                  </button>
                </form>
              )}

              {settingsTab === 'agent' && (
                <div className="max-w-xl space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs text-slate-300 block mb-1">
                        Temperatura ({settings.temperature})
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={1.5}
                        step={0.1}
                        value={settings.temperature}
                        onChange={(e) =>
                          setSettings((prev) => ({
                            ...prev,
                            temperature: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-violet-500"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-slate-300 block mb-1">Max Tokens</label>
                      <input
                        type="number"
                        min={256}
                        max={65536}
                        value={settings.maxTokens}
                        onChange={(e) =>
                          setSettings((prev) => ({
                            ...prev,
                            maxTokens: Number(e.target.value) || 4096,
                          }))
                        }
                        className="w-full rounded-lg bg-[#121427] border border-slate-700 px-3 py-1.5 text-xs text-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs text-slate-300 block mb-1">
                      System Prompt Global Adicional
                    </label>
                    <textarea
                      rows={5}
                      value={settings.customSystemPrompt}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, customSystemPrompt: e.target.value }))
                      }
                      placeholder="Instrucciones globales que se inyectarán siempre al agente..."
                      className="w-full rounded-lg bg-[#121427] border border-slate-700 p-2.5 text-xs text-white"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
