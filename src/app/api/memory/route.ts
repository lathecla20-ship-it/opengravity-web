import { NextResponse, type NextRequest } from 'next/server';
import {
  buildContextoUnificadoMarkdown,
  ensureEcosystemBootstrapped,
  getThreeLevelMemory,
  updateThreeLevelMemory,
} from '@/lib/ecosystem-os';

export async function GET(request: NextRequest) {
  const format = request.nextUrl.searchParams.get('format');
  const [memory, boot] = await Promise.all([
    getThreeLevelMemory(),
    ensureEcosystemBootstrapped(),
  ]);

  if (format === 'contexto-md') {
    const md = buildContextoUnificadoMarkdown(memory, boot.projects, boot.agents);
    return new NextResponse(md, {
      status: 200,
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': 'inline; filename="CONTEXTO_UNIFICADO_WEB.md"',
      },
    });
  }

  return NextResponse.json({ ok: true, memory });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as {
    level: 'global' | 'project' | 'agent';
    targetId?: string;
    content: string;
    actor?: string;
    decisionSummary?: string;
  };

  if (!body.level || typeof body.content !== 'string') {
    return NextResponse.json({ error: 'Faltan level y content' }, { status: 400 });
  }

  const res = await updateThreeLevelMemory({
    level: body.level,
    targetId: body.targetId,
    content: body.content,
    actor: body.actor || 'owner',
    decisionSummary: body.decisionSummary,
  });

  return NextResponse.json(res, { status: res.ok ? 200 : 403 });
}
