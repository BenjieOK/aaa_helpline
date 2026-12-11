/**
 * The Care Console's AI analytics brief. Gemini (or NVIDIA Nemotron as a
 * backup) reads aggregate numbers only
 * (see summaryFacts in analytics.ts: no emails, no device ids, comments
 * shortened) and writes a short brief: what happened, what is going well,
 * what to watch and what to do next.
 */
import { GoogleGenAI, Type } from '@google/genai';
import { summaryFacts, type Analytics } from './analytics.js';
import { NIM_DEFAULTS, nimChatWithFallback, nimEnabled } from './nim.js';

export type AdminBrief = {
  headline: string;
  overview: string;
  highlights: string[];
  watch: string[];
  actions: string[];
};

const SCHEMA = {
  type: Type.OBJECT,
  properties: {
    headline: { type: Type.STRING, description: 'One sentence, at most 16 words.' },
    overview: { type: Type.STRING, description: '2–4 plain sentences with the key numbers.' },
    highlights: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Up to 4 things going well, each with a number.' },
    watch: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Up to 4 areas to look at, each with a number.' },
    actions: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Up to 4 specific, practical next steps.' },
  },
  required: ['headline', 'overview', 'highlights', 'watch', 'actions'],
};

const INSTRUCTIONS = [
  'You are an analyst for AnyAdvice Helpline, a wellbeing service in Ghana with an AI voice companion (Talk), a text chat and a mood check-in (Mood). You write a short brief for the service team from aggregate usage numbers.',
  'Cover: how many people used the service, new versus returning and repeat users, sessions per person, how long voice sessions last (minutes, average and median), when people use it, topics and mood patterns, ratings and what reviews say, and safety signals.',
  'Compare with the previous period when it is given (say "up from" or "down from"). Durations are in seconds in the data; write them as minutes and seconds. Mood values run from 0 (Depressed) to 1 (Excited); use the labels.',
  'Risk flags count sessions where crisis words were detected and crisis contacts were shown. Mention them factually and suggest safeguarding follow-up (for example a clinical review of those flows), never speculation about individuals.',
  'Be concrete and honest. If there is too little data to draw conclusions, say so and suggest what to measure. Do not invent numbers. Use plain British English, no markdown.',
].join(' ');

/** The same shape as SCHEMA, as standard JSON Schema for NVIDIA. */
const JSON_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    overview: { type: 'string' },
    highlights: { type: 'array', items: { type: 'string' } },
    watch: { type: 'array', items: { type: 'string' } },
    actions: { type: 'array', items: { type: 'string' } },
  },
  required: ['headline', 'overview', 'highlights', 'watch', 'actions'],
};

/** Writes the brief with Gemini, or NVIDIA Nemotron when Gemini isn't set up or fails. */
export async function writeAdminBrief(analytics: Analytics, apiKey: string | undefined, model: string): Promise<AdminBrief> {
  const prompt = `Usage data (JSON):\n${JSON.stringify(summaryFacts(analytics))}`;
  let raw = '';
  if (apiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const result = await ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: { systemInstruction: INSTRUCTIONS, responseMimeType: 'application/json', responseSchema: SCHEMA, maxOutputTokens: 1200, temperature: 0.3 },
      });
      raw = result.text ?? '';
    } catch (error) {
      if (!nimEnabled()) throw error;
      console.warn(`Gemini brief failed, trying NVIDIA: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (!raw && nimEnabled()) {
    raw = (await nimChatWithFallback(NIM_DEFAULTS.fallback, {
      // A double quote inside a sentence would end the JSON string early.
      messages: [{ role: 'system', content: `${INSTRUCTIONS} Never put double quotation marks inside your sentences; use single quotes.` }, { role: 'user', content: prompt }],
      json: { name: 'admin_brief', schema: JSON_SCHEMA },
      maxTokens: 1500,
      temperature: 0.3,
    })).text;
  }
  let parsed: Partial<AdminBrief> = {};
  try { parsed = JSON.parse(raw || '{}') as Partial<AdminBrief>; } catch { /* checked below */ }
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').slice(0, 4) : []);
  if (typeof parsed.headline !== 'string' || typeof parsed.overview !== 'string') throw new Error('The model did not return a brief');
  return { headline: parsed.headline, overview: parsed.overview, highlights: list(parsed.highlights), watch: list(parsed.watch), actions: list(parsed.actions) };
}
