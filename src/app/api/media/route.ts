import { NextResponse, type NextRequest } from 'next/server';
import { getVaultSecrets } from '@/lib/cloud-store';

type MediaProvider = 'higgsfield' | 'magnific';

interface MediaRequestBody {
  provider?: MediaProvider;
  action?: 'submit' | 'status' | 'request';
  endpoint?: string;
  requestId?: string;
  method?: 'GET' | 'POST';
  payload?: Record<string, unknown>;
  apiKey?: string;
}

function cleanSecret(raw?: string): string {
  let k = (raw || '').trim();
  if (/^[A-Z0-9_]+=/.test(k)) {
    k = k.slice(k.indexOf('=') + 1).trim();
  }
  return k.replace(/^["']|["']$/g, '').trim();
}

function sanitizeRelativeEndpoint(raw: string | undefined, fallback: string): string | null {
  const cleaned = String(raw || fallback)
    .trim()
    .replace(/^\/+/, '');
  if (!cleaned) return fallback;
  if (cleaned.includes('..') || /^https?:\/\//i.test(cleaned) || cleaned.includes('\\')) {
    return null;
  }
  return cleaned;
}

function formatHiggsfieldAuth(rawKey: string): string {
  const trimmed = cleanSecret(rawKey);
  if (/^key\s+/i.test(trimmed)) return trimmed;
  return `Key ${trimmed}`;
}

async function resolveMediaKey(provider: MediaProvider, bodyKey?: string): Promise<string> {
  const direct = cleanSecret(bodyKey);
  if (direct) return direct;

  const vault = await getVaultSecrets();
  const fromVault = cleanSecret(vault?.[provider]);
  if (fromVault) return fromVault;

  if (provider === 'higgsfield') {
    return cleanSecret(process.env.HIGGSFIELD_API_KEY);
  }
  return cleanSecret(process.env.MAGNIFIC_API_KEY);
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as MediaRequestBody;
    const provider = body.provider;

    if (provider !== 'higgsfield' && provider !== 'magnific') {
      return NextResponse.json(
        { ok: false, error: 'Proveedor inválido. Usá "higgsfield" o "magnific".' },
        { status: 400 }
      );
    }

    const apiKey = await resolveMediaKey(provider, body.apiKey);
    if (!apiKey) {
      const label =
        provider === 'higgsfield'
          ? 'Higgsfield AI (KEY_ID:KEY_SECRET)'
          : 'Magnific (x-magnific-api-key)';
      return NextResponse.json(
        {
          ok: false,
          error: `Falta la API Key de ${label}. Cargala en Ajustes → Modelos.`,
        },
        { status: 400 }
      );
    }

    const action = body.action || 'submit';

    if (provider === 'higgsfield') {
      const headers: Record<string, string> = {
        Authorization: formatHiggsfieldAuth(apiKey),
        'Content-Type': 'application/json',
      };

      if (action === 'status') {
        const requestId = String(body.requestId || '').trim();
        if (!requestId) {
          return NextResponse.json(
            { ok: false, error: 'Falta requestId para consultar el estado en Higgsfield AI.' },
            { status: 400 }
          );
        }
        const url = `https://api.higgsfield.ai/requests/${encodeURIComponent(requestId)}/status`;
        const res = await fetch(url, { method: 'GET', headers, cache: 'no-store' });
        const data = await res.json().catch(async () => ({ raw: await res.text().catch(() => '') }));
        return NextResponse.json({ ok: res.ok, status: res.status, provider, data }, { status: res.ok ? 200 : res.status });
      }

      const relEndpoint = sanitizeRelativeEndpoint(body.endpoint, '');
      if (!relEndpoint) {
        return NextResponse.json(
          { ok: false, error: 'Endpoint de Higgsfield AI inválido o faltante (ruta relativa del modelo).' },
          { status: 400 }
        );
      }

      const method = body.method === 'GET' ? 'GET' : 'POST';
      const url = `https://api.higgsfield.ai/${relEndpoint}`;
      const res = await fetch(url, {
        method,
        headers,
        body: method === 'POST' ? JSON.stringify(body.payload || {}) : undefined,
        cache: 'no-store',
      });
      const data = await res.json().catch(async () => ({ raw: await res.text().catch(() => '') }));
      return NextResponse.json({ ok: res.ok, status: res.status, provider, data }, { status: res.ok ? 200 : res.status });
    }

    // --- Magnific API ---
    const relEndpoint = sanitizeRelativeEndpoint(body.endpoint, 'v1/ai/mystic');
    if (!relEndpoint) {
      return NextResponse.json(
        { ok: false, error: 'Endpoint de Magnific inválido.' },
        { status: 400 }
      );
    }

    const method = body.method === 'GET' ? 'GET' : 'POST';
    const url = `https://api.magnific.com/${relEndpoint}`;
    const res = await fetch(url, {
      method,
      headers: {
        'x-magnific-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: method === 'POST' ? JSON.stringify(body.payload || {}) : undefined,
      cache: 'no-store',
    });
    const data = await res.json().catch(async () => ({ raw: await res.text().catch(() => '') }));
    return NextResponse.json({ ok: res.ok, status: res.status, provider, data }, { status: res.ok ? 200 : res.status });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error ejecutando /api/media' },
      { status: 500 }
    );
  }
}
