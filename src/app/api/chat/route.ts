import { NextResponse, type NextRequest } from 'next/server';
import { findCatalogProvider, type ProviderKind } from '@/lib/providers';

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

const FREE_POOL_CHAIN: Array<{ id: string; modelMap: Record<string, string> }> = [
  {
    id: 'gemini',
    modelMap: {
      'auto-free-best': 'gemini-2.5-flash',
      'auto-free-coding': 'gemini-2.5-pro',
      'auto-free-fast': 'gemini-2.0-flash',
    },
  },
  {
    id: 'nvidia-nim',
    modelMap: {
      'auto-free-best': 'deepseek-ai/deepseek-r1',
      'auto-free-coding': 'qwen/qwen2.5-coder-32b-instruct',
      'auto-free-fast': 'meta/llama-3.3-70b-instruct',
    },
  },
  {
    id: 'groq',
    modelMap: {
      'auto-free-best': 'llama-3.3-70b-versatile',
      'auto-free-coding': 'qwen-qwq-32b',
      'auto-free-fast': 'llama-3.1-8b-instant',
    },
  },
  {
    id: 'openrouter',
    modelMap: {
      'auto-free-best': 'meta-llama/llama-3.3-70b-instruct:free',
      'auto-free-coding': 'qwen/qwen-2.5-coder-32b-instruct:free',
      'auto-free-fast': 'meta-llama/llama-3.3-70b-instruct:free',
    },
  },
  {
    id: 'cerebras',
    modelMap: {
      'auto-free-best': 'llama-3.3-70b',
      'auto-free-coding': 'llama-3.3-70b',
      'auto-free-fast': 'llama3.1-8b',
    },
  },
  {
    id: 'zai',
    modelMap: {
      'auto-free-best': 'glm-4.5',
      'auto-free-coding': 'glm-4.5',
      'auto-free-fast': 'glm-4-plus',
    },
  },
  {
    id: 'cloudflare-ai',
    modelMap: {
      'auto-free-best': '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      'auto-free-coding': '@cf/qwen/qwen2.5-coder-32b-instruct',
      'auto-free-fast': '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    },
  },
];

async function executeSingleProvider(body: ChatRequestBody): Promise<NextResponse> {
  const catalog = findCatalogProvider(body.providerId);
  const kind: ProviderKind = body.kind || catalog?.kind || 'openai';
  const baseUrl = (body.baseUrl?.trim() || catalog?.baseUrl || '').replace(/\/+$/, '');
  const apiKey =
    body.apiKey?.trim() || (catalog?.envKey ? process.env[catalog.envKey]?.trim() || '' : '');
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

    // --- Free Pool Auto-Fallback Router (Estilo FreeLLMAPI) ---
    if (body.providerId === 'free-pool') {
      const errors: string[] = [];
      for (const candidate of FREE_POOL_CHAIN) {
        const spec = findCatalogProvider(candidate.id);
        if (!spec) continue;
        const key =
          body.poolKeys?.[candidate.id]?.trim() ||
          (spec.envKey ? process.env[spec.envKey]?.trim() || '' : '');
        if (!key) continue;
        const base = (body.poolBaseUrls?.[candidate.id]?.trim() || spec.baseUrl).replace(/\/+$/, '');
        if (candidate.id === 'cloudflare-ai' && base.includes('TU_ACCOUNT_ID')) continue;

        const chosenModel =
          candidate.modelMap[body.model] || candidate.modelMap['auto-free-best'];
        const res = await executeSingleProvider({
          ...body,
          providerId: candidate.id,
          kind: spec.kind,
          baseUrl: base,
          apiKey: key,
          model: chosenModel,
        });
        if (res.ok) {
          const okData = await res.json();
          return NextResponse.json({
            ...okData,
            routedProvider: candidate.id,
            routedModel: chosenModel,
          });
        }
        const errData = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        errors.push(`${spec.label}: ${errData.error || res.status}`);
      }
      return NextResponse.json(
        {
          error:
            errors.length > 0
              ? `Todos los proveedores gratuitos fallaron (${errors.join(' | ')})`
              : 'Cargá al menos una clave gratuita (Gemini, NVIDIA NIM, Groq, OpenRouter, Cerebras, Z.ai o Cloudflare) en Ajustes → Modelos.',
        },
        { status: 400 }
      );
    }

    return await executeSingleProvider(body);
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
      'REGLAS OBLIGATORIAS DEL PROPIETARIO:',
      '1. REGLA DE ORO: Si algo ya funciona en el proyecto, NO lo toques ni lo rompas. Avanzá siempre de forma incremental y segura.',
      '2. Respondé siempre en español claro explicando el avance concreto de lo que hiciste.',
    ].join('\n');

    const systemMessages = [
      fixedRules,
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
      const data = await res.json();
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
      const data = await res.json();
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
      const data = await res.json();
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
        messages: body.messages,
      }),
    });
    const data = await res.json();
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
