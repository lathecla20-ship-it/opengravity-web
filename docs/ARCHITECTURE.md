# ARCHITECTURE — OpenGravity Ecosystem OS

- **A. OpenGravity Web (Vercel):** UI original en `/`, Dashboard real en `/dashboard`, Auth 2FA fail-closed en `src/proxy.ts`.
- **B. OpenBot Worker 24/7:** `cloud-worker/server.mjs` (Cloud Run) consume `/api/bridge` con locks distribuidos, heartbeats y reintentos.
- **C. Cloud Bridge:** `/api/bridge` + `src/lib/cloud-bridge.ts` (idempotencia, aprobación por niveles 1/2/3, registro de consumo).
- **D. Obsidian Vault:** `obsidian-vault/` + `/api/memory?format=contexto-md`.

