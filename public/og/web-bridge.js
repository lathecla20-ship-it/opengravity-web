(function () {
  'use strict';

  const STORAGE_KEY = 'opengravity_web_bridge_v1';

  const DEFAULT_CATALOG = [
    { id: 'gemini', label: 'Google Gemini', kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'], note: 'Modelos Gemini de Google AI Studio.' },
    { id: 'openai', label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', models: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'o3-mini'] },
    { id: 'anthropic', label: 'Anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', models: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'] },
    { id: 'openrouter', label: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', models: ['deepseek/deepseek-r1', 'anthropic/claude-sonnet-4', 'google/gemini-2.5-pro', 'openai/gpt-4.1'], note: 'Cientos de modelos con una sola clave.' },
    { id: 'groq', label: 'Groq', kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1', models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen-qwq-32b'] },
    { id: 'deepseek', label: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', models: ['deepseek-chat', 'deepseek-reasoner'] },
    { id: 'mistral', label: 'Mistral', kind: 'openai', baseUrl: 'https://api.mistral.ai/v1', models: ['mistral-large-latest', 'codestral-latest'] },
    { id: 'xai', label: 'xAI (Grok)', kind: 'openai', baseUrl: 'https://api.x.ai/v1', models: ['grok-3', 'grok-3-mini'] },
    { id: 'together', label: 'Together AI', kind: 'openai', baseUrl: 'https://api.together.xyz/v1', models: ['meta-llama/Llama-3.3-70B-Instruct-Turbo'] },
    { id: 'fireworks', label: 'Fireworks AI', kind: 'openai', baseUrl: 'https://api.fireworks.ai/inference/v1', models: ['accounts/fireworks/models/deepseek-v3'] },
    { id: 'cerebras', label: 'Cerebras', kind: 'openai', baseUrl: 'https://api.cerebras.ai/v1', models: ['llama-3.3-70b'] },
    { id: 'perplexity', label: 'Perplexity', kind: 'openai', baseUrl: 'https://api.perplexity.ai', models: ['sonar-pro', 'sonar'] },
    { id: 'moonshot', label: 'Moonshot (Kimi)', kind: 'openai', baseUrl: 'https://api.moonshot.cn/v1', models: ['kimi-k2-0711-preview'] },
    { id: 'zai', label: 'Z.ai (GLM)', kind: 'openai', baseUrl: 'https://api.z.ai/api/paas/v4', models: ['glm-4.5'] },
    { id: 'opencode-zen', label: 'OpenCode Zen', kind: 'openai', baseUrl: 'https://opencode.ai/zen/v1', models: ['claude-sonnet-4', 'gpt-4.1'] },
    { id: 'opencode-go', label: 'OpenCode Go', kind: 'openai', baseUrl: 'https://opencode.ai/zen/go/v1', models: ['claude-sonnet-4', 'gpt-4.1'] },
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

  const chatListeners = new Set();
  function emitChat(ev) {
    for (const cb of chatListeners) {
      try { cb(ev); } catch {}
    }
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
      const customBase = customProviders[p.id]?.baseUrl || baseUrls[p.id] || p.baseUrl;
      return {
        ...p,
        baseUrl: customBase,
        envKey: p.local ? null : (p.id.toUpperCase().replace(/-/g, '_') + '_API_KEY'),
        needsKey: !p.local,
        hasEnvKey: false,
        models,
        available: hasKey,
        configured: hasKey,
        hasKey,
      };
    });
  }

  function getActiveSession() {
    let s = store.sessions.find((x) => x.id === store.activeSessionId);
    if (!s) {
      s = { id: 'sess_' + Date.now(), title: 'Nueva conversación', updatedAt: Date.now(), messages: [] };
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
        workspace: store.workspace,
        provider: store.provider,
        providerId: store.provider,
        model: store.model,
        providers: buildProvidersList(),
        sessionId: sess.id,
        messages: sess.messages,
        projects: store.projects,
        prefs: store.prefs,
        user: store.prefs.userName || 'Matias',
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
              const data = await res.json();
              if (res.ok && Array.isArray(data.models) && data.models.length > 0) {
                store.prefs.fetchedModels = {
                  ...(store.prefs.fetchedModels || {}),
                  [p.id]: data.models,
                };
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
      return { ...store.prefs };
    },
    async setModel(payload) {
      if (payload && payload.provider) store.provider = payload.provider;
      if (payload && payload.model) store.model = payload.model;
      saveStore();
      return { provider: store.provider, model: store.model };
    },
    async listProjects() { return store.projects || []; },
    async selectProject(target) { store.workspace = target; saveStore(); return { ok: true, workspace: target }; },
    async createProject(target) {
      const name = target || ('Proyecto ' + (store.projects.length + 1));
      if (!store.projects.includes(name)) store.projects.push(name);
      store.workspace = name;
      saveStore();
      return { ok: true, workspace: name };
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
        updatedAt: s.updatedAt,
        count: (s.messages || []).length,
      }));
    },
    async newSession() {
      const s = { id: 'sess_' + Date.now(), title: 'Nueva conversación', updatedAt: Date.now(), messages: [] };
      store.sessions.unshift(s);
      store.activeSessionId = s.id;
      saveStore();
      return { id: s.id, messages: [] };
    },
    async loadSession(id) {
      const s = store.sessions.find((x) => x.id === id);
      if (s) {
        store.activeSessionId = s.id;
        saveStore();
        return { id: s.id, title: s.title, messages: s.messages || [] };
      }
      return { id, messages: [] };
    },
    async renameSession(id, title) {
      const s = store.sessions.find((x) => x.id === id);
      if (s) { s.title = title; saveStore(); }
      return { ok: true };
    },
    async deleteSession(id) {
      store.sessions = store.sessions.filter((x) => x.id !== id);
      if (store.activeSessionId === id) store.activeSessionId = store.sessions[0]?.id || null;
      saveStore();
      return { ok: true };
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
      abortCtrl = new AbortController();
      try {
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
            messages: sess.messages.map((m) => ({ role: m.role, content: m.content })),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          emitChat({ type: 'error', error: data.error || 'Error del proveedor' });
          emitChat({ type: 'done' });
          return { ok: false, error: data.error };
        }
        const reply = data.content || '';
        sess.messages.push({ role: 'assistant', content: reply, timestamp: Date.now() });
        sess.updatedAt = Date.now();
        saveStore();
        emitChat({ type: 'text', text: reply, delta: reply });
        emitChat({ type: 'done', text: reply, usage: data.usage || null });

        // Regla fija #2: generar nota de voz estilo WhatsApp (Google AI Studio TTS)
        const geminiKey = (store.prefs.apiKeys || {}).gemini || '';
        fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: reply, apiKey: geminiKey, voice: 'Charon' }),
        })
          .then((r) => r.json())
          .then((ttsData) => {
            if (!ttsData?.audioDataUrl) return;
            const thread = document.getElementById('thread-inner');
            if (!thread) return;
            const box = document.createElement('div');
            box.style.cssText =
              'margin: 8px 0 14px 0; padding: 10px 12px; border-radius: 12px; background: rgba(17,27,33,0.92); border: 1px solid rgba(37,211,102,0.35); display: flex; flex-direction: column; gap: 6px; max-width: 420px;';
            box.innerHTML =
              '<div style="font-size:11px;color:#25d366;font-weight:600;">Nota de voz · OpenGravity (Google AI Studio)</div>' +
              `<audio controls style="width:100%;height:32px;" src="${ttsData.audioDataUrl}"></audio>`;
            thread.appendChild(box);
            thread.scrollTop = thread.scrollHeight;
          })
          .catch(() => {});

        return { ok: true, text: reply };
      } catch (err) {
        const msg = err?.name === 'AbortError' ? 'Cancelado' : (err?.message || 'Error de red');
        emitChat({ type: 'error', error: msg });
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
    async listTools() { return []; },
    async listSkills() { return []; },
    async listDir() { return []; },
    async indexFiles() { return []; },
    async listMcp() { return []; },
    async listScheduled() {
      return store.scheduled || [];
    },
    async saveScheduled(task) {
      const list = store.scheduled || [];
      const item = {
        id: task?.id || ('task_' + Date.now()),
        name: task?.name || 'Tarea autónoma',
        prompt: task?.prompt || '',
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
      if (!task) return { ok: false };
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
      return async () => ({ ok: true });
    },
  });

  // Mostrar cuenta real autenticada (correo + 2FA) y permitir cerrar sesión desde el perfil de Ajustes
  window.addEventListener('DOMContentLoaded', () => {
    const userEl = document.getElementById('settings-user');
    const subEl = document.getElementById('settings-user-sub');
    if (userEl) userEl.textContent = 'Matias';
    if (subEl) subEl.textContent = 'Cerrar sesión';
    const profileBox = userEl?.closest('.settings__profile') || userEl?.parentElement?.parentElement;
    if (profileBox) {
      profileBox.style.cursor = 'pointer';
      profileBox.title = 'Clic para cerrar sesión';
      profileBox.addEventListener('click', async () => {
        if (!confirm('¿Cerrar sesión de OpenGravity?')) return;
        await fetch('/api/auth/logout', { method: 'POST' });
        (window.top || window).location.href = '/login';
      });
    }

    // Buscador rápido de modelos dentro del popover MODELO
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
  });
})();
