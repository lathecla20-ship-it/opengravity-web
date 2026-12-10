# SECURITY
- Login 2FA propietario (PBKDF2-SHA256 310k + TOTP RFC 6238 + cookie HttpOnly HMAC-SHA256).
- Bóveda cifrada AES-256-GCM (`/api/secrets`).
- `/api/bridge` y `/api/cron/automations` fail-closed con `CRON_SECRET`.
- 3 niveles de autonomía (Nivel 2 y 3 bloqueados hasta aprobación manual).
- Memoria global protegida (HTTP 403 para agentes no autorizados).

