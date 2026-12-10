import { NextResponse, type NextRequest } from 'next/server';

function pcm16ToWavBase64(pcmBytes: Uint8Array, sampleRate = 24000, channels = 1): string {
  const byteRate = sampleRate * channels * 2;
  const blockAlign = channels * 2;
  const wavBuffer = new ArrayBuffer(44 + pcmBytes.length);
  const view = new DataView(wavBuffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmBytes.length, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmBytes.length, true);

  new Uint8Array(wavBuffer, 44).set(pcmBytes);
  return Buffer.from(wavBuffer).toString('base64');
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { text?: string; apiKey?: string; voice?: string };
    const rawText = (body.text || '').trim();
    if (!rawText) {
      return NextResponse.json({ error: 'Falta texto para generar audio.' }, { status: 400 });
    }

    const apiKey = body.apiKey?.trim() || process.env.GEMINI_API_KEY?.trim() || '';
    if (!apiKey) {
      return NextResponse.json(
        { error: 'Falta GEMINI_API_KEY (Google AI Studio) para generar la nota de voz.' },
        { status: 400 }
      );
    }

    // Limpiar markdown y acortar para una nota de voz ágil estilo WhatsApp
    const cleanSummary = rawText
      .replace(/```[\s\S]*?```/g, ' código actualizado. ')
      .replace(/[#*_`>\[\]]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 420);

    const speechPrompt =
      `Lee en voz masculina de locutor estilo podcast, tono cercano y profesional, en español rioplatense, empezando con "Jefe," y resumiendo brevemente este avance como una nota de voz de WhatsApp:\n\n${cleanSummary}`;

    const voiceName = body.voice || 'Charon';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: speechPrompt }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      }),
      signal: AbortSignal.timeout(25000),
    });

    const data = await res.json();
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error?.message || `Gemini TTS HTTP ${res.status}` },
        { status: res.status }
      );
    }

    const part = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (!part?.data) {
      return NextResponse.json({ error: 'Gemini TTS no devolvió audio.' }, { status: 502 });
    }

    const mime: string = part.mimeType || 'audio/L16;rate=24000';
    if (mime.includes('L16') || mime.includes('pcm')) {
      const rateMatch = mime.match(/rate=(\d+)/);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
      const pcmBytes = Buffer.from(part.data, 'base64');
      const wavB64 = pcm16ToWavBase64(pcmBytes, sampleRate, 1);
      return NextResponse.json({ audioDataUrl: `data:audio/wav;base64,${wavB64}` });
    }

    return NextResponse.json({ audioDataUrl: `data:${mime};base64,${part.data}` });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error generando audio TTS';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
