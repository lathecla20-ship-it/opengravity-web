import { NextResponse, type NextRequest } from 'next/server';
import { appendLog, getVaultSecrets, isCloudStoreConfigured, setVaultSecret } from '@/lib/cloud-store';

export async function GET() {
  const vault = await getVaultSecrets();
  const masked: Record<string, { configured: boolean; last4: string }> = {};
  for (const [k, v] of Object.entries(vault)) {
    masked[k] = { configured: true, last4: v.slice(-4) };
  }
  return NextResponse.json({
    cloudVaultActive: isCloudStoreConfigured(),
    providers: masked,
  });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as { providerId?: string; apiKey?: string };
  const providerId = body.providerId?.trim();
  if (!providerId) {
    return NextResponse.json({ error: 'Falta providerId' }, { status: 400 });
  }
  const saved = await setVaultSecret(providerId, body.apiKey || '');
  await appendLog('web', 'info', `Clave API actualizada en bóveda cifrada para ${providerId}`);
  return NextResponse.json({ ok: true, persistedToCloud: saved });
}
