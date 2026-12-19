import { NextResponse, type NextRequest } from 'next/server';
import { PROVIDER_CATALOG, findCatalogProvider, type ProviderKind } from '@/lib/providers';

export async function GET() {
  const serverConfigured: Record<string, boolean> = {};
  for (const p of PROVIDER_CATALOG) {
    serverConfigured[p.id] = Boolean(p.envKey && process.env[p.envKey]?.trim());
  }
  return NextResponse.json({ serverConfigured });
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      providerId?: string;
      kind?: ProviderKind;
      baseUrl?: string;
      apiKey?: string;
      extraHeaders?: Record<string, string>;
    };

    const catalog = body.providerId ? findCatalogProvider(body.providerId) : undefined;
    const kind: ProviderKind = body.kind || catalog?.kind || 'openai';
    const rawBaseUrl = (body.baseUrl?.trim() || catalog?.baseUrl || '').replace(/\/+$/, '');
    const apiKey =
      body.apiKey?.trim() || (catalog?.envKey ? process.env[catalog.envKey]?.trim() || '' : '');

    if (!rawBaseUrl) {
      return NextResponse.json({ error: 'Falta Base URL del proveedor.' }, { status: 400 });
    }

    if (kind === 'gemini') {
      if (!apiKey) {
        return NextResponse.json(
          { error: 'Ingresá tu API key de Google Gemini para listar modelos.' },
          { status: 400 }
        );
      }
      const res = await fetch(`${rawBaseUrl}/models?key=${encodeURIComponent(apiKey)}`, {
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        const text = await res.text();
        return NextResponse.json(
          { error: `Gemini error (${res.status}): ${text.slice(0, 200)}` },
          { status: 502 }
        );
      }
      const data = (await res.json()) as {
        models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
      };
      const models = (data.models || [])
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => (m.name || '').replace(/^models\//, ''))
        .filter(Boolean)
        .sort();
      return NextResponse.json({ models });
    }

    if (kind === 'ollama') {
      const res = await fetch(`${rawBaseUrl}/api/tags`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        return NextResponse.json(
          { error: `Ollama no respondió (${res.status})` },
          { status: 502 }
        );
      }
      const data = (await res.json()) as { models?: Array<{ name?: string }> };
      const models = (data.models || []).map((m) => m.name || '').filter(Boolean);
      return NextResponse.json({ models });
    }

    if (kind === 'anthropic') {
      const headers: Record<string, string> = {
        'anthropic-version': '2023-06-01',
        ...(body.extraHeaders || {}),
      };
      if (apiKey) headers['x-api-key'] = apiKey;

      const res = await fetch(`${rawBaseUrl}/models`, {
        headers,
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        return NextResponse.json({
          models: catalog?.defaultModels || ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-latest'],
          note: 'Usando catálogo por defecto de Anthropic.',
        });
      }
      const data = (await res.json()) as { data?: Array<{ id?: string }> };
      const models = (data.data || []).map((m) => m.id || '').filter(Boolean);
      return NextResponse.json({ models });
    }

    const NON_CHAT_MODEL_RE =
      /seedance|sora|veo|kling|runway|luma|pika|hailuo|wan\d|flux|sdxl|stable-diffusion|dall-e|imagen|midjourney|whisper|transcribe|tts|speech|audio-preview|embedding|embed-|rerank|moderation|guardrail|bge-/i;

    const filterChatModels = (ids: string[]) => {
      const chat: string[] = [];
      const specialized: string[] = [];
      for (const id of ids) {
        if (NON_CHAT_MODEL_RE.test(id)) specialized.push(id);
        else chat.push(id);
      }
      return { chat: chat.length > 0 ? chat : ids, specializedCount: specialized.length };
    };

    // OpenAI-compatible
    const headers: Record<string, string> = {
      ...(body.extraHeaders || {}),
    };
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

    const res = await fetch(`${rawBaseUrl}/models`, {
      headers,
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      const text = await res.text();
      return NextResponse.json(
        { error: `Error listando modelos (${res.status}): ${text.slice(0, 200)}` },
        { status: 502 }
      );
    }
    const data = (await res.json()) as { data?: Array<{ id?: string }> };
    const allIds = (data.data || [])
      .map((m) => m.id || '')
      .filter(Boolean)
      .sort();
    const { chat, specializedCount } = filterChatModels(allIds);
    return NextResponse.json({ models: chat, filteredNonChatCount: specializedCount });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error consultando modelos';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
