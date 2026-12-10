import { NextResponse, type NextRequest } from 'next/server';
import {
  evaluatePriorityRule,
  getProjects,
  saveProjects,
  type EcosystemProject,
} from '@/lib/ecosystem-os';

export async function GET(request: NextRequest) {
  const projects = await getProjects();
  const handoffId = request.nextUrl.searchParams.get('handoff');

  if (handoffId) {
    const p = projects.find((x) => x.id === handoffId);
    if (!p) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });
    const md = [
      `# HANDOFF — ${p.name}`,
      '',
      `- **Estado:** ${p.status} (${p.progressPct}%)`,
      `- **Prioridad:** #${p.priorityRank}`,
      `- **Director:** \`${p.directorAgentId}\``,
      `- **Agentes asignados:** ${p.assignedAgentIds.join(', ')}`,
      '',
      `## Estado actual\n${p.handoff.currentState}`,
      `## Últimos cambios\n${p.handoff.lastChanges}`,
      `## Trabajo pendiente\n${p.handoff.pendingWork}`,
      `## Problemas\n${p.handoff.issues}`,
      `## Decisiones\n${p.handoff.decisions}`,
      `## Próxima acción\n${p.handoff.nextAction}`,
    ].join('\n\n');
    return new NextResponse(md, {
      status: 200,
      headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
    });
  }

  return NextResponse.json({
    ok: true,
    priorityRule: evaluatePriorityRule(projects),
    projects,
  });
}

export async function PATCH(request: NextRequest) {
  const body = (await request.json()) as Partial<EcosystemProject> & { id?: string };
  if (!body.id) return NextResponse.json({ error: 'Falta id de proyecto' }, { status: 400 });

  const projects = await getProjects();
  const idx = projects.findIndex((p) => p.id === body.id);
  if (idx < 0) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });

  // Regla del 80%: bloquear promoción a 'active' si el proyecto líder no alcanzó 80%
  if (body.status === 'active' && projects[idx].status !== 'active') {
    const rule = evaluatePriorityRule(projects);
    if (!rule.canPromoteNext && rule.leadProject && rule.leadProject.id !== body.id) {
      return NextResponse.json(
        {
          ok: false,
          error: `Regla del 80% activa: "${rule.leadProject.name}" está en ${rule.leadProject.progressPct}%. Debe alcanzar >= 80% antes de promover otro proyecto a ejecución prioritaria.`,
        },
        { status: 409 }
      );
    }
  }

  projects[idx] = {
    ...projects[idx],
    ...body,
    id: projects[idx].id,
    handoff: body.handoff
      ? { ...projects[idx].handoff, ...body.handoff, updatedAt: Date.now() }
      : projects[idx].handoff,
  };
  await saveProjects(projects);
  return NextResponse.json({ ok: true, project: projects[idx], priorityRule: evaluatePriorityRule(projects) });
}
