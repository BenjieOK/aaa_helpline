/**
 * AI settings the Care Console can change without a redeploy: the voice
 * (Gemini Live) model and voice, the text chat provider and model, and the
 * model that writes mood and analytics summaries.
 *
 * Defaults come from the environment (GEMINI_LIVE_MODEL, GEMINI_VOICE,
 * GEMINI_TEXT_MODEL, NIM_MODEL). Saved settings live in the Supabase
 * `app_settings` table (see supabase/migrations) or data/settings.json, and
 * are cached for a few seconds so every server instance picks up a change
 * quickly. Ayuda's instructions are not editable here: they need clinical
 * sign-off (docs/AI-COMPANION.md).
 */
import { GoogleGenAI } from '@google/genai';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { db } from './db.js';
import { NIM_DEFAULTS } from './nim.js';

export type TextProvider = 'gemini' | 'nim';
export type AiSettings = {
  liveModel: string;
  voiceName: string;
  textProvider: TextProvider;
  textModel: string;
  nimModel: string;
  insightsModel: string;
  updatedAt?: string;
};

/** Gemini Live's prebuilt voices and how Google describes each. */
export const VOICES: { name: string; style: string }[] = [
  { name: 'Aoede', style: 'Breezy' }, { name: 'Sulafat', style: 'Warm' }, { name: 'Vindemiatrix', style: 'Gentle' },
  { name: 'Achernar', style: 'Soft' }, { name: 'Achird', style: 'Friendly' }, { name: 'Callirrhoe', style: 'Easy-going' },
  { name: 'Umbriel', style: 'Easy-going' }, { name: 'Despina', style: 'Smooth' }, { name: 'Algieba', style: 'Smooth' },
  { name: 'Schedar', style: 'Even' }, { name: 'Gacrux', style: 'Mature' }, { name: 'Enceladus', style: 'Breathy' },
  { name: 'Kore', style: 'Firm' }, { name: 'Orus', style: 'Firm' }, { name: 'Alnilam', style: 'Firm' },
  { name: 'Charon', style: 'Informative' }, { name: 'Rasalgethi', style: 'Informative' }, { name: 'Sadaltager', style: 'Knowledgeable' },
  { name: 'Iapetus', style: 'Clear' }, { name: 'Erinome', style: 'Clear' }, { name: 'Zephyr', style: 'Bright' },
  { name: 'Autonoe', style: 'Bright' }, { name: 'Puck', style: 'Upbeat' }, { name: 'Laomedeia', style: 'Upbeat' },
  { name: 'Leda', style: 'Youthful' }, { name: 'Pulcherrima', style: 'Forward' }, { name: 'Sadachbia', style: 'Lively' },
  { name: 'Zubenelgenubi', style: 'Casual' }, { name: 'Fenrir', style: 'Excitable' }, { name: 'Algenib', style: 'Gravelly' },
];

const MODEL_NAME = /^[a-z0-9][a-z0-9.\-_/:]{1,79}$/i;
const FILE = resolve(process.cwd(), process.env.SETTINGS_FILE || 'data/settings.json');
const CACHE_MS = 15_000;

export function defaultSettings(): AiSettings {
  return {
    liveModel: process.env.GEMINI_LIVE_MODEL || 'gemini-3.1-flash-live-preview',
    voiceName: process.env.GEMINI_VOICE || 'Aoede',
    textProvider: process.env.NIM_API_KEY ? 'nim' : 'gemini',
    textModel: process.env.GEMINI_TEXT_MODEL || 'gemini-flash-latest',
    nimModel: process.env.NIM_MODEL || NIM_DEFAULTS.chat,
    insightsModel: process.env.GEMINI_INSIGHTS_MODEL || process.env.GEMINI_TEXT_MODEL || 'gemini-flash-latest',
  };
}

/** Checks a settings update from the Care Console. Returns the new settings, or an error message. */
export function parseSettings(body: unknown, current: AiSettings): AiSettings | { error: string } {
  if (typeof body !== 'object' || body === null) return { error: 'Send the settings as JSON.' };
  const input = body as Record<string, unknown>;
  const next: AiSettings = { ...current };
  for (const key of ['liveModel', 'textModel', 'nimModel', 'insightsModel'] as const) {
    if (input[key] === undefined) continue;
    const value = typeof input[key] === 'string' ? input[key].trim().replace(/^models\//, '') : '';
    if (!MODEL_NAME.test(value)) return { error: `"${String(input[key])}" is not a valid model name.` };
    next[key] = value;
  }
  if (input.voiceName !== undefined) {
    if (!VOICES.some((voice) => voice.name === input.voiceName)) return { error: 'Choose one of the listed voices.' };
    next.voiceName = input.voiceName as string;
  }
  if (input.textProvider !== undefined) {
    if (input.textProvider !== 'gemini' && input.textProvider !== 'nim') return { error: 'Choose Gemini or NVIDIA for the text chat.' };
    if (input.textProvider === 'nim' && !process.env.NIM_API_KEY) return { error: 'NVIDIA needs NIM_API_KEY on the server first.' };
    next.textProvider = input.textProvider;
  }
  return next;
}

let cache: { at: number; value: AiSettings; saved: boolean } | null = null;
let warned = false;

async function readSaved(): Promise<Partial<AiSettings> | null> {
  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('app_settings').select('value').eq('key', 'ai').maybeSingle();
    if (error) throw new Error(error.message);
    return (data?.value as Partial<AiSettings> | undefined) ?? null;
  }
  try {
    return JSON.parse(await readFile(FILE, 'utf8')) as Partial<AiSettings>;
  } catch {
    return null;
  }
}

