import { NextResponse, type NextRequest } from 'next/server';
import { getVaultSecrets } from '@/lib/cloud-store';

export const QWEN_CLOUD_MODEL_INFO = {
  id: 'Qwen4-35B-A3B-abliterated-UD-Q4_K_XL',
  huggingFaceRepo: 'lavendercomputing/Qwen4-35B-A3B-abliterated-GGUF',
  baseModel: 'Qwen/Qwen4-35B-A3B',
  architecture: '35B MoE (3B active, 256 routed + 1 shared expert, 1 MTP layer)',
  license: 'apache-2.0',
  quantization: 'UD-Q4_K_XL',
  shards: [
    { name: 'Qwen4-35B-A3B-abliterated-UD-Q4_K_XL-00001-of-00002.gguf', sizeGb: 24.72 },
    { name: 'Qwen4-35B-A3B-abliterated-UD-Q4_K_XL-00002-of-00002.gguf', sizeGb: 11.52, note: 'engram table IQ4_NL (SSD offloadable)' },
  ],
  visionProjector: 'mmproj-BF16.gguf',
  recommendedEngine: 'llama.cpp (llama-server)',
};

export async function GET() {
  const vault = await getVaultSecrets();
  const baseUrl = (vault?.['qwen-cloud_url'] || process.env.QWEN_CLOUD_BASE_URL || '').replace(/\/+$/, '');
  const apiKey = (vault?.['qwen-cloud'] || process.env.QWEN_CLOUD_API_KEY || '').trim();

  if (!baseUrl) {
    return NextResponse.json({
      ok: false,
      configured: false,
      status: 'unconfigured',
      message: 'Servidor GPU de Qwen Cloud no aprovisionado ni configurado todavía.',
      model: QWEN_CLOUD_MODEL_INFO,
    });
  }

  try {
    const t0 = Date.now();
    const res = await fetch(`${baseUrl}/models`, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    });
    const latencyMs = Date.now() - t0;
    if (!res.ok) {
      return NextResponse.json({
        ok: false,
        configured: true,
        status: 'offline',
        httpStatus: res.status,
        latencyMs,
        model: QWEN_CLOUD_MODEL_INFO,
      });
    }
    const data = (await res.json().catch(() => ({}))) as { data?: Array<{ id?: string }> };
    return NextResponse.json({
      ok: true,
      configured: true,
      status: 'online',
      latencyMs,
      baseUrl,
      models: (data.data || []).map((m) => m.id).filter(Boolean),
      model: QWEN_CLOUD_MODEL_INFO,
    });
  } catch (err) {
    return NextResponse.json({
      ok: false,
      configured: true,
      status: 'offline',
      error: err instanceof Error ? err.message : 'No se pudo conectar al servidor Qwen Cloud',
      model: QWEN_CLOUD_MODEL_INFO,
    });
  }
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    action?: 'status' | 'start' | 'stop' | 'restart';
  };
  const action = body.action || 'status';
  if (action === 'status') {
    return GET();
  }
  return NextResponse.json(
    {
      ok: false,
      action,
      status: 'requires_gcp_approval',
      message:
        'Para encender, apagar o reiniciar una VM con GPU en Google Cloud hace falta aprobar el proyecto GCP, presupuesto y credenciales de servicio. No se generaron gastos.',
      model: QWEN_CLOUD_MODEL_INFO,
    },
    { status: 501 }
  );
}
