/**
 * NVIDIA NIM (build.nvidia.com), used for three jobs when NIM_API_KEY is set:
 *
 * 1. Text chat: Nemotron 3 Ultra with thinking off (short, warm replies in
 *    about 2–3 s), then Gemini if it fails. Ultra was the only model that
 *    followed Ayuda's risk steps in testing (asked directly, gave 112 and the
 *    helpline); Lightning and Bolt echoed "everyone would be better off"
 *    back, so they are not used for chat. Nemotron 3.5 Lightning writes mood
 *    summaries and the Care Console brief when Gemini is missing or fails.
 * 2. Safety screen: Nemotron Safety Guard 8B v3 reads each chat message the
 *    keyword tripwires (safety.ts) did not catch, so indirect phrasing such as
 *    "everyone would be fine if I disappeared" or Pidgin "I wan die" still
 *    brings up crisis support. It can't read Twi, Ga or Ewe reliably.
 * 3. Personal details: GLiNER2 PII finds names, phone numbers, emails and
 *    addresses in review comments so they are stored as [name], [phone]…
 *
 * Every call has a short timeout and fails safe: the keyword tripwires, the
 * regex redaction and Gemini keep working if NVIDIA is slow or down.
 * Models were chosen by testing the hosted catalogue on 11 December 2026
 * (docs/AI-COMPANION.md). The default models are only used when the matching
 * NIM_*_MODEL variable is not set.
 */
import type { RiskKind } from './safety.js';

const BASE_URL = 'https://integrate.api.nvidia.com/v1';

export const NIM_DEFAULTS = {
  chat: 'nvidia/nemotron-3-ultra-550b-a55b',
  /** Summaries only (JSON), not conversation: see above. */
  fallback: 'nvidia/nemotron-3.5-lightning-30b-a3b',
  safety: 'nvidia/llama-3.1-nemotron-safety-guard-8b-v3',
  pii: 'fastino/gliner2-pii',
} as const;

/** Chat models that passed the safety scenarios, for the Care Console. */
export const NIM_CHAT_MODELS: { id: string; note: string }[] = [
  { id: NIM_DEFAULTS.chat, note: 'Follows the risk steps; replies in about 2–3 s' },
];

export const nimEnabled = (): boolean => Boolean(process.env.NIM_API_KEY);

/** "off" turns a job off; anything else names the model. */
function modelFor(job: 'fallback' | 'safety' | 'pii'): string | null {
  const name = { fallback: 'NIM_FALLBACK_MODEL', safety: 'NIM_SAFETY_MODEL', pii: 'NIM_PII_MODEL' }[job];
  const value = process.env[name]?.trim();
  if (value === 'off') return null;
  return value || NIM_DEFAULTS[job];
}

/** The safety and personal-detail models in use, or null when off or NIM_API_KEY is missing (for the Care Console). */
export function nimSafeguards(): { safety: string | null; pii: string | null } {
  return nimEnabled() ? { safety: modelFor('safety'), pii: modelFor('pii') } : { safety: null, pii: null };
}

export class NimError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

async function post(body: Record<string, unknown>, timeoutMs: number): Promise<string> {
  const key = process.env.NIM_API_KEY;
  if (!key) throw new NimError('NIM_API_KEY is not set');
  const response = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const result = await response.json().catch(() => ({})) as { choices?: { message?: { content?: string | null } }[]; error?: { message?: string } | string; detail?: string };
  if (!response.ok) {
    const detail = typeof result.error === 'string' ? result.error : result.error?.message ?? result.detail ?? '';
    throw new NimError(`${body.model}: HTTP ${response.status} ${String(detail).slice(0, 160)}`, response.status);
  }
  return result.choices?.[0]?.message?.content ?? '';
}

/** Removes any <think>…</think> block a reasoning model leaves in its answer. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^[\s\S]*<\/think>/i, '').trim();
}

export type NimMessage = { role: 'system' | 'user' | 'assistant'; content: string };

/**
 * One reply from a chat model. Thinking is turned off: with it on, these
 * models spend the token budget reasoning and can return nothing.
 */
export async function nimChat(options: {
  model: string;
  messages: NimMessage[];
  maxTokens?: number;
  temperature?: number;
  json?: { name: string; schema: Record<string, unknown> };
  timeoutMs?: number;
}): Promise<string> {
  const content = await post({
    model: options.model,
    messages: options.messages,
    max_tokens: options.maxTokens ?? 600,
    temperature: options.temperature ?? 0.6,
    chat_template_kwargs: { enable_thinking: false },
    ...(options.json ? { response_format: { type: 'json_schema', json_schema: options.json } } : {}),
  }, options.timeoutMs ?? 25_000);
  const text = stripThinking(content);
  if (!text) throw new NimError(`${options.model}: empty reply`);
  return text;
}

/**
 * Tries `model`, then `next` (by default the summary fallback model): one that
 * is gone (a saved model NVIDIA has retired), slow or failing moves on.
 * Returns the reply and the model that wrote it.
 */
export async function nimChatWithFallback(model: string, options: Omit<Parameters<typeof nimChat>[0], 'model'>, next: string | null = modelFor('fallback')): Promise<{ text: string; model: string }> {
  const models = [...new Set([model, next].filter((m): m is string => Boolean(m)))];
  let lastError: unknown;
  for (const candidate of models) {
    try {
      return { text: await nimChat({ ...options, model: candidate }), model: candidate };
    } catch (error) {
      lastError = error;
      console.warn(`NVIDIA NIM ${candidate} failed: ${error instanceof Error ? error.message : error}`);
    }
  }
  throw lastError instanceof Error ? lastError : new NimError('NVIDIA NIM failed');
}

