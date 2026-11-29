import { Icon } from './ui';
import openrouter from './logos/openrouter.svg?raw';
import vercel from './logos/vercel.svg?raw';
import opencode from './logos/opencode.svg?raw';
import deepseek from './logos/deepseek.svg?raw';
import zai from './logos/zai.svg?raw';
import kimi from './logos/kimi.svg?raw';
import minimax from './logos/minimax.svg?raw';
import qwen from './logos/qwen.svg?raw';
import ollama from './logos/ollama.svg?raw';
import claude from './logos/claude.svg?raw';
import openai from './logos/openai.svg?raw';
import gemini from './logos/gemini.svg?raw';
import groq from './logos/groq.svg?raw';
import mistral from './logos/mistral.svg?raw';
import xai from './logos/xai.svg?raw';

/**
 * Logos der Anbieter (aus @lobehub/icons-static-svg, MIT). Liegen als Dateien im Projekt, nichts wird nachgeladen.
 * Einfarbige nutzen currentColor und passen sich hellem und dunklem Theme an.
 */
const LOGOS: Record<string, string> = { openrouter, vercel, opencode, deepseek, zai, kimi, minimax, qwen, ollama, claude, openai, gemini, groq, mistral, xai, openaicustom: openai };

export function ProviderLogo({ id, size = 20 }: { id: string; size?: number }) {
  const svg = LOGOS[id];
  return (
    <span className="pv-logo" style={{ width: size, height: size, fontSize: size }} aria-hidden="true"
      {...(svg ? { dangerouslySetInnerHTML: { __html: svg } } : {})}>
      {svg ? undefined : <Icon n="server" size={Math.round(size * 0.8)} />}
    </span>
  );
}
