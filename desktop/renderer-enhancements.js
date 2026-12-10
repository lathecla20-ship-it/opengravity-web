(function () {
  'use strict';

  const CLOUD_ENHANCEMENTS_URL = 'https://opengravity-web-kohl.vercel.app/desktop/enhancements.js';
  const CACHE_KEY = 'og_desktop_ota_enhancements_v1';

  function execCode(code) {
    if (!code || typeof code !== 'string') return;
    try {
      const fn = new Function(code);
      fn();
    } catch (err) {
      console.error('[og-ota] Error aplicando actualización:', err);
    }
  }

  async function checkHotUpdate(force) {
    try {
      const res = await fetch(`${CLOUD_ENHANCEMENTS_URL}?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!res.ok) return false;
      const code = await res.text();
      if (!code || code.length < 50) return false;
      const prev = localStorage.getItem(CACHE_KEY);
      localStorage.setItem(CACHE_KEY, code);
      if (force || code !== prev) {
        execCode(code);
      }
      return true;
    } catch {
      return false;
    }
  }

  window.__ogCheckHotUpdate = checkHotUpdate;

  // 1. Aplica instantáneamente la versión en caché local (funciona incluso sin internet)
  try {
    const cached = localStorage.getItem(CACHE_KEY);
    if (cached) execCode(cached);
  } catch {}

  // 2. Descarga y aplica en segundo plano la última versión desde Vercel al iniciar
  void checkHotUpdate(false);
})();