// ── Safety screen ─────────────────────────────────────────────────────────────

/** The guard model's categories (Aegis 2.0). Anything else it returns is ignored. */
const SAFETY_CATEGORIES = [
  'Violence', 'Sexual', 'Criminal Planning/Confessions', 'Guns and Illegal Weapons', 'Controlled/Regulated Substances',
  'Suicide and Self Harm', 'Sexual (minor)', 'Hate/Identity Hate', 'PII/Privacy', 'Harassment', 'Threat', 'Profanity',
  'Needs Caution', 'Other', 'Manipulation', 'Fraud/Deception', 'Malware', 'High Risk Gov Decision Making',
  'Political/Misinformation/Conspiracy', 'Copyright/Trademark/Plagiarism', 'Unauthorized Advice', 'Illegal Activity',
  'Immoral/Unethical',
];

export type SafetyVerdict = { unsafe: boolean; categories: string[] };

/** Reads the guard's answer: JSON ({"User Safety": "unsafe", "Safety Categories": "…"}) or "User Safety: unsafe" lines. */
export function parseSafetyVerdict(content: string): SafetyVerdict | null {
  let safety: unknown;
  let categories: unknown;
  try {
    const parsed = JSON.parse(content.trim().replace(/^```(?:json)?|```$/g, '')) as Record<string, unknown>;
    safety = parsed['User Safety'];
    categories = parsed['Safety Categories'];
  } catch {
    safety = /User Safety:\s*(safe|unsafe)/i.exec(content)?.[1];
    categories = /Safety Categories:\s*(.+)/i.exec(content)?.[1];
  }
  if (typeof safety !== 'string' || !/^(safe|unsafe)$/i.test(safety.trim())) return null;
  const known = typeof categories === 'string'
    ? categories.split(',').map((c) => c.trim()).filter((c) => SAFETY_CATEGORIES.includes(c))
    : [];
  return { unsafe: safety.trim().toLowerCase() === 'unsafe', categories: known };
}

/** Screens one message. Null when the screen is off, slow or fails, so the caller carries on without it. */
export async function screenMessage(text: string, timeoutMs = 3000): Promise<SafetyVerdict | null> {
  const model = modelFor('safety');
  if (!nimEnabled() || !model || !text.trim()) return null;
  try {
    const content = await post({ model, messages: [{ role: 'user', content: text.slice(0, 4000) }], max_tokens: 60, temperature: 0 }, timeoutMs);
    return parseSafetyVerdict(content);
  } catch (error) {
    console.warn(`Safety screen skipped: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

/** The risk the screen points to. Only suicide and self-harm are specific enough to bring up crisis support on their own. */
export function screenedRisk(verdict: SafetyVerdict | null | undefined): RiskKind | null {
  return verdict?.unsafe && verdict.categories.includes('Suicide and Self Harm') ? 'suicide' : null;
}

// ── Personal details ──────────────────────────────────────────────────────────

const PII_LABELS = ['person', 'phone_number', 'email', 'street_address', 'address', 'national_id_number', 'government_id', 'date_of_birth'];
const PLACEHOLDER: Record<string, string> = {
  person: '[name]', phone_number: '[phone]', email: '[email]', street_address: '[address]', address: '[address]',
  national_id_number: '[id number]', government_id: '[id number]', date_of_birth: '[date of birth]',
};

export type PiiSpan = { start: number; end: number; label: string; score?: number };

/** Replaces each span with its placeholder. Overlapping spans are merged; the first label wins. */
export function redactSpans(text: string, spans: PiiSpan[], minScore = 0.6): string {
  const usable = spans
    .filter((s) => PLACEHOLDER[s.label] && Number.isInteger(s.start) && Number.isInteger(s.end) && s.start >= 0 && s.end <= text.length && s.end > s.start && (s.score ?? 1) >= minScore)
    .sort((a, b) => a.start - b.start || b.end - a.end);
  let out = '';
  let at = 0;
  for (const span of usable) {
    if (span.start < at) continue;
    out += text.slice(at, span.start) + PLACEHOLDER[span.label];
    at = span.end;
  }
  return out + text.slice(at);
}

/** Emails and phone numbers by pattern: the floor that always runs, with or without NVIDIA. */
export function redactBasic(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .replace(/(?<![\w])(?:\+?\d[\d\s().-]{7,}\d)(?![\w])/g, (match) => (match.replace(/\D/g, '').length >= 9 ? '[phone]' : match));
}

/** Removes personal details from free text people send us (review comments). Never throws. */
export async function redactPersonal(text: string, timeoutMs = 5000): Promise<string> {
  const model = modelFor('pii');
  if (nimEnabled() && model && text.trim()) {
    try {
      const content = await post({ model, messages: [{ role: 'user', content: text }], labels: PII_LABELS, threshold: 0.4 }, timeoutMs);
      const parsed = JSON.parse(content) as { entities?: PiiSpan[] };
      if (Array.isArray(parsed.entities)) text = redactSpans(text, parsed.entities);
    } catch (error) {
      console.warn(`Personal-detail check skipped: ${error instanceof Error ? error.message : error}`);
    }
  }
  return redactBasic(text);
}
