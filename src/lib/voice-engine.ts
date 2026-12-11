/**
 * Motor de Voz Bidireccional OpenGravity (Google AI Studio Gemini STT + TTS)
 * - Entrante: transcribe notas de voz (Telegram / WhatsApp) respetando español argentino.
 * - Saliente: genera voz masculina de locutor profesional estilo podcast (Charon)
 *   dirigiéndose al propietario como "jefe" de forma natural.
 */

export function pcm16ToWavBuffer(pcmBytes: Uint8Array, sampleRate = 24000, channels = 1): Buffer {
  const byteRate = sampleRate * channels * 2;
  const blockAlign = channels * 2;
  const wavBuffer = Buffer.alloc(44 + pcmBytes.length);

  wavBuffer.write('RIFF', 0);
  wavBuffer.writeUInt32LE(36 + pcmBytes.length, 4);
  wavBuffer.write('WAVE', 8);
  wavBuffer.write('fmt ', 12);
  wavBuffer.writeUInt32LE(16, 16);
  wavBuffer.writeUInt16LE(1, 20);
  wavBuffer.writeUInt16LE(channels, 22);
  wavBuffer.writeUInt32LE(sampleRate, 24);
  wavBuffer.writeUInt32LE(byteRate, 28);
  wavBuffer.writeUInt16LE(blockAlign, 32);
  wavBuffer.writeUInt16LE(16, 34);
  wavBuffer.write('data', 36);
  wavBuffer.writeUInt32LE(pcmBytes.length, 40);
  Buffer.from(pcmBytes).copy(wavBuffer, 44);
  return wavBuffer;
}

export async function transcribeVoiceAudio(
  audioBuffer: Buffer,
  mimeType: string,
  apiKeyOverride?: string
): Promise<{ ok: boolean; text: string; error?: string }> {
  const apiKey = apiKeyOverride?.trim() || process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey) {
    return { ok: false, text: '', error: 'Falta GEMINI_API_KEY para transcribir audio.' };
  }

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: 'Transcribí fielmente esta nota de voz en español argentino. Devolvé únicamente la transcripción exacta, sin comentarios extra.',
              },
              {
                inlineData: {
                  mimeType: mimeType || 'audio/ogg',
                  data: audioBuffer.toString('base64'),
                },
              },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(25000),
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, text: '', error: data?.error?.message || `STT HTTP ${res.status}` };
    }
    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text || '')
        .join('')
        .trim() || '';
    return { ok: Boolean(text), text };
  } catch (err) {
    return {
      ok: false,
      text: '',
      error: err instanceof Error ? err.message : 'Error transcribiendo audio',
    };
  }
}

export async function synthesizeVoiceNote(
  rawText: string,
  options?: { apiKey?: string; voice?: string }
): Promise<{ ok: boolean; buffer?: Buffer; mimeType?: string; dataUrl?: string; error?: string }> {
  const apiKey = options?.apiKey?.trim() || process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey) {
    return { ok: false, error: 'Falta GEMINI_API_KEY (Google AI Studio) para generar la nota de voz.' };
  }

  const vozMatch = rawText.match(/RESUMEN_VOZ:\s*([^\n]+(?:\n[^\n]+)?)/i);
  const baseForSpeech = vozMatch ? vozMatch[1] : rawText;

  const rawClean = baseForSpeech
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/RESUMEN_VOZ:\s*/gi, '')
    .replace(/[#*_`>\[\]()]/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  let cleanSummary = rawClean;
  if (cleanSummary.length > 650) {
    const cut = cleanSummary.slice(0, 650);
    const lastStop = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('!'), cut.lastIndexOf('?'));
    cleanSummary = lastStop > 180 ? cut.slice(0, lastStop + 1) : cut.trim() + '.';
  }

  if (!cleanSummary) {
    return { ok: false, error: 'Texto vacío para sintetizar.' };
  }

  const spokenText = /^jefe\b/i.test(cleanSummary)
    ? cleanSummary
    : `Jefe, ${cleanSummary.charAt(0).toLowerCase()}${cleanSummary.slice(1)}`;

  const speechPrompt = spokenText;

  const voiceName = options?.voice || 'Charon';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(apiKey)}`;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: speechPrompt }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName } },
          },
        },
      }),
      signal: AbortSignal.timeout(25000),
    });

    const data = await res.json();
    if (!res.ok) {
      return { ok: false, error: data?.error?.message || `Gemini TTS HTTP ${res.status}` };
    }

    const part = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (!part?.data) {
      return { ok: false, error: 'Gemini TTS no devolvió audio.' };
    }

    const mime: string = part.mimeType || 'audio/L16;rate=24000';
    if (mime.includes('L16') || mime.includes('pcm')) {
      const rateMatch = mime.match(/rate=(\d+)/);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
      const pcmBytes = Buffer.from(part.data, 'base64');
      const wavBuf = pcm16ToWavBuffer(pcmBytes, sampleRate, 1);
      return {
        ok: true,
        buffer: wavBuf,
        mimeType: 'audio/wav',
        dataUrl: `data:audio/wav;base64,${wavBuf.toString('base64')}`,
      };
    }

    const rawBuf = Buffer.from(part.data, 'base64');
    return {
      ok: true,
      buffer: rawBuf,
      mimeType: mime,
      dataUrl: `data:${mime};base64,${part.data}`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Error generando nota de voz',
    };
  }
}
