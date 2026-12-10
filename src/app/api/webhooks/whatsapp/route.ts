import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { handleOwnerMessage } from '@/lib/messaging-core';
import { synthesizeVoiceNote, transcribeVoiceAudio } from '@/lib/voice-engine';
import { appendLog } from '@/lib/cloud-store';

function verifyMetaSignature(rawBody: string, signatureHeader: string | null, appSecret: string): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const expected =
    'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function sendWhatsAppText(phoneNumberId: string, token: string, to: string, body: string) {
  return fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: body.slice(0, 4000) },
    }),
  });
}

async function sendWhatsAppAudio(
  phoneNumberId: string,
  token: string,
  to: string,
  audioBuf: Buffer
) {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('file', new Blob([new Uint8Array(audioBuf)], { type: 'audio/wav' }), 'opengravity.wav');
  const up = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/media`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const upData = (await up.json()) as { id?: string };
  if (!up.ok || !upData.id) return;

  await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'audio',
      audio: { id: upData.id },
    }),
  });
}

// Meta webhook verification handshake
export async function GET(request: NextRequest) {
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN?.trim();
  const mode = request.nextUrl.searchParams.get('hub.mode');
  const token = request.nextUrl.searchParams.get('hub.verify_token');
  const challenge = request.nextUrl.searchParams.get('hub.challenge');

  if (!verifyToken || mode !== 'subscribe' || token !== verifyToken || !challenge) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  return new NextResponse(challenge, { status: 200 });
}

export async function POST(request: NextRequest) {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
  const ownerPhone = (process.env.WHATSAPP_OWNER_PHONE || '').replace(/\D/g, '');

  if (!accessToken || !phoneNumberId || !appSecret || !ownerPhone) {
    return NextResponse.json({ error: 'WhatsApp Cloud API no configurada.' }, { status: 503 });
  }

  const rawBody = await request.text();
  const sig = request.headers.get('x-hub-signature-256');
  if (!verifyMetaSignature(rawBody, sig, appSecret)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  const payload = JSON.parse(rawBody) as {
    entry?: Array<{
      changes?: Array<{
        value?: {
          messages?: Array<{
            from?: string;
            type?: string;
            text?: { body?: string };
            audio?: { id?: string; mime_type?: string };
          }>;
        };
      }>;
    }>;
  };

  const messages = payload.entry?.[0]?.changes?.[0]?.value?.messages || [];
  for (const msg of messages) {
    const sender = (msg.from || '').replace(/\D/g, '');
    if (sender !== ownerPhone) {
      await appendLog('whatsapp', 'warn', `Acceso rechazado de WhatsApp ${sender}`);
      continue;
    }

    let inputText = msg.type === 'text' ? msg.text?.body || '' : '';

    // Incoming WhatsApp voice note -> download via Graph API & transcribe
    if (msg.type === 'audio' && msg.audio?.id) {
      try {
        const metaRes = await fetch(`https://graph.facebook.com/v21.0/${msg.audio.id}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const metaData = (await metaRes.json()) as { url?: string };
        if (metaData.url) {
          const mediaRes = await fetch(metaData.url, {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          const buf = Buffer.from(await mediaRes.arrayBuffer());
          const stt = await transcribeVoiceAudio(buf, msg.audio.mime_type || 'audio/ogg');
          if (stt.ok) inputText = stt.text;
          else {
            await sendWhatsAppText(phoneNumberId, accessToken, sender, `No pude transcribir el audio: ${stt.error}`);
            continue;
          }
        }
      } catch (err) {
        await appendLog('whatsapp', 'error', `Error descargando audio WA: ${String(err)}`);
        continue;
      }
    }

    if (!inputText) continue;

    const replyText = await handleOwnerMessage('whatsapp', inputText);
    await sendWhatsAppText(phoneNumberId, accessToken, sender, replyText);

    const tts = await synthesizeVoiceNote(replyText);
    if (tts.ok && tts.buffer) {
      await sendWhatsAppAudio(phoneNumberId, accessToken, sender, tts.buffer).catch(() => {});
    }
  }

  return NextResponse.json({ ok: true });
}
