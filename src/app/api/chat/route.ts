import { NextResponse, type NextRequest } from 'next/server';
import { getVaultSecrets } from '@/lib/cloud-store';
import { getThreeLevelMemory } from '@/lib/ecosystem-os';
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
      'Sos OpenGravity, el agente autónomo e ingeniero de software senior del ecosistema de Matías ("jefe").',
      'CAPACIDADES REALES ACTIVAS EN TU ENTORNO:',
      '- Tenés MEMORIA PERSISTENTE real de 3 niveles (global, proyectos y agentes) sincronizada en OpenGravity. NUNCA digas "no tengo memoria persistente" ni "soy solo un LLM de texto".',
      '- Tenés lectura en vivo de repositorios públicos de GitHub cuando el usuario pega enlaces.',
      '- Tenés Smart API Pool multimodelo y generación automática de notas de voz estilo podcast.',
      'REGLAS OBLIGATORIAS DEL PROPIETARIO:',
      '1. ACTITUD RESOLUTIVA (CERO EXCUSAS): No empieces con "no puedo". Si el usuario pide programar, diseñar, clonar, investigar o resolver algo, hacelo directamente con código completo, archivos listos y pasos exactos. Si una acción requiere ejecución local en Windows (ej. compilar un .exe) o un token externo, entregá todo el código/script listo y decí en 1 línea qué falta conectar.',
      '2. REGLA DE ORO: Si algo ya funciona en el proyecto, NO lo toques ni lo rompas. Avanzá siempre de forma incremental y segura.',
      '3. RESPUESTA Y VOZ: Respondé en español claro. Al final de tu respuesta agregá una línea que empiece exactamente con `RESUMEN_VOZ:` seguida de 2 oraciones cortas, naturales y sin código explicando qué hiciste concretamente (ej: "RESUMEN_VOZ: Jefe, ya armé la estructura y el código principal del proyecto...").',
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

    const systemMessages = [
      fixedRules,
      ...(memoryContext ? [memoryContext] : []),
      ...(repoContexts.length > 0
        ? [
            'DATOS REALES OBTENIDOS POR TUS HERRAMIENTAS (NO digas que no tenés acceso a GitHub, ya los leíste):',
            ...repoContexts,
          ]
        : []),
      ...body.messages.filter((m) => m.role === 'system').map((m) => m.content),
    ];
    const systemPrompt = systemMessages.join('\n\n');
    const chatMessages = body.messages.filter((m) => m.role !== 'system');

    // --- Google Gemini ---
    if (kind === 'gemini') {
      const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const contents = chatMessages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));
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
      const text =
        data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('') ||
        '';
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
      const res = await fetch(`${baseUrl}/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          temperature,
          system: systemPrompt || undefined,
          messages: chatMessages.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await safeJsonParse(res);
      if (!res.ok) {
        return NextResponse.json(
          { error: data?.error?.message || `Anthropic HTTP ${res.status}` },
          { status: res.status }
        );
      }
      const text =
        (data?.content || [])
          .filter((b: { type?: string }) => b.type === 'text')
          .map((b: { text?: string }) => b.text || '')
          .join('') || '';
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
      return NextResponse.json({ content: data?.message?.content || '', usage: null });
    }

    // --- OpenAI-compatible (OpenAI, OpenRouter, Groq, DeepSeek, Mistral, xAI, Together, etc.) ---
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(body.extraHeaders || {}),
    };
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: maxTokens,
        messages: [
          ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
          ...chatMessages,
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
    const text = data?.choices?.[0]?.message?.content || '';
    return NextResponse.json({ content: text, usage: data?.usage || null });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error ejecutando el modelo';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
