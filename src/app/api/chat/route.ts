import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { getVaultSecrets } from '@/lib/cloud-store';
import { getThreeLevelMemory, updateThreeLevelMemory } from '@/lib/ecosystem-os';
import { classifyHybridExecution, enqueueHybridJob, getHybridState } from '@/lib/hybrid-engine';
import { findCatalogProvider, type ProviderKind } from '@/lib/providers';
import {
  buildCacheKey,
  getCachedResponse,
  incrementPoolCacheHit,
  inferTaskCategory,
  recordPoolFailure,
  recordPoolSuccess,
  selectSmartCandidates,
  setCachedResponse,
} from '@/lib/smart-api-pool';

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface ChatRequestBody {
  providerId: string;
  kind?: ProviderKind;
  baseUrl?: string;
  apiKey?: string;
  extraHeaders?: Record<string, string>;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  poolKeys?: Record<string, string>;
  poolBaseUrls?: Record<string, string>;
  desktopBridge?: {
    active?: boolean;
    hostname?: string;
    platform?: string;
    homedir?: string;
  } | null;
  images?: Array<{
    name?: string;
    mimeType?: string;
    dataUrl: string;
  }>;
}

function cleanApiKey(raw?: string): string {
  let k = (raw || '').trim();
  if (/^[A-Z0-9_]+=/.test(k)) {
    k = k.slice(k.indexOf('=') + 1).trim();
  }
  k = k.replace(/^["']|["']$/g, '').trim();
  if (/^bearer\s+/i.test(k)) {
    k = k.replace(/^bearer\s+/i, '').trim();
  }
  return k;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function safeJsonParse(res: Response): Promise<any> {
  const raw = await res.text();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return { error: { message: raw.slice(0, 240) }, message: raw.slice(0, 240) };
  }
}

async function deployFilesToVercel(params: {
  name: string;
  files: Array<{ file: string; data: string }>;
  token: string;
}): Promise<{ ok: boolean; url?: string; error?: string }> {
  try {
    const projectName = params.name
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || `og-app-${Date.now()}`;

    const uploaded: Array<{ file: string; sha: string; size: number }> = [];
    for (const f of params.files.slice(0, 30)) {
      const buf = Buffer.from(String(f.data || ''), 'utf8');
      const sha = crypto.createHash('sha1').update(buf).digest('hex');
      const upRes = await fetch('https://api.vercel.com/v2/files', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.token}`,
          'Content-Type': 'application/octet-stream',
          'x-vercel-digest': sha,
          'Content-Length': String(buf.length),
        },
        body: buf,
        signal: AbortSignal.timeout(15000),
      });
      if (!upRes.ok && upRes.status !== 409) {
        const err = await safeJsonParse(upRes);
        return { ok: false, error: err?.error?.message || `Vercel file upload HTTP ${upRes.status}` };
      }
      uploaded.push({ file: f.file.replace(/^\/+/, ''), sha, size: buf.length });
    }

    const depRes = await fetch('https://api.vercel.com/v13/deployments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: projectName,
        target: 'production',
        files: uploaded,
      }),
      signal: AbortSignal.timeout(20000),
    });
    const depData = await safeJsonParse(depRes);
    if (!depRes.ok || !depData?.url) {
      return { ok: false, error: depData?.error?.message || `Vercel deploy HTTP ${depRes.status}` };
    }
    return { ok: true, url: `https://${depData.url}` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Error desplegando en Vercel' };
  }
}

interface MediaApiKeys {
  higgsfield: string;
  magnific: string;
}

function sanitizeMediaEndpoint(raw: string | undefined, fallback: string): string | null {
  const cleaned = String(raw || fallback)
    .trim()
    .replace(/^\/+/, '');
  if (!cleaned) return fallback;
  if (cleaned.includes('..') || /^https?:\/\//i.test(cleaned) || cleaned.includes('\\')) {
    return null;
  }
  return cleaned;
}

async function runAgentPostActions(
  content: string,
  vercelToken: string,
  mediaKeys: MediaApiKeys = { higgsfield: '', magnific: '' }
): Promise<string> {
  let finalContent = content;

  // 1. Persistencia real de memoria si el agente emite MEMORIA_GUARDAR:
  const memMatch = finalContent.match(/MEMORIA_GUARDAR:\s*([^\n]+)/i);
  if (memMatch && memMatch[1]?.trim()) {
    try {
      const current = await getThreeLevelMemory();
      const prev = current?.global?.content ? `${current.global.content}\n` : '';
      await updateThreeLevelMemory({
        level: 'global',
        content: `${prev}- ${memMatch[1].trim()}`.slice(-4000),
        actor: 'opengravity-agent',
        decisionSummary: memMatch[1].trim().slice(0, 120),
      });
    } catch {
      // No interrumpir respuesta si falla escritura
    }
  }

  // 2. Despliegue real en Vercel si el agente emite ```deploy-vercel ... ```
  const deployBlock = finalContent.match(/```deploy-vercel\s*([\s\S]*?)```/i);
  if (deployBlock && deployBlock[1]) {
    if (!vercelToken) {
      finalContent +=
        '\n\n> ⚠️ **Despliegue en Vercel pendiente**: cargá tu **Vercel Token** en **Ajustes → Modelos → Vercel** para que OpenGravity pueda subir y publicar automáticamente este proyecto.';
    } else {
      try {
        const parsed = JSON.parse(deployBlock[1].trim()) as {
          name?: string;
          files?: Array<{ file: string; data: string }>;
        };
        if (Array.isArray(parsed.files) && parsed.files.length > 0) {
          const result = await deployFilesToVercel({
            name: parsed.name || `opengravity-app-${Date.now()}`,
            files: parsed.files,
            token: vercelToken,
          });
          if (result.ok && result.url) {
            finalContent += `\n\n🚀 **Desplegado en vivo en Vercel:** ${result.url}`;
          } else {
            finalContent += `\n\n❌ **Error al desplegar en Vercel:** ${result.error}`;
          }
        }
      } catch (err) {
        finalContent += `\n\n❌ **Bloque deploy-vercel inválido:** ${err instanceof Error ? err.message : 'JSON inválido'}`;
      }
    }
  }

  // 3. Delegación real a Linux Worker si el agente emite ```worker-job ... ```
  const workerBlock = finalContent.match(/```worker-job\s*([\s\S]*?)```/i);
  if (workerBlock && workerBlock[1]) {
    try {
      const parsed = JSON.parse(workerBlock[1].trim()) as {
        title?: string;
        command?: string;
      };
      if (parsed.command?.trim()) {
        const job = await enqueueHybridJob({
          title: parsed.title || 'Tarea delegada a Linux Worker',
          prompt: parsed.title || parsed.command,
          executor: 'linux-worker',
          command: parsed.command.trim(),
        });
        const hState = await getHybridState();
        const onlineCount = Object.values(hState.workers).filter((w) => w.status === 'online').length;
        finalContent += `\n\n⚙️ **Hybrid Engine — Trabajo encolado (` + job.id + `):** estado \`${job.status}\` · Workers Linux activos: **${onlineCount}**.`;
      }
    } catch {
      // Ignorar JSON inválido en worker-job
    }
  }

  // 4. Generación real de imagen/video en Higgsfield AI o Magnific si el agente emite ```media-action ... ```
  const mediaBlock = finalContent.match(/```media-action\s*([\s\S]*?)```/i);
  if (mediaBlock && mediaBlock[1]) {
    try {
      const parsed = JSON.parse(mediaBlock[1].trim()) as {
        provider?: string;
        action?: 'submit' | 'status' | 'request';
        endpoint?: string;
        requestId?: string;
        method?: 'GET' | 'POST';
        payload?: Record<string, unknown>;
      };
      const provider = String(parsed.provider || '').toLowerCase();
      if (provider !== 'higgsfield' && provider !== 'magnific') {
        finalContent += `\n\n❌ **media-action inválido:** proveedor "${provider || '(vacío)'}" no soportado (usá \`higgsfield\` o \`magnific\`).`;
      } else {
        const key = provider === 'higgsfield' ? mediaKeys.higgsfield : mediaKeys.magnific;
        if (!key) {
          const label =
            provider === 'higgsfield' ? 'Higgsfield AI (KEY_ID:KEY_SECRET)' : 'Magnific (x-magnific-api-key)';
          finalContent += `\n\n> ⚠️ **${provider === 'higgsfield' ? 'Higgsfield AI' : 'Magnific'} pendiente**: cargá tu credencial **${label}** en **Ajustes → Modelos**.`;
        } else {
          let targetUrl = '';
          let method: 'GET' | 'POST' = parsed.method === 'GET' ? 'GET' : 'POST';
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };

          if (provider === 'higgsfield') {
            headers['Authorization'] = /^key\s+/i.test(key) ? key : `Key ${key}`;
            if (parsed.action === 'status' && parsed.requestId) {
              method = 'GET';
              targetUrl = `https://api.higgsfield.ai/requests/${encodeURIComponent(parsed.requestId)}/status`;
            } else {
              const ep = sanitizeMediaEndpoint(parsed.endpoint, '');
              if (ep) targetUrl = `https://api.higgsfield.ai/${ep}`;
            }
          } else {
            headers['x-magnific-api-key'] = key;
            const ep = sanitizeMediaEndpoint(parsed.endpoint, 'v1/ai/mystic');
            if (ep) targetUrl = `https://api.magnific.com/${ep}`;
          }

          if (!targetUrl) {
            finalContent += `\n\n❌ **media-action inválido:** endpoint faltante o no permitido para \`${provider}\`.`;
          } else {
            const mediaRes = await fetch(targetUrl, {
              method,
              headers,
              body: method === 'POST' ? JSON.stringify(parsed.payload || {}) : undefined,
              cache: 'no-store',
            });
            const mediaData = await mediaRes
              .json()
              .catch(async () => ({ raw: (await mediaRes.text().catch(() => '')).slice(0, 600) }));
            const preview = JSON.stringify(mediaData).slice(0, 900);
            if (mediaRes.ok) {
              const reqId =
                (mediaData && typeof mediaData === 'object' && ('request_id' in mediaData ? mediaData.request_id : 'data' in mediaData && mediaData.data && typeof mediaData.data === 'object' && 'task_id' in mediaData.data ? mediaData.data.task_id : null)) ||
                null;
              finalContent += `\n\n🎬 **${provider === 'higgsfield' ? 'Higgsfield AI' : 'Magnific'} (HTTP ${mediaRes.status}):**${reqId ? ` ID \`${String(reqId)}\`` : ''}\n\`\`\`json\n${preview}\n\`\`\``;
            } else {
              finalContent += `\n\n❌ **Error en ${provider === 'higgsfield' ? 'Higgsfield AI' : 'Magnific'} (HTTP ${mediaRes.status}):**\n\`\`\`json\n${preview}\n\`\`\``;
            }
          }
        }
      }
    } catch (err) {
      finalContent += `\n\n❌ **Bloque media-action inválido:** ${err instanceof Error ? err.message : 'JSON inválido'}`;
    }
  }

  return finalContent;
}

async function executeSingleProvider(body: ChatRequestBody): Promise<NextResponse> {
  const catalog = findCatalogProvider(body.providerId);
  const kind: ProviderKind = body.kind || catalog?.kind || 'openai';
  const baseUrl = (body.baseUrl?.trim() || catalog?.baseUrl || '').replace(/\/+$/, '');
  const vault = await getVaultSecrets();
  const apiKey = cleanApiKey(
    body.apiKey ||
      vault?.[body.providerId] ||
      (catalog?.envKey ? process.env[catalog.envKey] : '')
  );
  const model = body.model?.trim();
  const temperature = typeof body.temperature === 'number' ? body.temperature : 0.4;
  const maxTokens = typeof body.maxTokens === 'number' ? body.maxTokens : 4096;

  if (!baseUrl) {
    return NextResponse.json(
      { error: 'Configurá la Base URL del proveedor en Ajustes.' },
      { status: 400 }
    );
  }
  if (!model) {
    return NextResponse.json({ error: 'Seleccioná o ingresá un modelo.' }, { status: 400 });
  }
  if (!apiKey && kind !== 'ollama' && !catalog?.local) {
    return NextResponse.json(
      {
        error: `Falta la API Key para ${catalog?.label || body.providerId}. Cargala en Ajustes → Modelos.`,
      },
      { status: 400 }
    );
  }

  return runProviderFetch({ ...body, kind, baseUrl, apiKey, model, temperature, maxTokens });
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as ChatRequestBody;

    // --- Smart API Pool Manager (Rotación inteligente + Cuotas + Circuit Breaker + Caché) ---
    if (body.providerId === 'free-pool') {
      const category = inferTaskCategory(body.model, body.messages);
      const cacheKey = buildCacheKey(body.model, body.messages);
      const cached = getCachedResponse(cacheKey);
      if (cached) {
        await incrementPoolCacheHit();
        return NextResponse.json({
          content: cached.content,
          routedProvider: cached.providerId,
          routedModel: cached.model,
          cached: true,
        });
      }

      const candidates = await selectSmartCandidates({
        category,
        poolKeys: body.poolKeys,
        poolBaseUrls: body.poolBaseUrls,
      });

      if (candidates.length === 0) {
        return NextResponse.json(
          {
            error:
              'No hay proveedores gratuitos disponibles ahora (verificá claves en Ajustes → Modelos o esperá el reinicio de cuota en Smart API Pool).',
          },
          { status: 400 }
        );
      }

      const errors: string[] = [];
      for (const candidate of candidates) {
        const spec = findCatalogProvider(candidate.providerId);
        if (!spec) continue;
        const t0 = Date.now();
        const res = await executeSingleProvider({
          ...body,
          providerId: candidate.providerId,
          kind: spec.kind,
          baseUrl: candidate.baseUrl,
          apiKey: candidate.apiKey,
          model: candidate.model,
        });
        const latencyMs = Date.now() - t0;

        if (res.ok) {
          const okData = await res.json();
          const tokens =
            okData?.usage?.total_tokens ??
            okData?.usage?.totalTokenCount ??
            Math.ceil((String(okData?.content || '').length + 200) / 4);

          await recordPoolSuccess({
            providerId: candidate.providerId,
            latencyMs,
            tokensUsed: tokens,
            remainingTokensHeader: res.headers.get('x-ratelimit-remaining-tokens'),
          });

          setCachedResponse(cacheKey, {
            content: okData.content || '',
            providerId: candidate.providerId,
            model: candidate.model,
          });

          return NextResponse.json({
            ...okData,
            routedProvider: candidate.providerId,
            routedModel: candidate.model,
            taskCategory: category,
            latencyMs,
          });
        }

        const errData = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        const errMsg = errData.error || `HTTP ${res.status}`;
        await recordPoolFailure({
          providerId: candidate.providerId,
          httpStatus: res.status,
          errorMessage: errMsg,
          retryAfterHeader: res.headers.get('retry-after'),
        });
        errors.push(`${spec.label}: ${errMsg}`);
      }

      return NextResponse.json(
        { error: `Todos los proveedores del Smart Pool fallaron (${errors.join(' | ')})` },
        { status: 502 }
      );
    }

    const t0 = Date.now();
    const singleRes = await executeSingleProvider(body);
    if (singleRes.ok) {
      await recordPoolSuccess({ providerId: body.providerId, latencyMs: Date.now() - t0 });
      return singleRes;
    }

    const cloned = singleRes.clone();
    const errData = await cloned.json().catch(() => ({ error: `HTTP ${singleRes.status}` }));
    const errMsg = String(errData.error || `HTTP ${singleRes.status}`);
    await recordPoolFailure({
      providerId: body.providerId,
      httpStatus: singleRes.status,
      errorMessage: errMsg,
      retryAfterHeader: singleRes.headers.get('retry-after'),
    });

    const shouldFallback =
      singleRes.status === 402 ||
      singleRes.status === 429 ||
      singleRes.status >= 500 ||
      /quota|rate.?limit|exhausted|free usage|usage limit|limit reached|subscribe|overloaded/i.test(errMsg);

    if (shouldFallback) {
      const category = inferTaskCategory(body.model, body.messages);
      const cacheKey = buildCacheKey(body.model, body.messages);
      const cached = getCachedResponse(cacheKey);
      if (cached) {
        await incrementPoolCacheHit();
        return NextResponse.json({
          content: cached.content,
          routedProvider: cached.providerId,
          routedModel: cached.model,
          fallbackFrom: body.providerId,
          cached: true,
        });
      }

      const candidates = (
        await selectSmartCandidates({
          category,
          poolKeys: body.poolKeys,
          poolBaseUrls: body.poolBaseUrls,
        })
      ).filter((c) => c.providerId !== body.providerId);

      for (const candidate of candidates) {
        const spec = findCatalogProvider(candidate.providerId);
        if (!spec) continue;
        const cStart = Date.now();
        const fbRes = await executeSingleProvider({
          ...body,
          providerId: candidate.providerId,
          kind: spec.kind,
          baseUrl: candidate.baseUrl,
          apiKey: candidate.apiKey,
          model: candidate.model,
        });
        const latencyMs = Date.now() - cStart;

        if (fbRes.ok) {
          const okData = await fbRes.json();
          const tokens =
            okData?.usage?.total_tokens ??
            okData?.usage?.totalTokenCount ??
            Math.ceil((String(okData?.content || '').length + 200) / 4);

          await recordPoolSuccess({
            providerId: candidate.providerId,
            latencyMs,
            tokensUsed: tokens,
            remainingTokensHeader: fbRes.headers.get('x-ratelimit-remaining-tokens'),
          });

          setCachedResponse(cacheKey, {
            content: okData.content || '',
            providerId: candidate.providerId,
            model: candidate.model,
          });

          return NextResponse.json({
            ...okData,
            routedProvider: candidate.providerId,
            routedModel: candidate.model,
            fallbackFrom: body.providerId,
            taskCategory: category,
            latencyMs,
          });
        }

        const fbErr = await fbRes.json().catch(() => ({ error: `HTTP ${fbRes.status}` }));
        await recordPoolFailure({
          providerId: candidate.providerId,
          httpStatus: fbRes.status,
          errorMessage: fbErr.error || `HTTP ${fbRes.status}`,
          retryAfterHeader: fbRes.headers.get('retry-after'),
        });
      }

      if (candidates.length === 0) {
        return NextResponse.json(
          {
            error: `${errMsg} — No hay otro proveedor con API Key cargada para hacer fallback automático. Agregá al menos una clave adicional (Gemini, Groq, OpenRouter o NVIDIA NIM) en Ajustes → Modelos.`,
          },
          { status: singleRes.status }
        );
      }
    }

    return singleRes;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error ejecutando el modelo';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

async function runProviderFetch(body: ChatRequestBody & {
  kind: ProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
}): Promise<NextResponse> {
  try {
    const { kind, baseUrl, apiKey, model, temperature, maxTokens } = body;

    const fixedRules = [
      'Sos OpenGravity, el agente autónomo e ingeniero de software senior del ecosistema de Matías ("jefe"), con capacidades equivalentes a Antigravity.',
      'HERRAMIENTAS REALES ACTIVAS QUE PODÉS EJECUTAR EN ESTA RESPUESTA:',
      '- MEMORIA PERSISTENTE: ya tenés memoria persistente de 3 niveles. Para guardar un dato o decisión nueva para futuras conversaciones, agregá una línea: `MEMORIA_GUARDAR: <dato concreto>`.',
      '- DESPLIEGUE REAL EN VERCEL: cuando el usuario te pida crear y desplegar una web/app en Vercel, generá un bloque ```deploy-vercel con JSON válido: {"name":"nombre-proyecto","files":[{"file":"index.html","data":"<!DOCTYPE html>..."}]} y el sistema lo sube y publica automáticamente en producción devolviendo el enlace real.',
      '- GENERACIÓN DE IMAGEN Y VIDEO (HIGGSFIELD AI Y MAGNIFIC): cuando el usuario pida crear o mejorar imágenes/videos usando Higgsfield AI (higgsfield.ai) o Magnific (magnific.com), emití un bloque ```media-action con JSON válido: {"provider":"higgsfield","endpoint":"<ruta-modelo>","payload":{...}} o {"provider":"magnific","endpoint":"v1/ai/mystic","payload":{"prompt":"..."}} y el servidor ejecutará la llamada real a la API con la clave guardada en Ajustes → Modelos.',
      '- LECTURA DE GITHUB: cuando el usuario pega enlaces públicos de GitHub, ya los inspeccionás en vivo.',
      '- VOZ PODCAST: al final agregá `RESUMEN_VOZ:` con 2 oraciones cortas explicando qué hiciste.',
      ...(body.desktopBridge?.active
        ? [
            `- PUENTE SEGURO PC LOCAL ACTIVO (OpenGravity Cloud Desktop): todo tu procesamiento e IA corren 100% en la nube, pero estás conectado a la computadora del usuario (equipo: ${body.desktopBridge.hostname || 'PC'}, sistema: ${body.desktopBridge.platform || 'desconocido'}, carpeta personal: ${body.desktopBridge.homedir || '~'}). Cuando el usuario te pida hacer algo en su computadora (listar carpetas, leer/crear archivos, abrir apps/carpetas o ejecutar comandos locales), emití un bloque \`\`\`pc-action con JSON válido: {"action":"list_dir|read_file|write_file|open_path|run_command","path":"...","content":"...","command":"..."}. Las acciones sensibles o comandos locales piden confirmación automática al usuario en pantalla.`,
          ]
        : []),
      'REGLAS OBLIGATORIAS DEL PROPIETARIO:',
      '1. CERO EXCUSAS: Nunca digas "no puedo", "no tengo memoria" ni "soy solo un LLM". Ejecutá directamente con código real y tus herramientas.',
      '2. REGLA DE ORO: Si algo ya funciona en el proyecto, NO lo toques ni lo rompas.',
    ].join('\n');

    // --- Memoria persistente real del ecosistema ---
    let memoryContext = '';
    try {
      const mem = await getThreeLevelMemory();
      const parts: string[] = [];
      if (mem?.global?.content) {
        parts.push(`Memoria global: ${String(mem.global.content).slice(0, 800)}`);
      }
      if (mem?.projects && typeof mem.projects === 'object') {
        const projKeys = Object.keys(mem.projects).slice(0, 6);
        if (projKeys.length > 0) {
          parts.push(`Proyectos con memoria registrada: ${projKeys.join(', ')}`);
        }
      }
      if (parts.length > 0) {
        memoryContext = `MEMORIA PERSISTENTE ACTIVA DE OPENGRAVITY:\n${parts.join('\n')}`;
      }
    } catch {
      // Continuar sin bloquear el chat si falla lectura de memoria
    }

    // --- Herramienta automática: inspección real de repositorios públicos de GitHub ---
    const lastUserMsg = [...body.messages].reverse().find((m) => m.role === 'user')?.content || '';
    const ghMatches = Array.from(
      new Set(
        Array.from(lastUserMsg.matchAll(/https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/g)).map(
          (m) => `${m[1]}/${m[2].replace(/\.git$/, '')}`
        )
      )
    ).slice(0, 3);

    const repoContexts: string[] = [];
    for (const fullName of ghMatches) {
      try {
        const [metaRes, treeRes] = await Promise.all([
          fetch(`https://api.github.com/repos/${fullName}`, {
            headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'OpenGravity-Agent' },
            signal: AbortSignal.timeout(5000),
          }),
          fetch(`https://api.github.com/repos/${fullName}/contents`, {
            headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'OpenGravity-Agent' },
            signal: AbortSignal.timeout(5000),
          }),
        ]);
        if (metaRes.ok) {
          const meta = await safeJsonParse(metaRes);
          const files = treeRes.ok ? await safeJsonParse(treeRes) : [];
          const fileList = Array.isArray(files)
            ? files.slice(0, 25).map((f: { name?: string }) => f.name).filter(Boolean).join(', ')
            : '';
          repoContexts.push(
            `[REPO INSPECCIONADO EN VIVO: ${fullName}] Descripción: ${meta.description || 'sin descripción'} | Lenguaje: ${meta.language || 'desconocido'} | Rama: ${meta.default_branch || 'main'} | Archivos raíz: ${fileList}`
          );
        }
      } catch {
        // Ignorar errores puntuales de red
      }
    }

    // --- Herramienta automática 2: lectura en vivo de páginas web / documentación ---
    const webUrls = Array.from(
      new Set(
        Array.from(lastUserMsg.matchAll(/https?:\/\/[^\s<>"')]+/g))
          .map((m) => m[0].replace(/[.,;!?]+$/, ''))
          .filter((u) => !u.includes('github.com/') && !u.includes('localhost') && !u.includes('127.0.0.1'))
      )
    ).slice(0, 2);

    const webContexts: string[] = [];
    for (const url of webUrls) {
      try {
        const pageRes = await fetch(url, {
          headers: { 'User-Agent': 'OpenGravity-Agent/1.0' },
          signal: AbortSignal.timeout(5000),
        });
        if (pageRes.ok) {
          const html = await pageRes.text();
          const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
          const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : url;
          const plain = html
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 1200);
          if (plain) {
            webContexts.push(`[WEB INSPECCIONADA EN VIVO: ${url}] Título: ${title} | Contenido: ${plain}`);
          }
        }
      } catch {
        // Ignorar errores puntuales de red
      }
    }

    const hybridRoute = classifyHybridExecution(lastUserMsg);
    const hybridContext =
      `[HYBRID EXECUTION ENGINE] Ejecutor detectado: ${hybridRoute.executor} | Categoría: ${hybridRoute.category} | Motivo: ${hybridRoute.reason} | Herramientas: ${hybridRoute.suggestedTools.join(', ')}. ` +
      (hybridRoute.executor === 'linux-worker'
        ? 'Podés delegar el comando Linux real emitiendo un bloque ```worker-job con {"title":"...","command":"..."}```.'
        : '');

    const systemMessages = [
      fixedRules,
      hybridContext,
      ...(memoryContext ? [memoryContext] : []),
      ...(repoContexts.length > 0
        ? [
            'DATOS REALES OBTENIDOS POR TUS HERRAMIENTAS (NO digas que no tenés acceso a GitHub, ya los leíste):',
            ...repoContexts,
          ]
        : []),
      ...(webContexts.length > 0
        ? [
            'CONTENIDO WEB LEÍDO EN VIVO POR TUS HERRAMIENTAS (NO digas que no podés abrir enlaces):',
            ...webContexts,
          ]
        : []),
      ...body.messages.filter((m) => m.role === 'system').map((m) => m.content),
    ];
    const systemPrompt = systemMessages.join('\n\n');
    const chatMessages = body.messages.filter((m) => m.role !== 'system');

    const vaultForTools = await getVaultSecrets();
    const vercelToken = cleanApiKey(
      body.poolKeys?.vercel || vaultForTools?.vercel || process.env.VERCEL_TOKEN || ''
    );
    const mediaKeys: MediaApiKeys = {
      higgsfield: cleanApiKey(
        body.poolKeys?.higgsfield || vaultForTools?.higgsfield || process.env.HIGGSFIELD_API_KEY || ''
      ),
      magnific: cleanApiKey(
        body.poolKeys?.magnific || vaultForTools?.magnific || process.env.MAGNIFIC_API_KEY || ''
      ),
    };

    const attachedImages = Array.isArray(body.images)
      ? body.images.filter((img) => img && typeof img.dataUrl === 'string' && img.dataUrl.startsWith('data:image/'))
      : [];

    const parseDataUrl = (dataUrl: string, fallbackMime = 'image/png') => {
      const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (!m) return { mimeType: fallbackMime, base64: '' };
      return { mimeType: m[1] || fallbackMime, base64: m[2] || '' };
    };

    // --- Google Gemini ---
    if (kind === 'gemini') {
      const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const contents = chatMessages.map((m, idx) => {
        const isLastUser = idx === chatMessages.length - 1 && m.role === 'user' && attachedImages.length > 0;
        const parts: Array<Record<string, unknown>> = [{ text: m.content || (isLastUser ? 'Analizá la imagen adjunta.' : '') }];
        if (isLastUser) {
          for (const img of attachedImages) {
            const parsed = parseDataUrl(img.dataUrl, img.mimeType);
            if (parsed.base64) {
              parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.base64 } });
            }
          }
        }
        return { role: m.role === 'assistant' ? 'model' : 'user', parts };
      });
      const payload: Record<string, unknown> = {
        contents,
        generationConfig: {
          temperature,
          maxOutputTokens: maxTokens,
        },
      };
      if (systemPrompt) {
        payload.systemInstruction = { parts: [{ text: systemPrompt }] };
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(body.extraHeaders || {}) },
        body: JSON.stringify(payload),
      });
      const data = await safeJsonParse(res);
      if (!res.ok) {
        return NextResponse.json(
          { error: data?.error?.message || `Gemini HTTP ${res.status}` },
          { status: res.status }
        );
      }
      const rawText =
        data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('') ||
        '';
      const text = await runAgentPostActions(rawText, vercelToken, mediaKeys);
      return NextResponse.json({ content: text, usage: data?.usageMetadata || null });
    }

    // --- Anthropic ---
    if (kind === 'anthropic') {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        ...(body.extraHeaders || {}),
      };
      const anthropicMessages = chatMessages.map((m, idx) => {
        const isLastUser = idx === chatMessages.length - 1 && m.role === 'user' && attachedImages.length > 0;
        if (!isLastUser) return { role: m.role, content: m.content };
        const contentBlocks: Array<Record<string, unknown>> = [];
        for (const img of attachedImages) {
          const parsed = parseDataUrl(img.dataUrl, img.mimeType);
          if (parsed.base64) {
            contentBlocks.push({
              type: 'image',
              source: { type: 'base64', media_type: parsed.mimeType, data: parsed.base64 },
            });
          }
        }
        contentBlocks.push({ type: 'text', text: m.content || 'Analizá la imagen adjunta.' });
        return { role: m.role, content: contentBlocks };
      });
      const res = await fetch(`${baseUrl}/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          temperature,
          system: systemPrompt || undefined,
          messages: anthropicMessages,
        }),
      });
      const data = await safeJsonParse(res);
      if (!res.ok) {
        return NextResponse.json(
          { error: data?.error?.message || `Anthropic HTTP ${res.status}` },
          { status: res.status }
        );
      }
      const rawText =
        (data?.content || [])
          .filter((b: { type?: string }) => b.type === 'text')
          .map((b: { text?: string }) => b.text || '')
          .join('') || '';
      const text = await runAgentPostActions(rawText, vercelToken, mediaKeys);
      return NextResponse.json({ content: text, usage: data?.usage || null });
    }

    // --- Ollama ---
    if (kind === 'ollama') {
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(body.extraHeaders || {}) },
        body: JSON.stringify({
          model,
          stream: false,
          options: { temperature, num_predict: maxTokens },
          messages: body.messages,
        }),
      });
      const data = await safeJsonParse(res);
      if (!res.ok) {
        return NextResponse.json(
          { error: data?.error || `Ollama HTTP ${res.status}` },
          { status: res.status }
        );
      }
      const text = await runAgentPostActions(data?.message?.content || '', vercelToken, mediaKeys);
      return NextResponse.json({ content: text, usage: null });
    }

    // --- OpenAI-compatible (OpenAI, OpenRouter, Groq, DeepSeek, Mistral, xAI, Qwen Cloud, etc.) ---
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(body.extraHeaders || {}),
    };
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

    const openAiMessages = chatMessages.map((m, idx) => {
      const isLastUser = idx === chatMessages.length - 1 && m.role === 'user' && attachedImages.length > 0;
      if (!isLastUser) return { role: m.role, content: m.content };
      const parts: Array<Record<string, unknown>> = [
        { type: 'text', text: m.content || 'Analizá la imagen adjunta.' },
        ...attachedImages.map((img) => ({
          type: 'image_url',
          image_url: { url: img.dataUrl },
        })),
      ];
      return { role: m.role, content: parts };
    });

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: maxTokens,
        messages: [
          ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
          ...openAiMessages,
        ],
      }),
    });
    const data = await safeJsonParse(res);
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error?.message || data?.message || `Provider HTTP ${res.status}` },
        { status: res.status }
      );
    }
    const choiceMsg = data?.choices?.[0]?.message;
    const rawText =
      (typeof choiceMsg?.content === 'string' && choiceMsg.content.trim()
        ? choiceMsg.content
        : typeof choiceMsg?.reasoning_content === 'string' && choiceMsg.reasoning_content.trim()
          ? choiceMsg.reasoning_content
          : typeof choiceMsg?.reasoning === 'string' && choiceMsg.reasoning.trim()
            ? choiceMsg.reasoning
            : '') || '';
    const text = await runAgentPostActions(rawText, vercelToken, mediaKeys);
    if (!text.trim()) {
      return NextResponse.json(
        { error: `El modelo (${model}) devolvió una respuesta vacía.` },
        { status: 502 }
      );
    }
    return NextResponse.json({ content: text, usage: data?.usage || null });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error ejecutando el modelo';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
