/**
 * The Care Console's AI analytics brief. Gemini reads aggregate numbers only
 * (see summaryFacts in analytics.ts: no emails, no device ids, comments
 * shortened) and writes a short brief: what happened, what is going well,
 * what to watch and what to do next.
 */
import { GoogleGenAI, Type } from '@google/genai';
import { summaryFacts, type Analytics } from './analytics.js';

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

export async function writeAdminBrief(analytics: Analytics, apiKey: string, model: string): Promise<AdminBrief> {
  const ai = new GoogleGenAI({ apiKey });
  const result = await ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts: [{ text: `Usage data (JSON):\n${JSON.stringify(summaryFacts(analytics))}` }] }],
    config: { systemInstruction: INSTRUCTIONS, responseMimeType: 'application/json', responseSchema: SCHEMA, maxOutputTokens: 1200, temperature: 0.3 },
  });
  const parsed = JSON.parse(result.text ?? '{}') as Partial<AdminBrief>;
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').slice(0, 4) : []);
  if (typeof parsed.headline !== 'string' || typeof parsed.overview !== 'string') throw new Error('The model did not return a brief');
  return { headline: parsed.headline, overview: parsed.overview, highlights: list(parsed.highlights), watch: list(parsed.watch), actions: list(parsed.actions) };
}
