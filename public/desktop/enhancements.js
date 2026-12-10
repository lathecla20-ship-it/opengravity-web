(function () {
  'use strict';

  const HOT_UPDATE_VERSION = '2026.12.10-v2';
  if (window.__ogEnhancementsVersion === HOT_UPDATE_VERSION) return;
  window.__ogEnhancementsVersion = HOT_UPDATE_VERSION;

  function pcm16ToWavDataUrl(base64Pcm, sampleRate) {
    const bin = atob(base64Pcm);
    const pcmLen = bin.length;
    const buf = new ArrayBuffer(44 + pcmLen);
    const view = new DataView(buf);
    const writeStr = (o, s) => {
      for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + pcmLen, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, pcmLen, true);
    const out = new Uint8Array(buf, 44);
    for (let i = 0; i < pcmLen; i++) out[i] = bin.charCodeAt(i);
    let wavBin = '';
    const all = new Uint8Array(buf);
    for (let i = 0; i < all.length; i++) wavBin += String.fromCharCode(all[i]);
    return 'data:audio/wav;base64,' + btoa(wavBin);
  }

  async function renderDesktopVoiceNote(replyText) {
    try {
      const prefs = (await window.api?.getPrefs?.()) || {};
      const apiKey = (prefs.apiKeys || {}).gemini || '';
      if (!apiKey || !replyText || replyText.trim().length < 8) return;
      const thread = document.getElementById('thread-inner');
      if (!thread) return;

      const box = document.createElement('div');
      box.style.cssText =
        'margin: 8px 0 14px 0; padding: 10px 12px; border-radius: 12px; background: rgba(17,27,33,0.92); border: 1px solid rgba(37,211,102,0.35); display: flex; flex-direction: column; gap: 6px; max-width: 420px;';
      box.innerHTML =
        '<div style="font-size:11px;color:#25d366;font-weight:600;">Nota de voz · Generando audio (Google AI Studio)...</div>';
      thread.appendChild(box);
      thread.scrollTop = thread.scrollHeight;

      const clean = replyText
        .replace(/```[\s\S]*?```/g, ' código actualizado. ')
        .replace(/[#*_`>\[\]]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 420);

      const prompt =
        `Lee en voz masculina grave de locutor profesional estilo podcast, en español latinoamericano natural. Empezá con "Jefe," una sola vez y resumí brevemente este avance como una nota de voz de WhatsApp:\n\n${clean}`;

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Charon' } } },
            },
          }),
        }
      );
      const data = await res.json();
      const part = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (!res.ok || !part?.data) {
        box.style.borderColor = 'rgba(245,158,11,0.35)';
        box.innerHTML = `<div style="font-size:11px;color:#fbbf24;">Audio no disponible: ${data?.error?.message || 'Verificá tu clave Gemini.'}</div>`;
        return;
      }
      const mime = part.mimeType || 'audio/L16;rate=24000';
      const rateMatch = mime.match(/rate=(\d+)/);
      const rate = rateMatch ? Number(rateMatch[1]) : 24000;
      const src =
        mime.includes('L16') || mime.includes('pcm')
          ? pcm16ToWavDataUrl(part.data, rate)
          : `data:${mime};base64,${part.data}`;

      box.innerHTML =
        '<div style="font-size:11px;color:#25d366;font-weight:600;">Nota de voz · OpenGravity Desktop (Google AI Studio)</div>' +
        `<audio controls style="width:100%;height:32px;" src="${src}"></audio>`;
    } catch {}
  }

  function applyEnhancements() {
    // 1. Ícono de correo en el avatar de perfil
    const userEl = document.getElementById('settings-user');
    const profileBox = userEl?.closest('.settings__profile') || userEl?.parentElement?.parentElement;
    const avatarEl = profileBox?.querySelector('.settings__avatar');
    if (avatarEl) {
      avatarEl.style.cssText =
        'display:inline-flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#0078d4,#0f6cbd);color:#fff;overflow:hidden;';
      avatarEl.innerHTML =
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="3"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>';
    }

    // 2. Botón 1-clic "↻ Actualizar" en el pie de Ajustes para traer cambios de la nube sin reinstalar .exe
    const navFooter = document.querySelector('.settings__nav-footer');
    if (navFooter && !document.getElementById('og-ota-update-btn')) {
      const btn = document.createElement('button');
      btn.id = 'og-ota-update-btn';
      btn.type = 'button';
      btn.className = 'settings__nav-item';
      btn.textContent = '↻ Actualizar desde la nube';
      btn.style.cssText = 'color: #a78bfa; font-weight: 500;';
      btn.addEventListener('click', async () => {
        btn.textContent = '↻ Actualizando...';
        try {
          if (typeof window.__ogCheckHotUpdate === 'function') {
            await window.__ogCheckHotUpdate(true);
            btn.textContent = '✓ Actualizado (recargando...)';
            setTimeout(() => window.location.reload(), 600);
          } else {
            window.location.reload();
          }
        } catch {
          btn.textContent = '↻ Reintentar actualización';
        }
      });
      navFooter.insertBefore(btn, navFooter.firstChild);
    }

    // 3. Buscador rápido de modelos en #model-popover (idéntico a la versión Web)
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

    // 4. Nota de voz automática al finalizar cada turno del agente en Desktop
    if (!window.__ogDesktopVoiceHooked && window.api?.onChatEvent) {
      window.__ogDesktopVoiceHooked = true;
      let accText = '';
      window.api.onChatEvent((ev) => {
        if (ev?.type === 'turn-start' || ev?.type === 'stream_reset') {
          accText = '';
        } else if (ev?.type === 'text' && ev.text && !ev.planner) {
          accText += ev.text;
        } else if (ev?.type === 'done') {
          const finalTxt = accText || ev?.text || '';
          accText = '';
          if (finalTxt) void renderDesktopVoiceNote(finalTxt);
        }
      });
    }

    // 5. Regla fija: reproducción exclusiva de audio (nunca se pisan dos audios)
    if (!window.__ogExclusiveAudioInstalled) {
      window.__ogExclusiveAudioInstalled = true;
      const tabId = 'og_desk_' + Math.random().toString(36).slice(2) + '_' + Date.now();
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
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', applyEnhancements);
  } else {
    applyEnhancements();
  }
})();