/** The settings in force: saved values over the environment defaults. Never throws. */
export async function getSettings(): Promise<AiSettings & { saved: boolean }> {
  if (cache && Date.now() - cache.at < CACHE_MS) return { ...cache.value, saved: cache.saved };
  const defaults = defaultSettings();
  let saved: Partial<AiSettings> | null = null;
  try {
    saved = await readSaved();
  } catch (error) {
    if (!warned) console.warn('Saved AI settings could not be read; using defaults:', error instanceof Error ? error.message : error);
    warned = true;
  }
  // Re-validate what was stored, so a bad row can't break sessions.
  const merged = saved ? parseSettings(saved, defaults) : defaults;
  const value = 'error' in merged ? defaults : merged;
  if (value.textProvider === 'nim' && !process.env.NIM_API_KEY) value.textProvider = 'gemini';
  cache = { at: Date.now(), value: { ...value, updatedAt: saved?.updatedAt }, saved: Boolean(saved) };
  return { ...cache.value, saved: cache.saved };
}

export async function saveSettings(settings: AiSettings): Promise<AiSettings> {
  const value: AiSettings = { ...settings, updatedAt: new Date().toISOString() };
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('app_settings').upsert({ key: 'ai', value, updated_at: value.updatedAt }, { onConflict: 'key' });
    if (error) throw new Error(`Supabase: ${error.message}. Run supabase/migrations/20261208000000_analytics.sql.`);
  } else {
    await mkdir(dirname(FILE), { recursive: true });
    await writeFile(FILE, JSON.stringify(value, null, 2));
  }
  cache = { at: Date.now(), value, saved: true };
  return value;
}

/** Removes saved settings so the environment defaults apply again. */
export async function resetSettings(): Promise<void> {
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('app_settings').delete().eq('key', 'ai');
    if (error) throw new Error(`Supabase: ${error.message}`);
  } else {
    await writeFile(FILE, '{}').catch(() => undefined);
  }
  cache = null;
}

export type ModelOptions = { live: string[]; text: string[]; source: 'google' | 'fallback' };
const FALLBACK: ModelOptions = {
  live: ['gemini-3.1-flash-live-preview', 'gemini-2.5-flash-native-audio-preview-12-2025', 'gemini-live-2.5-flash-preview'],
  text: ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-pro-latest', 'gemini-2.5-flash', 'gemini-2.5-pro'],
  source: 'fallback',
};
let models: { at: number; value: ModelOptions } | null = null;

/**
 * The models this API key can use, from Google's model list: Live models
 * (bidiGenerateContent) and text models (generateContent), plus the known Live
 * models and "-latest" aliases, which the list leaves out. Cached for an hour.
 */
export async function listModels(apiKey: string | undefined): Promise<ModelOptions> {
  if (!apiKey) return FALLBACK;
  if (models && Date.now() - models.at < 3_600_000) return models.value;
  try {
    const ai = new GoogleGenAI({ apiKey });
    const live = new Set<string>();
    const text = new Set<string>();
    const pager = await ai.models.list({ config: { pageSize: 200 } });
    for await (const model of pager) {
      const name = model.name?.replace(/^models\//, '');
      const actions = model.supportedActions ?? [];
      if (!name || !name.startsWith('gemini')) continue;
      if (actions.includes('bidiGenerateContent')) live.add(name);
      if (actions.includes('generateContent') && !/tts|image|embedding|audio|live|banana|omni/.test(name)) text.add(name);
    }
    // Google's list leaves out Live models and the "-latest" aliases, so the known ones are always offered too.
    const value: ModelOptions = text.size
      ? { live: [...new Set([...FALLBACK.live, ...live])], text: [...new Set([...FALLBACK.text.slice(0, 3), ...[...text].sort().reverse()])], source: 'google' }
      : FALLBACK;
    models = { at: Date.now(), value };
    return value;
  } catch (error) {
    console.warn('Listing Gemini models failed:', error instanceof Error ? error.message : error);
    return FALLBACK;
  }
}
