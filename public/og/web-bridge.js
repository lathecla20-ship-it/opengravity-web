(function () {
  'use strict';

  const STORAGE_KEY = 'opengravity_web_bridge_v1';

  const DEFAULT_CATALOG = [
    { id: 'free-pool', label: 'Free Pool Auto-Fallback (Estilo FreeLLMAPI)', kind: 'openai', baseUrl: 'https://opengravity.local/free-pool', local: true, models: ['auto-free-best', 'auto-free-coding', 'auto-free-fast'], note: 'Rota automáticamente entre todas tus claves gratuitas (Gemini, NVIDIA NIM, Groq, OpenRouter, Cerebras, Z.ai, Cloudflare).' },
    { id: 'qwen-cloud', label: 'Qwen Cloud Personal (Google Cloud)', kind: 'openai', baseUrl: '', custom: true, models: ['Qwen4-35B-A3B-abliterated-UD-Q4_K_XL'], note: 'Modelo propio en Google Cloud vía llama-server (OpenAI-compatible).' },
    { id: 'nvidia-nim', label: 'NVIDIA NIM (Gratis)', kind: 'openai', baseUrl: 'https://integrate.api.nvidia.com/v1', models: ['z-ai/glm-5.3-flash', 'nvidia/nemotron-3.5-super-vl-120b-a12b', 'moonshotai/kimi-k3.1-pro', 'nvidia/nemotron-3.5-lightning-30b-a3b', 'minimaxai/minimax-m3.1-flash'], note: 'Capa gratuita de build.nvidia.com sin tarjeta.' },
    { id: 'cloudflare-ai', label: 'Cloudflare Workers AI (Gratis)', kind: 'openai', baseUrl: 'https://api.cloudflare.com/client/v4/accounts/TU_ACCOUNT_ID/ai/v1', custom: true, models: ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/qwen/qwen2.5-coder-32b-instruct', '@cf/deepseek-ai/deepseek-r1-distill-qwen-32b'], note: 'Pegá tu Account ID en la URL y tu API Token de Cloudflare.' },
    { id: 'gemini', label: 'Google Gemini', kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'], note: 'Modelos Gemini de Google AI Studio.' },
    { id: 'openai', label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', models: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'o3-mini'] },
    { id: 'anthropic', label: 'Anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', models: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'] },
    { id: 'openrouter', label: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', models: ['nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3-ultra-550b-a55b:free', 'google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-lightning:free'], note: 'Modelos :free gratuitos con una sola clave.' },
    { id: 'groq', label: 'Groq', kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1', models: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'] },
    { id: 'deepseek', label: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', models: ['deepseek-chat', 'deepseek-reasoner'] },
    { id: 'mistral', label: 'Mistral', kind: 'openai', baseUrl: 'https://api.mistral.ai/v1', models: ['mistral-large-latest', 'codestral-latest'] },
    { id: 'xai', label: 'xAI (Grok)', kind: 'openai', baseUrl: 'https://api.x.ai/v1', models: ['grok-3', 'grok-3-mini'] },
    { id: 'together', label: 'Together AI', kind: 'openai', baseUrl: 'https://api.together.xyz/v1', models: ['meta-llama/Llama-3.3-70B-Instruct-Turbo'] },
    { id: 'fireworks', label: 'Fireworks AI', kind: 'openai', baseUrl: 'https://api.fireworks.ai/inference/v1', models: ['accounts/fireworks/models/deepseek-v3'] },
    { id: 'cerebras', label: 'Cerebras', kind: 'openai', baseUrl: 'https://api.cerebras.ai/v1', models: ['llama-3.3-70b'] },
    { id: 'perplexity', label: 'Perplexity', kind: 'openai', baseUrl: 'https://api.perplexity.ai', models: ['sonar-pro', 'sonar'] },
    { id: 'moonshot', label: 'Moonshot (Kimi)', kind: 'openai', baseUrl: 'https://api.moonshot.cn/v1', models: ['kimi-k2-0711-preview'] },
    { id: 'zai', label: 'Z.ai (GLM)', kind: 'openai', baseUrl: 'https://api.z.ai/api/paas/v4', models: ['glm-4.5'] },
    { id: 'opencode-zen', label: 'OpenCode Zen', kind: 'openai', baseUrl: 'https://opencode.ai/zen/v1', models: ['deepseek-v4.1-flash-free', 'mimo-v2.6-flash-free', 'big-pickle'] },
    { id: 'opencode-go', label: 'OpenCode Go', kind: 'openai', baseUrl: 'https://opencode.ai/zen/go/v1', models: ['deepseek-v4.1-flash-free', 'mimo-v2.6-flash-free'] },
    { id: 'ollama', label: 'Ollama', kind: 'ollama', baseUrl: 'http://127.0.0.1:11434', local: true, models: ['qwen2.5-coder:14b', 'llama3.2'] },
    { id: 'openai-compatible', label: 'OpenAI Compatible', kind: 'openai', baseUrl: '', custom: true, models: ['custom-model'] },
    { id: 'anthropic-compatible', label: 'Anthropic Compatible', kind: 'anthropic', baseUrl: '', custom: true, models: ['claude-sonnet-4-20250514'] },
  ];

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      workspace: null,
      projects: [],
      sessions: [],
      scheduled: [],
      googleConnected: false,
      activeSessionId: null,
      prefs: {
        lang: 'es',
        theme: 'dark',
        userName: 'Matias',
        apiKeys: {},
        baseUrls: {},
        customModels: {},
        fetchedModels: {},
        autonomyMode: 'turbo',
        thinkingLevel: 'medium',
      },
    };
  }

  let store = loadStore();
  function saveStore() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {}
  }

  // Sincronizar claves ya guardadas en el navegador hacia la bóveda del servidor
  if (store?.prefs?.apiKeys && typeof store.prefs.apiKeys === 'object') {
    Object.entries(store.prefs.apiKeys).forEach(([providerId, apiKey]) => {
      if (typeof apiKey === 'string' && apiKey.trim()) {
        fetch('/api/secrets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ providerId, apiKey: apiKey.trim() }),
        }).catch(() => {});
      }
    });
  }

  const chatListeners = new Set();
  function emitChat(ev) {
    for (const cb of chatListeners) {
      try { cb(ev); } catch {}
    }
  }

  // --- Puente seguro OpenGravity Cloud Desktop <-> PC local ---
  let desktopInfoPromise = null;
  let cachedDesktopInfo = null;
  function getDesktopBridgeInfo() {
    if (!window.opengravityDesktop || !window.opengravityDesktop.isDesktop) {
      return Promise.resolve(null);
    }
    if (cachedDesktopInfo) return Promise.resolve(cachedDesktopInfo);
    if (!desktopInfoPromise) {
      desktopInfoPromise = Promise.resolve()
        .then(() => window.opengravityDesktop.getInfo())
        .then((info) => {
          if (info && info.ok) cachedDesktopInfo = info;
          return cachedDesktopInfo;
        })
        .catch(() => null);
    }
    return desktopInfoPromise;
  }
  if (window.opengravityDesktop && window.opengravityDesktop.isDesktop) {
    void getDesktopBridgeInfo();
  }

  // Botón flotante "↻ Actualizar" para traer al instante los últimos cambios de la nube sin reinstalar el .exe
  function mountCloudRefreshButton() {
    if (document.getElementById('og-cloud-refresh-btn')) return;
    const btn = document.createElement('button');
    btn.id = 'og-cloud-refresh-btn';
    btn.type = 'button';
    btn.title = 'Traer la última versión publicada en la nube (sin reinstalar)';
    btn.textContent = '↻ Actualizar';
    btn.style.cssText =
      'position:fixed;right:12px;bottom:14px;z-index:9999;padding:6px 11px;border-radius:999px;border:1px solid rgba(139,92,246,0.45);background:rgba(15,23,42,0.88);color:#e2e8f0;font-size:11px;font-weight:600;cursor:pointer;backdrop-filter:blur(8px);box-shadow:0 4px 14px rgba(0,0,0,0.35);';
    btn.addEventListener('click', () => {
      btn.textContent = 'Actualizando...';
      btn.disabled = true;
      const url = new URL(window.location.href);
      url.searchParams.set('og_refresh', String(Date.now()));
      window.location.replace(url.toString());
    });
    document.body.appendChild(btn);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountCloudRefreshButton, { once: true });
  } else {
    mountCloudRefreshButton();
  }

  function escapeHtmlText(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function executePcActionFromReply(reply) {
    if (!window.opengravityDesktop || !window.opengravityDesktop.isDesktop) return;
    const match = String(reply || '').match(/```pc-action\s*([\s\S]*?)```/i);
    if (!match) return;

    const thread = document.getElementById('thread-inner');
    const card = document.createElement('div');
    card.style.cssText =
      'margin: 8px 0 12px 0; padding: 10px 12px; border-radius: 12px; background: rgba(15,23,42,0.92); border: 1px solid rgba(99,102,241,0.45); display: flex; flex-direction: column; gap: 6px; max-width: 560px; font-size: 12px; color: #e2e8f0;';
    card.innerHTML = '<div style="color:#a5b4fc;font-weight:600;">PC local · Ejecutando acción solicitada por la nube...</div>';
    if (thread) {
      thread.appendChild(card);
      thread.scrollTop = thread.scrollHeight;
    }

    let spec;
    try {
      spec = JSON.parse(match[1].trim());
    } catch (err) {
      card.style.borderColor = 'rgba(239,68,68,0.5)';
      card.innerHTML = `<div style="color:#fca5a5;font-weight:600;">❌ Bloque pc-action inválido: ${escapeHtmlText(err?.message || 'JSON inválido')}</div>`;
      return;
    }

    const action = String(spec?.action || '').trim();
    const targetPath = spec?.path ? String(spec.path) : '';
    const bridge = window.opengravityDesktop;
    let execPromise;

    if (action === 'list_dir') {
      execPromise = bridge.listDir(targetPath);
    } else if (action === 'read_file') {
      execPromise = bridge.readFile(targetPath);
    } else if (action === 'write_file') {
      execPromise = bridge.writeFile(targetPath, spec?.content ?? '');
    } else if (action === 'open_path') {
      execPromise = bridge.openPath(targetPath);
    } else if (action === 'run_command') {
      execPromise = bridge.runCommand(spec?.command ?? '', targetPath || undefined);
    } else {
      execPromise = Promise.resolve({ ok: false, error: `Acción no soportada: ${action || '(vacía)'}` });
    }

    Promise.resolve(execPromise)
      .then((res) => {
        if (res && res.ok) {
          let summary = '';
          if (action === 'list_dir') {
            const items = (res.entries || [])
              .slice(0, 40)
              .map((e) => `${e.type === 'dir' ? '📁' : '📄'} ${e.name}`)
              .join('\n');
            summary = `${res.path} (${res.totalCount ?? (res.entries || []).length} elementos)${res.truncated ? ' [truncado]' : ''}\n${items}`;
          } else if (action === 'read_file') {
            const snippet = String(res.content || '').slice(0, 1200);
            summary = `${res.path} (${res.size ?? snippet.length} bytes)${res.truncated ? ' [truncado]' : ''}\n${snippet}`;
          } else if (action === 'write_file') {
            summary = `Archivo guardado: ${res.path} (${res.bytes ?? 0} bytes)`;
          } else if (action === 'open_path') {
            summary = `Abierto en tu PC: ${res.path}`;
          } else if (action === 'run_command') {
            const out = [res.stdout, res.stderr].filter(Boolean).join('\n').trim().slice(0, 1500);
            summary = `exit=${res.exitCode ?? 0}${out ? `\n${out}` : '\n(sin salida)'}`;
          }
          card.style.borderColor = 'rgba(34,197,94,0.45)';
          card.innerHTML =
            `<div style="color:#86efac;font-weight:600;">✅ PC local · ${escapeHtmlText(action)}</div>` +
            `<pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-size:11px;color:#cbd5e1;max-height:220px;overflow:auto;">${escapeHtmlText(summary)}</pre>`;
        } else {
          card.style.borderColor = 'rgba(239,68,68,0.5)';
          card.innerHTML =
            `<div style="color:#fca5a5;font-weight:600;">❌ PC local · ${escapeHtmlText(action || 'acción')}</div>` +
            `<div style="color:#fecaca;font-size:11px;">${escapeHtmlText(res?.error || 'Error desconocido')}</div>`;
        }
        if (thread) thread.scrollTop = thread.scrollHeight;
      })
      .catch((err) => {
        card.style.borderColor = 'rgba(239,68,68,0.5)';
        card.innerHTML = `<div style="color:#fca5a5;font-weight:600;">❌ PC local · Error: ${escapeHtmlText(err?.message || 'Fallo IPC')}</div>`;
      });
  }


  function buildProvidersList() {
    const apiKeys = store.prefs.apiKeys || {};
    const baseUrls = store.prefs.baseUrls || {};
    const customProviders = store.prefs.customProviders || {};
    const customModels = store.prefs.customModels || {};
    const fetchedModels = store.prefs.fetchedModels || {};
    return DEFAULT_CATALOG.map((p) => {
      const modelIds = Array.from(new Set([
        ...(customModels[p.id] || []),
        ...(fetchedModels[p.id] || []),
        ...(p.models || []),
      ])).filter(Boolean);
      const models = modelIds.map((id) => ({
        id,
        name: id,
        thinking: /r1|reasoner|o3|2\.5-pro|3-7-sonnet|qwq|thinking/i.test(id),
      }));
      const hasKey = Boolean(apiKeys[p.id]);
      const freeIds = ['gemini', 'nvidia-nim', 'groq', 'openrouter', 'cerebras', 'zai', 'cloudflare-ai'];
      const hasAnyFreeKey = freeIds.some((fid) => Boolean(apiKeys[fid]));
      const isAvailable = p.id === 'free-pool' ? hasAnyFreeKey : hasKey;
      const customBase = customProviders[p.id]?.baseUrl || baseUrls[p.id] || p.baseUrl;
      return {
        ...p,
        baseUrl: customBase,
        envKey: p.local ? null : (p.id.toUpperCase().replace(/-/g, '_') + '_API_KEY'),
        needsKey: p.id === 'free-pool' ? false : !p.local,
        hasEnvKey: false,
        models,
        available: isAvailable,
        configured: isAvailable,
        hasKey: isAvailable,
      };
    });
  }

  function getActiveSession() {
    let s = (store.sessions || []).find((x) => x.id === store.activeSessionId);
    if (!s) {
      s = {
        id: 'sess_' + Date.now(),
        title: 'Nueva conversación',
        project: store.workspace || null,
        updatedAt: Date.now(),
        messages: [],
      };
      store.sessions = store.sessions || [];
      store.sessions.unshift(s);
      store.activeSessionId = s.id;
      saveStore();
    }
    return s;
  }

  let abortCtrl = null;

  const baseApi = {
    async getState() {
      const sess = getActiveSession();
      return {
        cwd: store.workspace || null,
        project: store.workspace || null,
        workspace: store.workspace || null,
        provider: store.provider,
        providerId: store.provider,
        model: store.model,
        providers: buildProvidersList(),
        sessionId: sess.id,
        messages: sess.messages,
        projects: store.projects || [],
        prefs: store.prefs,
        userName: store.prefs.userName || 'Matias',
        user: store.prefs.userName || 'Matias',
        version: '0.3.1-web',
      };
    },
    async refreshTitlebar() { return { ok: true }; },
    async listProviders() { return buildProvidersList(); },
    async refreshProviders() {
      const apiKeys = store.prefs.apiKeys || {};
      const customProviders = store.prefs.customProviders || {};
      const list = buildProvidersList();
      await Promise.all(
        list
          .filter((p) => apiKeys[p.id])
          .map(async (p) => {
            try {
              const res = await fetch('/api/models', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  providerId: p.id,
                  kind: p.kind,
                  baseUrl: customProviders[p.id]?.baseUrl || p.baseUrl,
                  apiKey: apiKeys[p.id],
                }),
              });
              const data = await res.json().catch(() => ({}));
              store.prefs.keyStatus = store.prefs.keyStatus || {};
              if (res.ok && Array.isArray(data.models) && data.models.length > 0) {
                store.prefs.fetchedModels = {
                  ...(store.prefs.fetchedModels || {}),
                  [p.id]: data.models,
                };
                store.prefs.keyStatus[p.id] = { ok: true };
              } else if (!res.ok) {
                store.prefs.keyStatus[p.id] = { ok: false, error: data.error || `HTTP ${res.status}` };
              }
            } catch {}
          })
      );
      saveStore();
      return buildProvidersList();
    },
    async getPrefs() { return { ...store.prefs }; },
    async setPrefs(patch) {
      store.prefs = { ...store.prefs, ...(patch || {}) };
      saveStore();
      if (patch && patch.apiKeys && typeof patch.apiKeys === 'object') {
        Object.entries(patch.apiKeys).forEach(([providerId, apiKey]) => {
          if (typeof apiKey === 'string') {
            fetch('/api/secrets', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ providerId, apiKey }),
            }).catch(() => {});
          }
        });
      }
      return { ...store.prefs };
    },
    async setModel(payload) {
      if (payload && payload.provider) store.provider = payload.provider;
      if (payload && payload.model) store.model = payload.model;
      saveStore();
      return { provider: store.provider, model: store.model };
    },
    async listProjects() { return store.projects || []; },
    async selectProject(target) {
      store.workspace = target;
      saveStore();
      return { ok: true, project: target, workspace: target };
    },
    async createProject(target) {
      const name = target || ('Proyecto ' + ((store.projects || []).length + 1));
      store.projects = store.projects || [];
      if (!store.projects.includes(name)) store.projects.push(name);
      store.workspace = name;
      saveStore();
      return { ok: true, project: name, workspace: name };
    },
    async removeProject(target) {
      store.projects = (store.projects || []).filter((p) => p !== target);
      if (store.workspace === target) store.workspace = null;
      saveStore();
      return { ok: true };
    },
    async clearProject() { store.workspace = null; saveStore(); return { ok: true }; },
    async listSessions() {
      return (store.sessions || []).map((s) => ({
        id: s.id,
        title: s.title,
        project: s.project ?? null,
        updatedAt: s.updatedAt,
        count: (s.messages || []).length,
      }));
    },
    async newSession() {
      const s = {
        id: 'sess_' + Date.now(),
        title: 'Nueva conversación',
        project: store.workspace || null,
        updatedAt: Date.now(),
        messages: [],
      };
      store.sessions = store.sessions || [];
      store.sessions.unshift(s);
      store.activeSessionId = s.id;
      saveStore();
      return { ok: true, id: s.id, meta: { id: s.id, title: s.title, cwd: s.project, project: s.project }, messages: [] };
    },
    async loadSession(id) {
      const s = (store.sessions || []).find((x) => x.id === id);
      if (!s) return { ok: false, error: 'Conversación no encontrada.' };
      store.activeSessionId = s.id;
      saveStore();
      return {
        ok: true,
        id: s.id,
        project: s.project ?? null,
        meta: {
          id: s.id,
          title: s.title || 'Conversación',
          cwd: s.project ?? null,
          project: s.project ?? null,
          updatedAt: s.updatedAt,
        },
        messages: s.messages || [],
      };
    },
    async renameSession(id, title) {
      const s = (store.sessions || []).find((x) => x.id === id);
      if (s) { s.title = title; saveStore(); }
      return { ok: true };
    },
    async exportSession(id) {
      const s = (store.sessions || []).find((x) => x.id === id) || getActiveSession();
      const md = [
        `# ${s.title || 'Conversación OpenGravity'}`,
        '',
        ...(s.messages || []).map((m) => `## ${m.role === 'user' ? 'Usuario' : 'Asistente'}\n\n${m.content}\n`),
      ].join('\n');
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(s.title || 'conversacion').replace(/[^a-z0-9-_]+/gi, '_')}.md`;
      a.click();
      URL.revokeObjectURL(url);
      return { ok: true };
    },
    async deleteSession(id) {
      store.sessions = (store.sessions || []).filter((x) => x.id !== id);
      if (store.activeSessionId === id) store.activeSessionId = store.sessions[0]?.id || null;
      saveStore();
      return { ok: true };
    },
    async revertPreview(keepCount) {
      const sess = getActiveSession();
      const removed = Math.max(0, (sess.messages || []).length - Number(keepCount || 0));
      return { ok: true, removedMessages: removed, files: [] };
    },
    async revertChat(keepCount) {
      const sess = getActiveSession();
      sess.messages = (sess.messages || []).slice(0, Number(keepCount || 0));
      sess.updatedAt = Date.now();
      saveStore();
      return { ok: true, messages: sess.messages };
    },
    async askSide(payload) {
      const text = typeof payload === 'string' ? payload : (payload?.text || payload?.prompt || '');
      const prov = buildProvidersList().find((p) => p.id === store.provider) || buildProvidersList()[0];
      const apiKey = (store.prefs.apiKeys || {})[prov.id] || '';
      const baseUrl = (store.prefs.baseUrls || {})[prov.id] || prov.baseUrl;
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: prov.id,
          kind: prov.kind,
          baseUrl,
          apiKey,
          model: store.model,
          messages: [{ role: 'user', content: text }],
        }),
      });
      const data = await res.json();
      if (!res.ok) return { ok: false, error: data.error || 'Error en consulta lateral' };
      return { ok: true, text: data.content || '' };
    },
    async sendPrompt(payload) {
      const text = typeof payload === 'string' ? payload : (payload?.text || payload?.prompt || '');
      const sess = getActiveSession();
      if (sess.messages.length === 0 && text) {
        sess.title = text.slice(0, 48);
      }
      sess.messages.push({ role: 'user', content: text, timestamp: Date.now() });
      sess.updatedAt = Date.now();
      saveStore();

      const prov = buildProvidersList().find((p) => p.id === store.provider) || buildProvidersList()[0];
      const apiKey = (store.prefs.apiKeys || {})[prov.id] || '';
      const baseUrl = (store.prefs.baseUrls || {})[prov.id] || prov.baseUrl;

      emitChat({ type: 'turn-start' });
      emitChat({
        type: 'reasoning',
        text: `Procesando tu solicitud con ${prov.label}... Comenzando la tarea.`,
      });
      const progressTimer = setTimeout(() => {
        emitChat({
          type: 'reasoning_replace',
          text: `Trabajando en tu pedido con ${prov.label}... Generando respuesta y preparando la nota de voz.`,
        });
      }, 2500);

      abortCtrl = new AbortController();
      try {
        const dInfo = await getDesktopBridgeInfo();
        const pendingImgs = Array.isArray(window.__ogPendingImages) ? window.__ogPendingImages.slice() : [];
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: abortCtrl.signal,
          body: JSON.stringify({
            providerId: prov.id,
            kind: prov.kind,
            baseUrl,
            apiKey,
            model: store.model,
            poolKeys: store.prefs.apiKeys || {},
            poolBaseUrls: store.prefs.baseUrls || {},
            images: pendingImgs,
            desktopBridge: dInfo
              ? {
                  active: true,
                  hostname: dInfo.hostname,
                  platform: dInfo.platform,
                  homedir: dInfo.homedir,
                }
              : null,
            messages: sess.messages.map((m) => ({ role: m.role, content: m.content })),
          }),
        });
        if (pendingImgs.length > 0) {
          window.__ogPendingImages = [];
          const strip = document.getElementById('og-image-preview-strip');
          if (strip) strip.remove();
        }
        clearTimeout(progressTimer);
        const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        if (!res.ok) {
          const errMsg = data.error || `Error del proveedor (HTTP ${res.status})`;
          emitChat({ type: 'done' });
          return { ok: false, error: errMsg };
        }
        const rawReply = typeof data.content === 'string' ? data.content.trim() : '';
        const reply =
          rawReply ||
          'El modelo no devolvió texto para este pedido. Probá reenviarlo o elegir otro modelo en el selector de abajo.';
        sess.messages.push({ role: 'assistant', content: reply, timestamp: Date.now() });
        sess.updatedAt = Date.now();
        saveStore();
        emitChat({ type: 'text', text: reply, delta: reply });
        emitChat({ type: 'done', text: reply, usage: data.usage || null });
        executePcActionFromReply(reply);

        // Nota de voz automática estilo WhatsApp (Google AI Studio TTS) solo después del texto
        const geminiKey = (store.prefs.apiKeys || {}).gemini || '';
        const thread = document.getElementById('thread-inner');
        if (thread && rawReply) {
          // Garantía visual: si app.js ocultó o no pintó el texto, mostrarlo siempre ARRIBA del audio
          const existingTexts = Array.from(thread.querySelectorAll('.msg-assistant, .assistant-msg, .markdown, .message-content'))
            .map((el) => (el.textContent || '').trim())
            .join(' ');
          const probe = rawReply.replace(/\s+/g, ' ').slice(0, 28).trim();
          if (!probe || !existingTexts.includes(probe)) {
            const textCard = document.createElement('div');
            textCard.className = 'og-guaranteed-reply';
            textCard.style.cssText =
              'margin: 8px 0 8px 0; padding: 12px 14px; border-radius: 12px; background: rgba(30,41,59,0.78); border: 1px solid rgba(148,163,184,0.22); color: #f1f5f9; font-size: 14px; line-height: 1.55; white-space: pre-wrap; max-width: 720px;';
            textCard.textContent = rawReply;
            thread.appendChild(textCard);
            thread.scrollTop = thread.scrollHeight;
          }

          const box = document.createElement('div');
          box.style.cssText =
            'margin: 8px 0 14px 0; padding: 10px 12px; border-radius: 12px; background: rgba(17,27,33,0.92); border: 1px solid rgba(37,211,102,0.35); display: flex; flex-direction: column; gap: 6px; max-width: 420px;';
          box.innerHTML =
            '<div style="font-size:11px;color:#25d366;font-weight:600;">Nota de voz · Generando audio con Google AI Studio...</div>';
          thread.appendChild(box);
          thread.scrollTop = thread.scrollHeight;

          fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: reply, apiKey: geminiKey, voice: 'Charon' }),
          })
            .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
            .then(({ ok, d }) => {
              if (ok && d?.audioDataUrl) {
                box.innerHTML =
                  '<div style="font-size:11px;color:#25d366;font-weight:600;">Nota de voz · OpenGravity (1.15x)</div>' +
                  `<audio controls style="width:100%;height:32px;" src="${d.audioDataUrl}"></audio>`;
                const audioEl = box.querySelector('audio');
                if (audioEl) {
                  audioEl.defaultPlaybackRate = 1.15;
                  audioEl.playbackRate = 1.15;
                }
              } else {
                box.style.borderColor = 'rgba(245,158,11,0.35)';
                box.innerHTML = `<div style="font-size:11px;color:#fbbf24;">Audio no disponible: ${d?.error || 'Cargá tu API Key de Google Gemini en Ajustes → Modelos.'}</div>`;
              }
            })
            .catch(() => {
              box.remove();
            });
        }

        return { ok: true, text: reply };
      } catch (err) {
        clearTimeout(progressTimer);
        const msg = err?.name === 'AbortError' ? 'Cancelado' : (err?.message || 'Error de red');
        emitChat({ type: 'done' });
        return { ok: false, error: msg };
      }
    },
    async abortChat() {
      if (abortCtrl) abortCtrl.abort();
      return { ok: true };
    },
    onChatEvent(cb) {
      chatListeners.add(cb);
      return () => chatListeners.delete(cb);
    },
    async getProfile() {
      return { name: store.prefs.userName || 'Matias', email: 'lathecla2.0@hotmail.com' };
    },
    async googleStatus() {
      return { conectada: Boolean(store.googleConnected || (store.prefs.apiKeys || {}).gemini) };
    },
    async googleConnect() {
      window.open('https://flow.google.com/', '_blank', 'noopener');
      store.googleConnected = true;
      saveStore();
      return { ok: true, conectada: true };
    },
    async googleDisconnect() {
      store.googleConnected = false;
      saveStore();
      return { ok: true, conectada: false };
    },
    async openBrowser(url) {
      window.open(url || 'https://flow.google.com/', '_blank', 'noopener');
      return { ok: true };
    },
    async marketplaceList() {
      try {
        const res = await fetch('/assets/marketplace.json');
        if (res.ok) return await res.json();
      } catch {}
      return [];
    },
    async listTools() { return []; },
    async listSkills() { return []; },
    async listDir() { return []; },
    async indexFiles() { return []; },
    async listMcp() { return []; },
    async listScheduled() {
      return (store.scheduled || []).map((t) => ({
        ...t,
        every: t.every ?? 60,
        unit: t.unit ?? 'minutes',
      }));
    },
    async saveScheduled(task) {
      const list = store.scheduled || [];
      const item = {
        id: task?.id || ('task_' + Date.now()),
        name: task?.name || 'Tarea autónoma',
        prompt: task?.prompt || '',
        every: Number(task?.every) || 60,
        unit: task?.unit === 'hours' ? 'hours' : 'minutes',
        schedule: task?.schedule || '0 12 * * *',
        enabled: task?.enabled !== false,
        lastRunAt: task?.lastRunAt || null,
        lastResult: task?.lastResult || '',
      };
      const idx = list.findIndex((t) => t.id === item.id);
      if (idx >= 0) list[idx] = item;
      else list.unshift(item);
      store.scheduled = list;
      saveStore();
      fetch('/api/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tasks: list }),
      }).catch(() => {});
      return item;
    },
    async deleteScheduled(id) {
      store.scheduled = (store.scheduled || []).filter((t) => t.id !== id);
      saveStore();
      fetch('/api/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tasks: store.scheduled }),
      }).catch(() => {});
      return { ok: true };
    },
    async toggleScheduled(id, enabled) {
      store.scheduled = (store.scheduled || []).map((t) =>
        t.id === id ? { ...t, enabled: Boolean(enabled) } : t
      );
      saveStore();
      return { ok: true };
    },
    async runScheduled(id) {
      const task = (store.scheduled || []).find((t) => t.id === id);
      if (!task) return { ok: false, error: 'Tarea no encontrada' };
      const res = await baseApi.sendPrompt(task.prompt);
      task.lastRunAt = Date.now();
      task.lastResult = res?.text || res?.error || '';
      saveStore();
      return { ok: true, result: task.lastResult };
    },
    async updatesState() { return { status: 'idle', version: '0.3.1-web' }; },
    async isMaximized() { return false; },
    async windowInfo() { return { maximized: false, web: true }; },
    openExternal(url) { window.open(url, '_blank', 'noopener'); return Promise.resolve({ ok: true }); },
  };

  window.api = new Proxy(baseApi, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'string' && prop.startsWith('on')) {
        return () => () => {};
      }
      return async () => ({
        ok: false,
        desktopOnly: true,
        error: 'Esta función requiere OpenGravity Desktop (.exe en Windows).',
      });
    },
  });

  // Cuenta autenticada (solo Cerrar sesión, sin correo) + Buscador rápido de modelos
  window.addEventListener('DOMContentLoaded', () => {
    const userEl = document.getElementById('settings-user');
    const subEl = document.getElementById('settings-user-sub');
    if (userEl) userEl.textContent = 'Matias';
    if (subEl) subEl.textContent = 'Cerrar sesión';
    const profileBox = userEl?.closest('.settings__profile') || userEl?.parentElement?.parentElement;
    const avatarEl = profileBox?.querySelector('.settings__avatar');
    if (avatarEl) {
      avatarEl.style.cssText =
        'display:inline-flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#0078d4,#0f6cbd);color:#fff;overflow:hidden;';
      avatarEl.innerHTML =
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="3"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>';
    }
    if (profileBox) {
      profileBox.style.cursor = 'pointer';
      profileBox.title = 'Clic para cerrar sesión';
      profileBox.addEventListener('click', async () => {
        if (!confirm('¿Cerrar sesión de OpenGravity?')) return;
        await fetch('/api/auth/logout', { method: 'POST' });
        (window.top || window).location.href = '/login';
      });
    }

    const navFooter = document.querySelector('.settings__nav-footer');
    if (navFooter && !document.getElementById('og-security-btn')) {
      const secBtn = document.createElement('button');
      secBtn.id = 'og-security-btn';
      secBtn.type = 'button';
      secBtn.className = 'settings__nav-item';
      secBtn.textContent = '🛡 Seguridad';
      secBtn.style.cssText = 'color: #34d399; font-weight: 500;';
      secBtn.addEventListener('click', () => {
        const body = document.getElementById('settings-body');
        const title = document.getElementById('settings-title');
        const sub = document.getElementById('settings-subtitle');
        if (title) title.textContent = 'Seguridad';
        if (sub) sub.textContent = 'Control de acceso, contraseña y doble factor (2FA).';
        if (body) {
          body.innerHTML = `
            <div style="display:flex;flex-direction:column;gap:14px;padding:8px 0;">
              <div style="border:1px solid rgba(255,255,255,0.1);border-radius:12px;padding:14px;background:rgba(255,255,255,0.03);">
                <div style="font-size:13px;font-weight:600;color:#fff;margin-bottom:4px;">Acceso directo habilitado</div>
                <div style="font-size:12px;color:#94a3b8;line-height:1.5;">
                  Quitamos el bloqueo obligatorio de contraseña y 2FA al entrar para que puedas acceder directo sin trabas.
                </div>
              </div>
              <div style="border:1px solid rgba(255,255,255,0.1);border-radius:12px;padding:14px;background:rgba(255,255,255,0.03);display:flex;align-items:center;justify-content:space-between;gap:12px;">
                <div>
                  <div style="font-size:13px;font-weight:600;color:#fff;">Configurar Contraseña + 2FA</div>
                  <div style="font-size:12px;color:#94a3b8;">Abrí la pantalla de acceso cuando quieras activar o probar el doble factor (en Vercel: <code>OWNER_AUTH_REQUIRED=true</code>).</div>
                </div>
                <button type="button" id="og-open-login-btn" class="btn" style="white-space:nowrap;">Abrir Login 2FA</button>
              </div>
            </div>
          `;
          document.getElementById('og-open-login-btn')?.addEventListener('click', () => {
            (window.top || window).location.href = '/login';
          });
        }
      });
      navFooter.insertBefore(secBtn, navFooter.firstChild);
    }

    if (navFooter && !document.getElementById('og-dashboard-btn')) {
      const dashBtn = document.createElement('button');
      dashBtn.id = 'og-dashboard-btn';
      dashBtn.type = 'button';
      dashBtn.className = 'settings__nav-item';
      dashBtn.textContent = '⌘ Dashboard Ecosystem OS';
      dashBtn.style.cssText = 'color: #a78bfa; font-weight: 500;';
      dashBtn.addEventListener('click', () => {
        (window.top || window).location.href = '/dashboard';
      });
      navFooter.insertBefore(dashBtn, navFooter.firstChild);
    }

    const popover = document.getElementById('model-popover');
    const popoverBody = document.getElementById('model-popover-body');
    if (popover && popoverBody && !document.getElementById('og-model-search')) {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'padding: 6px 8px; border-bottom: 1px solid rgba(255,255,255,0.08);';
      const input = document.createElement('input');
      input.id = 'og-model-search';
      input.type = 'text';
      input.placeholder = 'Buscar modelo o proveedor...';
      input.autocomplete = 'off';
      input.style.cssText =
        'width: 100%; box-sizing: border-box; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.12); border-radius: 6px; padding: 6px 8px; color: #e5e7eb; font-size: 12px; outline: none;';
      wrap.appendChild(input);
      popover.insertBefore(wrap, popoverBody);

      const applyFilter = () => {
        const q = input.value.trim().toLowerCase();
        const children = Array.from(popoverBody.children);
        let currentHeader = null;
        let headerHasVisible = false;
        const flushHeader = () => {
          if (currentHeader) currentHeader.style.display = !q || headerHasVisible ? '' : 'none';
        };
        for (const el of children) {
          const isHeader =
            el.classList.contains('popover__group') ||
            el.classList.contains('popover__section') ||
            el.tagName !== 'BUTTON';
          if (isHeader) {
            flushHeader();
            currentHeader = el;
            headerHasVisible = false;
          } else {
            const txt = (el.textContent || '').toLowerCase();
            const headerTxt = (currentHeader?.textContent || '').toLowerCase();
            const match = !q || txt.includes(q) || headerTxt.includes(q);
            el.style.display = match ? '' : 'none';
            if (match) headerHasVisible = true;
          }
        }
        flushHeader();
      };

      input.addEventListener('input', applyFilter);
      input.addEventListener('click', (e) => e.stopPropagation());
      new MutationObserver(() => {
        if (!popover.hidden) {
          input.value = '';
          applyFilter();
          setTimeout(() => input.focus(), 20);
        }
      }).observe(popover, { attributes: true, attributeFilter: ['hidden'] });
    }

    // Regla fija: reproducción exclusiva de audio (nunca se pisan dos audios)
    if (!window.__ogExclusiveAudioInstalled) {
      window.__ogExclusiveAudioInstalled = true;
      const tabId = 'og_web_' + Math.random().toString(36).slice(2) + '_' + Date.now();
      let bc = null;
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          bc = new BroadcastChannel('antigravity_audio_exclusive');
        }
      } catch {}
      const pauseAllExcept = (keepEl) => {
        document.querySelectorAll('audio, video').forEach((el) => {
          if (el !== keepEl && !el.paused) el.pause();
        });
      };
      const notifyFrames = (win, depth) => {
        if (!win || depth > 3) return;
        try {
          const len = win.length || 0;
          for (let i = 0; i < len; i++) {
            try {
              const child = win[i];
              if (child && child !== window) {
                child.postMessage({ type: 'ag_audio_play', id: tabId }, '*');
                notifyFrames(child, depth + 1);
              }
            } catch {}
          }
        } catch {}
      };
      if (bc) {
        bc.onmessage = (e) => {
          if (e.data && e.data.id && e.data.id !== tabId) pauseAllExcept(null);
        };
      }
      window.addEventListener('storage', (e) => {
        if (e.key === 'ag_active_audio_id' && e.newValue && e.newValue !== tabId) {
          pauseAllExcept(null);
        }
      });
      window.addEventListener('message', (e) => {
        if (e.data && e.data.type === 'ag_audio_play' && e.data.id !== tabId) {
          pauseAllExcept(null);
        }
      });
      document.addEventListener(
        'play',
        (ev) => {
          const target = ev.target;
          if (!target || (target.tagName !== 'AUDIO' && target.tagName !== 'VIDEO')) return;
          pauseAllExcept(target);
          try { if (bc) bc.postMessage({ id: tabId }); } catch {}
          try { localStorage.setItem('ag_active_audio_id', tabId); } catch {}
          try { notifyFrames(window.parent, 0); } catch {}
          try { if (window.top && window.top !== window.parent) notifyFrames(window.top, 0); } catch {}
        },
        true
      );
    }
  });
})();
