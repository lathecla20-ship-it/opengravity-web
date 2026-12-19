export type ProviderKind = 'openai' | 'anthropic' | 'gemini' | 'ollama';

export interface ProviderSpec {
  id: string;
  label: string;
  kind: ProviderKind;
  baseUrl: string;
  envKey: string | null;
  defaultModels: string[];
  note?: string;
  custom?: boolean;
  local?: boolean;
}

export interface CustomProviderConfig {
  id: string;
  label: string;
  kind: ProviderKind;
  baseUrl: string;
  apiKey: string;
  models: string[];
  extraHeaders?: Record<string, string>;
}

/**
 * Catálogo completo de proveedores portado de dario90vlc/opengravity
 * con modelos recomendados por defecto y 100% personalizable.
 */
export const PROVIDER_CATALOG: ProviderSpec[] = [
  {
    id: 'free-pool',
    label: 'Free Pool Auto-Fallback (Estilo FreeLLMAPI)',
    kind: 'openai',
    baseUrl: 'https://opengravity.local/free-pool',
    envKey: null,
    defaultModels: ['auto-free-best', 'auto-free-coding', 'auto-free-fast'],
    note: 'Combina automáticamente tus claves gratuitas (Gemini, NVIDIA NIM, Groq, OpenRouter, Cerebras, Z.ai, Cloudflare) y rota si alguna llega al límite 429.',
  },
  {
    id: 'qwen-cloud',
    label: 'Qwen Cloud Personal (Google Cloud)',
    kind: 'openai',
    baseUrl: '',
    envKey: 'QWEN_CLOUD_API_KEY',
    custom: true,
    defaultModels: ['Qwen4-35B-A3B-abliterated-UD-Q4_K_XL'],
    note: 'Modelo propio en Google Cloud vía llama-server (OpenAI-compatible). Requiere aprobar la VM GPU y configurar Base URL + API Key.',
  },
  {
    id: 'nvidia-nim',
    label: 'NVIDIA NIM (Gratis)',
    kind: 'openai',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    envKey: 'NVIDIA_API_KEY',
    defaultModels: [
      'z-ai/glm-5.3-flash',
      'nvidia/nemotron-3.5-super-vl-120b-a12b',
      'moonshotai/kimi-k3.1-pro',
      'nvidia/nemotron-3.5-lightning-30b-a3b',
      'minimaxai/minimax-m3.1-flash',
    ],
    note: 'Capa gratuita de build.nvidia.com sin tarjeta.',
  },
  {
    id: 'cloudflare-ai',
    label: 'Cloudflare Workers AI (Gratis)',
    kind: 'openai',
    baseUrl: 'https://api.cloudflare.com/client/v4/accounts/TU_ACCOUNT_ID/ai/v1',
    envKey: 'CLOUDFLARE_API_TOKEN',
    defaultModels: [
      '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      '@cf/qwen/qwen2.5-coder-32b-instruct',
      '@cf/deepseek-ai/deepseek-r1-distill-qwen-32b',
    ],
    note: 'Reemplazá TU_ACCOUNT_ID en Base URL y pegá tu API Token de Cloudflare.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    kind: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    envKey: 'GEMINI_API_KEY',
    defaultModels: [
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'gemini-2.0-flash-lite',
    ],
    note: 'Modelos Gemini de Google AI Studio.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    envKey: 'OPENAI_API_KEY',
    defaultModels: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'o3-mini'],
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    envKey: 'ANTHROPIC_API_KEY',
    defaultModels: [
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-latest',
      'claude-3-5-haiku-latest',
    ],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    kind: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    envKey: 'OPENROUTER_API_KEY',
    defaultModels: [
      'nvidia/nemotron-3.5-super-vl:free',
      'nvidia/nemotron-3-ultra-550b-a55b:free',
      'google/gemma-4-31b-it:free',
      'google/gemma-4-26b-a4b-it:free',
      'nvidia/nemotron-3.5-lightning:free',
    ],
    note: 'Cientos de modelos de varios vendors con una sola clave.',
  },
  {
    id: 'groq',
    label: 'Groq',
    kind: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    envKey: 'GROQ_API_KEY',
    defaultModels: [
      'openai/gpt-oss-120b',
      'qwen/qwen3.8-27b',
      'openai/gpt-oss-20b',
    ],
    note: 'Inferencia ultrarrápida.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    kind: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    envKey: 'DEEPSEEK_API_KEY',
    defaultModels: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    id: 'mistral',
    label: 'Mistral',
    kind: 'openai',
    baseUrl: 'https://api.mistral.ai/v1',
    envKey: 'MISTRAL_API_KEY',
    defaultModels: ['mistral-large-latest', 'codestral-latest', 'mistral-small-latest'],
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    kind: 'openai',
    baseUrl: 'https://api.x.ai/v1',
    envKey: 'XAI_API_KEY',
    defaultModels: ['grok-3', 'grok-3-mini', 'grok-2-latest'],
  },
  {
    id: 'together',
    label: 'Together AI',
    kind: 'openai',
    baseUrl: 'https://api.together.xyz/v1',
    envKey: 'TOGETHER_API_KEY',
    defaultModels: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'Qwen/Qwen2.5-Coder-32B-Instruct'],
  },
  {
    id: 'fireworks',
    label: 'Fireworks AI',
    kind: 'openai',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    envKey: 'FIREWORKS_API_KEY',
    defaultModels: ['accounts/fireworks/models/deepseek-v3', 'accounts/fireworks/models/llama-v3p3-70b-instruct'],
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    kind: 'openai',
    baseUrl: 'https://api.cerebras.ai/v1',
    envKey: 'CEREBRAS_API_KEY',
    defaultModels: ['llama-3.3-70b', 'llama3.1-8b'],
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    kind: 'openai',
    baseUrl: 'https://api.perplexity.ai',
    envKey: 'PERPLEXITY_API_KEY',
    defaultModels: ['sonar-pro', 'sonar', 'sonar-reasoning-pro'],
    note: 'Modelos con búsqueda web integrada.',
  },
  {
    id: 'moonshot',
    label: 'Moonshot (Kimi)',
    kind: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    envKey: 'MOONSHOT_API_KEY',
    defaultModels: ['kimi-k2-0711-preview', 'moonshot-v1-128k'],
  },
  {
    id: 'zai',
    label: 'Z.ai (GLM)',
    kind: 'openai',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    envKey: 'ZAI_API_KEY',
    defaultModels: ['glm-4.5', 'glm-4-plus'],
  },
  {
    id: 'minimax',
    label: 'MiniMax',
    kind: 'openai',
    baseUrl: 'https://api.minimax.chat/v1',
    envKey: 'MINIMAX_API_KEY',
    defaultModels: ['MiniMax-M1', 'MiniMax-Text-01'],
  },
  {
    id: 'xiaomi-mimo',
    label: 'Xiaomi MiMo (vía OpenRouter / Compatible)',
    kind: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    envKey: 'OPENROUTER_API_KEY',
    defaultModels: ['xiaomi/mimo-v2-flash:free'],
    note: 'Modelo ligero de razonamiento Xiaomi MiMo.',
  },
  {
    id: 'opencode-zen',
    label: 'OpenCode Zen',
    kind: 'openai',
    baseUrl: 'https://opencode.ai/zen/v1',
    envKey: 'OPENCODE_API_KEY',
    defaultModels: ['claude-sonnet-4', 'gpt-4.1'],
    note: 'Pasarela con pago por uso.',
  },
  {
    id: 'opencode-go',
    label: 'OpenCode Go',
    kind: 'openai',
    baseUrl: 'https://opencode.ai/zen/go/v1',
    envKey: 'OPENCODE_API_KEY',
    defaultModels: ['claude-sonnet-4', 'gpt-4.1'],
    note: 'Suscripción con modelos de código.',
  },
  {
    id: 'ollama',
    label: 'Ollama (Remoto/Túnel)',
    kind: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    envKey: null,
    local: true,
    defaultModels: ['qwen2.5-coder:14b', 'llama3.2', 'deepseek-r1:14b'],
    note: 'Ingresá la URL de tu servidor Ollama accesible.',
  },
  {
    id: 'openai-compatible',
    label: 'OpenAI Compatible (Personalizado)',
    kind: 'openai',
    baseUrl: '',
    envKey: null,
    custom: true,
    defaultModels: ['custom-model'],
    note: 'Cualquier endpoint que hable /chat/completions.',
  },
  {
    id: 'anthropic-compatible',
    label: 'Anthropic Compatible (Personalizado)',
    kind: 'anthropic',
    baseUrl: '',
    envKey: null,
    custom: true,
    defaultModels: ['claude-sonnet-4-20250514'],
    note: 'Cualquier endpoint que hable /v1/messages.',
  },
];

export function findCatalogProvider(id: string): ProviderSpec | undefined {
  return PROVIDER_CATALOG.find((p) => p.id === id);
}
