import { NextResponse, type NextRequest } from 'next/server';
import { getVaultSecrets } from '@/lib/cloud-store';

function cleanKey(raw?: string): string {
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

export async function POST(request: NextRequest) {
  try {
    const contentType = request.headers.get('content-type') || '';
    let audioBuffer: Buffer | null = null;
    let mimeType = 'audio/webm';
    let fileName = 'dictation.webm';
    let groqKeyOverride = '';
    let geminiKeyOverride = '';

    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('audio');
      if (file && file instanceof Blob) {
        const arr = await file.arrayBuffer();
        audioBuffer = Buffer.from(arr);
        mimeType = file.type || mimeType;
        if ('name' in file && typeof (file as File).name === 'string') {
          fileName = (file as File).name || fileName;
        }
      }
      groqKeyOverride = String(form.get('groqKey') || '');
      geminiKeyOverride = String(form.get('geminiKey') || '');
    } else {
      const body = (await request.json().catch(() => ({}))) as {
        audioBase64?: string;
        mimeType?: string;
        fileName?: string;
        groqKey?: string;
        geminiKey?: string;
      };
      if (body.audioBase64) {
        const raw = body.audioBase64.includes(',')
          ? body.audioBase64.split(',')[1]
          : body.audioBase64;
        audioBuffer = Buffer.from(raw, 'base64');
      }
      if (body.mimeType) mimeType = body.mimeType;
      if (body.fileName) fileName = body.fileName;
      groqKeyOverride = body.groqKey || '';
      geminiKeyOverride = body.geminiKey || '';
    }

    if (!audioBuffer || audioBuffer.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'No se recibió audio para transcribir.' },
        { status: 400 }
      );
    }

    const vault = await getVaultSecrets();
    const groqKey = cleanKey(groqKeyOverride || vault?.groq || process.env.GROQ_API_KEY);
    const geminiKey = cleanKey(geminiKeyOverride || vault?.gemini || process.env.GEMINI_API_KEY);
    const errors: string[] = [];

    // 1. Primario: Groq Whisper (rápido, alta precisión en español)
    if (groqKey) {
      try {
        const fd = new FormData();
        const blob = new Blob([new Uint8Array(audioBuffer)], { type: mimeType });
        fd.append('file', blob, fileName);
        fd.append('model', 'whisper-large-v3-turbo');
        fd.append('language', 'es');
        fd.append('response_format', 'json');
        fd.append('prompt', 'Transcripción en español rioplatense (Argentina).');

        const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${groqKey}` },
          body: fd,
          signal: AbortSignal.timeout(25000),
        });
        const data = (await res.json().catch(() => ({}))) as { text?: string; error?: { message?: string } };
        if (res.ok && typeof data.text === 'string') {
          return NextResponse.json({
            ok: true,
            provider: 'groq-whisper',
            text: data.text.trim(),
          });
        }
        errors.push(`Groq: ${data?.error?.message || `HTTP ${res.status}`}`);
      } catch (err) {
        errors.push(`Groq: ${err instanceof Error ? err.message : 'Error de red'}`);
      }
    }

    // 2. Fallback: Google Gemini audio transcription
    if (geminiKey) {
      try {
        const base64Audio = audioBuffer.toString('base64');
        const cleanMime = mimeType.split(';')[0] || 'audio/webm';
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: 'Transcribí literalmente este audio en español argentino. Devolvé únicamente el texto transcrito, sin comillas ni explicaciones.',
                    },
                    {
                      inlineData: {
                        mimeType: cleanMime,
                        data: base64Audio,
                      },
                    },
                  ],
                },
              ],
              generationConfig: { temperature: 0 },
            }),
            signal: AbortSignal.timeout(25000),
          }
        );
        const data = (await res.json().catch(() => ({}))) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          error?: { message?: string };
        };
        if (res.ok) {
          const text =
            data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || '';
          return NextResponse.json({
            ok: true,
            provider: 'gemini-audio',
            text,
          });
        }
        errors.push(`Gemini: ${data?.error?.message || `HTTP ${res.status}`}`);
      } catch (err) {
        errors.push(`Gemini: ${err instanceof Error ? err.message : 'Error de red'}`);
      }
    }

    return NextResponse.json(
      {
        ok: false,
        error:
          errors.length > 0
            ? `No se pudo transcribir el audio (${errors.join(' | ')}).`
            : 'Cargá tu API Key de Groq (Whisper gratis) o Google Gemini en Ajustes → Modelos para activar el dictado en la nube.',
      },
      { status: groqKey || geminiKey ? 502 : 400 }
    );
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error procesando audio' },
      { status: 500 }
    );
  }
}
