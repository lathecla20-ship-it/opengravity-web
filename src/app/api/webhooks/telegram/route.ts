import { NextResponse, type NextRequest } from 'next/server';
import { handleOwnerMessage } from '@/lib/messaging-core';
import { synthesizeVoiceNote, transcribeVoiceAudio } from '@/lib/voice-engine';
import { appendLog } from '@/lib/cloud-store';

async function telegramApi(token: string, method: string, body: unknown) {
  return fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function sendTelegramVoice(token: string, chatId: number | string, audioBuf: Buffer) {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('voice', new Blob([new Uint8Array(audioBuf)], { type: 'audio/wav' }), 'opengravity.wav');
  return fetch(`https://api.telegram.org/bot${token}/sendVoice`, {
    method: 'POST',
    body: form,
  });
}

export async function POST(request: NextRequest) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const ownerId = process.env.TELEGRAM_OWNER_ID?.trim();
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();

  if (!botToken || !ownerId || !webhookSecret) {
    return NextResponse.json({ error: 'Telegram no configurado en servidor.' }, { status: 503 });
  }

  const incomingSecret = request.headers.get('x-telegram-bot-api-secret-token');
  if (incomingSecret !== webhookSecret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const update = (await request.json()) as {
    message?: {
      chat?: { id: number };
      from?: { id: number };
      text?: string;
      voice?: { file_id: string; mime_type?: string };
    };
  };

  const msg = update.message;
  if (!msg?.chat?.id || !msg?.from?.id) {
    return NextResponse.json({ ok: true });
  }

  // Strict owner whitelist
  if (String(msg.from.id) !== ownerId) {
    await appendLog('telegram', 'warn', `Acceso rechazado de Telegram user ${msg.from.id}`);
    return NextResponse.json({ ok: true });
  }

  let inputText = msg.text || '';

  // Incoming voice note -> download & transcribe (Spanish AR)
  if (!inputText && msg.voice?.file_id) {
    try {
      const fileRes = await fetch(
        `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(msg.voice.file_id)}`
      );
      const fileData = (await fileRes.json()) as { result?: { file_path?: string } };
      const filePath = fileData.result?.file_path;
      if (filePath) {
        const dl = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`);
        const buf = Buffer.from(await dl.arrayBuffer());
        const stt = await transcribeVoiceAudio(buf, msg.voice.mime_type || 'audio/ogg');
        if (stt.ok) {
          inputText = stt.text;
        } else {
          await telegramApi(botToken, 'sendMessage', {
            chat_id: msg.chat.id,
            text: `No pude transcribir tu audio: ${stt.error}`,
          });
          return NextResponse.json({ ok: true });
        }
      }
    } catch (err) {
      await appendLog('telegram', 'error', `Error descargando audio: ${String(err)}`);
      return NextResponse.json({ ok: true });
    }
  }

  if (!inputText) return NextResponse.json({ ok: true });

  const replyText = await handleOwnerMessage('telegram', inputText);

  // 1. Always send text reply
  await telegramApi(botToken, 'sendMessage', {
    chat_id: msg.chat.id,
    text: replyText.slice(0, 4000),
  });

  // 2. Also send masculine broadcaster voice note (fallback safely if TTS fails)
  const tts = await synthesizeVoiceNote(replyText);
  if (tts.ok && tts.buffer) {
    await sendTelegramVoice(botToken, msg.chat.id, tts.buffer).catch(() => {});
  }

  return NextResponse.json({ ok: true });
}
