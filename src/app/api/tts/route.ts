import { NextResponse, type NextRequest } from 'next/server';
import { synthesizeVoiceNote } from '@/lib/voice-engine';

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { text?: string; apiKey?: string; voice?: string };
    const result = await synthesizeVoiceNote(body.text || '', {
      apiKey: body.apiKey,
      voice: body.voice,
    });
    if (!result.ok || !result.dataUrl) {
      return NextResponse.json({ error: result.error || 'Error TTS' }, { status: 400 });
    }
    return NextResponse.json({ audioDataUrl: result.dataUrl });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error generando audio TTS';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
