# CONTEXTO_UNIFICADO_WEB.md
> Documento vivo para compartir contexto real entre OpenGravity, ChatGPT, Gemini, Grok y Obsidian.
> Descarga siempre la versión más reciente desde: `https://opengravity-web-kohl.vercel.app/api/memory?format=contexto-md`

## Ecosistema
- **OpenGravity (Centro de Operaciones):** `https://opengravity-web-kohl.vercel.app` (UI original en `/` + Dashboard en `/dashboard`)
- **OpenBot (Fuerza de Trabajo 24/7):** `cloud-worker/server.mjs` conectado a `/api/bridge` con locks idempotentes.
- **Jarvis (Director General):** Delega objetivos a 6 Directores y 5 Especialistas vía `/api/jarvis`.
- **Memoria 3 Niveles:** Global (protegida) · Proyecto (aislada) · Agente.
- **Reglas Fijas:** 1) No romper lo que funciona. 2) Modelos gratuitos primero. 3) Regla del 80% entre proyectos. 4) Audio exclusivo sin pisarse.

