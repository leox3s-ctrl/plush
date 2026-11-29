/**
 * Vorlagen für weitere Anbieter. Alle sprechen die Claude-Schnittstelle (/v1/messages), deshalb laufen sie
 * ohne Umbau durch Claude Code. Adresse und Modelle sind nur Vorschläge, beides lässt sich beim Hinzufügen ändern.
 * Der Server kennt die Vorlagen nicht, er speichert nur preset als Kennung für die Anzeige.
 */
export type Preset = {
  id: string; name: string; tag: string; baseUrl: string; auth: 'x-api-key' | 'bearer';
  /** Schnittstelle: Claude-kompatibel (Standard) oder OpenAI, dann übersetzt Plush (server/llmproxy.ts). */
  api?: 'anthropic' | 'openai' | 'opencode';
  models: string[]; keyUrl?: string; note?: string;
  /** Kein Schlüssel nötig (lokaler Dienst). */
  noKey?: boolean;
  /** Läuft im Netz des Servers: auf Servern mit fremden Teams gesperrt. */
  local?: boolean;
};

export const PRESETS: Preset[] = [
  { id: 'openrouter', name: 'OpenRouter', tag: 'GPT, Gemini, Llama …', baseUrl: 'https://openrouter.ai/api', auth: 'bearer',
    models: ['openai/gpt-5', 'google/gemini-2.5-pro', 'anthropic/claude-sonnet-4.5'], keyUrl: 'https://openrouter.ai/keys',
    note: 'Ein Schlüssel für Hunderte Modelle, auch die GPT-Modelle hinter Codex. Modell-IDs findest du auf openrouter.ai/models.' },
  { id: 'vercel', name: 'Vercel AI Gateway', tag: 'GPT, Gemini, Grok …', baseUrl: 'https://ai-gateway.vercel.sh', auth: 'bearer',
    models: ['openai/gpt-5', 'google/gemini-2.5-pro'], keyUrl: 'https://vercel.com/dashboard/ai-gateway',
    note: 'Viele Anbieter über deinen Vercel-Account, abgerechnet bei Vercel.' },
  { id: 'opencode', name: 'OpenCode Zen', tag: 'kostenlose Modelle, GPT, Codex …', baseUrl: 'https://opencode.ai/zen/v1', auth: 'bearer', api: 'opencode',
    models: ['big-pickle', 'deepseek-v4.1-flash-free'], keyUrl: 'https://opencode.ai/auth',
    note: 'Ein Schlüssel aus deinem OpenCode-Konto für alle Modelle dort, auch die kostenlosen und die Codex-Modelle. Ohne Schlüssel sperrt OpenCode die kostenlosen Modelle für andere Programme.' },
  { id: 'openai', name: 'OpenAI', tag: 'GPT, Codex', baseUrl: 'https://api.openai.com/v1', auth: 'bearer', api: 'openai',
    models: [], keyUrl: 'https://platform.openai.com/api-keys', note: 'Mit deinem OpenAI-API-Key. Lade die Modelle, die dein Konto nutzen darf.' },
  { id: 'gemini', name: 'Google Gemini', tag: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', auth: 'bearer', api: 'openai',
    models: [], keyUrl: 'https://aistudio.google.com/apikey' },
  { id: 'xai', name: 'xAI', tag: 'Grok', baseUrl: 'https://api.x.ai/v1', auth: 'bearer', api: 'openai', models: [], keyUrl: 'https://console.x.ai' },
  { id: 'groq', name: 'Groq', tag: 'sehr schnell', baseUrl: 'https://api.groq.com/openai/v1', auth: 'bearer', api: 'openai', models: [], keyUrl: 'https://console.groq.com/keys' },
  { id: 'mistral', name: 'Mistral', tag: 'aus Europa', baseUrl: 'https://api.mistral.ai/v1', auth: 'bearer', api: 'openai', models: [], keyUrl: 'https://console.mistral.ai/api-keys' },
  { id: 'deepseek', name: 'DeepSeek', tag: 'günstig', baseUrl: 'https://api.deepseek.com/anthropic', auth: 'bearer',
    models: ['deepseek-chat', 'deepseek-reasoner'], keyUrl: 'https://platform.deepseek.com/api_keys' },
  { id: 'zai', name: 'Z.ai (GLM)', tag: 'auch GLM Coding Plan', baseUrl: 'https://api.z.ai/api/anthropic', auth: 'bearer',
    models: ['glm-4.6', 'glm-4.5-air'], keyUrl: 'https://z.ai/manage-apikey/apikey-list',
    note: 'Geht mit API-Guthaben oder mit dem GLM Coding Plan (Abo).' },
  { id: 'kimi', name: 'Moonshot Kimi', tag: 'Kimi K2', baseUrl: 'https://api.moonshot.ai/anthropic', auth: 'bearer',
    models: ['kimi-k2-turbo-preview', 'kimi-k2-thinking'], keyUrl: 'https://platform.moonshot.ai/console/api-keys' },
  { id: 'minimax', name: 'MiniMax', tag: 'MiniMax M2', baseUrl: 'https://api.minimax.io/anthropic', auth: 'bearer',
    models: ['MiniMax-M2'], keyUrl: 'https://platform.minimax.io/user-center/basic-information/interface-key' },
  { id: 'qwen', name: 'Alibaba Qwen', tag: 'Model Studio', baseUrl: 'https://dashscope-intl.aliyuncs.com/apps/anthropic', auth: 'x-api-key',
    models: ['qwen3.5-plus', 'qwen3-coder-plus'], keyUrl: 'https://modelstudio.console.alibabacloud.com/',
    note: 'Für den Qwen Coding Plan lautet die Adresse https://coding-intl.dashscope.aliyuncs.com/apps/anthropic (Senden als Bearer).' },
  { id: 'ollama', name: 'Ollama', tag: 'lokal, ohne Kosten', baseUrl: 'http://localhost:11434', auth: 'x-api-key',
    models: ['qwen3-coder', 'gpt-oss:20b'], noKey: true, local: true,
    note: 'Ollama ab Version 0.14 auf dem Rechner, auf dem Plush läuft. Das Modell vorher mit „ollama pull“ laden.' },
  { id: 'openaicustom', name: 'OpenAI-kompatibel', tag: 'Together, Fireworks, LM Studio …', baseUrl: '', auth: 'bearer', api: 'openai', models: [],
    note: 'Jede Schnittstelle mit /v1/chat/completions. Plush übersetzt für Claude Code, die Agenten behalten ihre Werkzeuge.' },
  { id: 'custom', name: 'Eigener Endpunkt', tag: 'LiteLLM, vLLM …', baseUrl: '', auth: 'x-api-key', models: [],
    note: 'Jede Schnittstelle mit /v1/messages, z. B. LiteLLM, vLLM, LM Studio oder ein eigener Proxy.' },
];

export const presetOf = (id: string) => PRESETS.find((p) => p.id === id) ?? PRESETS[PRESETS.length - 1];
/** Vorlagen mit festem Namen; die übrigen (eigene Endpunkte) übersetzt die Oberfläche. */
export const ownName = (p: Preset) => p.id === 'custom' || p.id === 'openaicustom';
