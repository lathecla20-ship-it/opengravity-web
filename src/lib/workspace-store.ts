import type { ProviderKind } from './providers';

export interface WorkspaceFile {
  path: string;
  content: string;
  updatedAt: number;
}

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  providerId?: string;
  model?: string;
  fileOps?: FileOperation[];
  appliedOps?: boolean;
}

export interface FileOperation {
  type: 'write' | 'delete';
  path: string;
  content?: string;
}

export interface ProviderUserConfig {
  apiKey: string;
  baseUrl?: string;
  customModels: string[];
  fetchedModels?: string[];
  extraHeadersJson?: string;
}

export interface CustomProviderEntry {
  id: string;
  label: string;
  kind: ProviderKind;
  baseUrl: string;
  apiKey: string;
  models: string[];
}

export interface ProjectWorkspace {
  id: string;
  name: string;
  files: WorkspaceFile[];
  rules: string;
  skills: string;
  memory: string;
  messages: ChatTurn[];
}

export interface PersonaSpec {
  id: string;
  name: string;
  prompt: string;
}

export const DEFAULT_PERSONAS: PersonaSpec[] = [
  {
    id: 'architect',
    name: 'Arquitecto Fullstack',
    prompt:
      'Sos OpenGravity, un ingeniero senior fullstack y arquitecto de software. Respondés en español claro y directo, escribís código limpio, moderno y listo para producción.',
  },
  {
    id: 'debugger',
    name: 'Debugger Quirúrgico',
    prompt:
      'Sos OpenGravity en modo Debugger. Encontrá la causa raíz exacta de cada bug, explicá brevemente por qué ocurre y aplicá el fix mínimo y seguro.',
  },
  {
    id: 'ui-designer',
    name: 'Diseñador UI / Frontend',
    prompt:
      'Sos OpenGravity en modo UI Designer. Creás interfaces modernas, responsivas y visualmente impactantes con excelente tipografía, contraste y micro-interacciones.',
  },
  {
    id: 'custom',
    name: 'Personalizado',
    prompt: 'Sos un asistente de programación experto y adaptable.',
  },
];

export const DEFAULT_STARTER_FILES: WorkspaceFile[] = [
  {
    path: 'index.html',
    updatedAt: 0,
    content: `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Proyecto OpenGravity</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="card">
    <span class="badge">OpenGravity Web</span>
    <h1>Tu espacio de trabajo está listo</h1>
    <p>Pedile al agente de IA en el panel derecho que modifique este proyecto, cree nuevos archivos o arme una app completa.</p>
    <button id="btn">Probar interacción</button>
    <p id="status" class="status"></p>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
  },
  {
    path: 'styles.css',
    updatedAt: 0,
    content: `* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: radial-gradient(circle at top, #1e1b4b, #09090f 70%);
  color: #f8fafc;
  font-family: system-ui, -apple-system, sans-serif;
  padding: 24px;
}
.card {
  max-width: 520px;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(139, 92, 246, 0.35);
  border-radius: 20px;
  padding: 32px;
  backdrop-filter: blur(12px);
  box-shadow: 0 24px 60px rgba(0,0,0,0.45);
}
.badge {
  display: inline-block;
  font-size: 12px;
  font-weight: 600;
  color: #c4b5fd;
  background: rgba(139, 92, 246, 0.2);
  border: 1px solid rgba(139, 92, 246, 0.4);
  padding: 4px 10px;
  border-radius: 999px;
  margin-bottom: 14px;
}
h1 { font-size: 26px; margin-bottom: 10px; }
p { color: #cbd5e1; line-height: 1.6; margin-bottom: 20px; }
button {
  background: linear-gradient(135deg, #7c3aed, #4f46e5);
  color: white;
  border: none;
  padding: 10px 18px;
  border-radius: 10px;
  font-weight: 600;
  cursor: pointer;
}
button:hover { filter: brightness(1.1); }
.status { margin-top: 14px; margin-bottom: 0; color: #a7f3d0; font-size: 14px; }`,
  },
  {
    path: 'app.js',
    updatedAt: 0,
    content: `const btn = document.getElementById('btn');
const statusEl = document.getElementById('status');
let clicks = 0;

btn?.addEventListener('click', () => {
  clicks += 1;
  statusEl.textContent = \`¡Interacción #\${clicks} funcionando en vivo!\`;
});`,
  },
];

export function createDefaultProject(
  name = 'Mi Proyecto',
  explicitId?: string
): ProjectWorkspace {
  return {
    id: explicitId ?? `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    files: DEFAULT_STARTER_FILES.map((f) => ({ ...f })),
    rules: '- Respondé siempre en español.\n- Escribí código limpio, modular y listo para usar.',
    skills: '- Diseño UI moderno Dark Glassmorphism.\n- Desarrollo Fullstack TypeScript / HTML / CSS / JS.',
    memory: 'Proyecto inicial creado en OpenGravity Web.',
    messages: [],
  };
}

/**
 * Extrae operaciones de archivos emitidas por el agente:
 * <<<FILE:ruta/archivo.ext>>>
 * contenido
 * <<<END_FILE>>>
 * o <<<DELETE:ruta/archivo.ext>>>
 */
export function parseFileOperations(text: string): FileOperation[] {
  const ops: FileOperation[] = [];
  const writeRegex = /<<<FILE:([^\n>]+)>>>\r?\n([\s\S]*?)<<<END_FILE>>>/g;
  let match: RegExpExecArray | null;
  while ((match = writeRegex.exec(text)) !== null) {
    const filePath = match[1].trim();
    const content = match[2].replace(/\r?\n$/, '');
    if (filePath) {
      ops.push({ type: 'write', path: filePath, content });
    }
  }
  const deleteRegex = /<<<DELETE:([^\n>]+)>>>/g;
  while ((match = deleteRegex.exec(text)) !== null) {
    const filePath = match[1].trim();
    if (filePath) {
      ops.push({ type: 'delete', path: filePath });
    }
  }
  return ops;
}

export function buildLivePreviewHtml(files: WorkspaceFile[]): string {
  const htmlFile =
    files.find((f) => f.path === 'index.html') || files.find((f) => f.path.endsWith('.html'));
  if (!htmlFile) {
    return `<!DOCTYPE html><html><body style="background:#0b0c18;color:#94a3b8;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0"><p>Creá un archivo <code>index.html</code> para ver la vista previa en vivo.</p></body></html>`;
  }
  let html = htmlFile.content;
  const cssFiles = files.filter((f) => f.path.endsWith('.css'));
  const jsFiles = files.filter((f) => f.path.endsWith('.js'));

  for (const css of cssFiles) {
    const escaped = css.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const linkRe = new RegExp(`<link[^>]*href=["']\\.?/?${escaped}["'][^>]*>`, 'gi');
    if (linkRe.test(html)) {
      html = html.replace(linkRe, `<style>\n${css.content}\n</style>`);
    }
  }
  for (const js of jsFiles) {
    const escaped = js.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const scriptRe = new RegExp(`<script[^>]*src=["']\\.?/?${escaped}["'][^>]*>\\s*</script>`, 'gi');
    if (scriptRe.test(html)) {
      html = html.replace(scriptRe, `<script>\n${js.content}\n</script>`);
    }
  }
  return html;
}
