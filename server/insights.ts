/**
 * AI mood summary: "How have I been feeling?" for a chosen period.
 *
 * The browser sends check-ins for the period (level, kind, time, feelings,
 * triggers, place, face reading; never the private notes). This module
 * re-checks them, works out the patterns with the shared analyseMoods(), and
 * asks Gemini to write a short, kind interpretation in JSON.
 *
 * The recommendation is safety-first: the AI may explain it but can't make it
 * less cautious than the rule-based one (e.g. it can't say "keep going" when
 * someone logged feeling depressed). Nothing is stored.
 */
import { GoogleGenAI } from '@google/genai';
import { NIM_DEFAULTS, nimChatWithFallback, nimEnabled } from './nim.js';
import { BRAND, COMPANION_NAME, CRISIS_LINES } from '../shared/brand.js';
import {
  analyseMoods, levelOf, moreCautious, sanitizeEntry, TIMES_OF_DAY,
  type MoodAnalysis, type MoodEntry, type RecommendationKind,
} from '../shared/mood.js';

export const MAX_INSIGHT_ENTRIES = 150;

export type InsightRequest = { entries: MoodEntry[]; periodLabel: string; tzOffset: number };

export type Insight = {
  summary: string;
  patterns: string[];
  recommendation: { kind: RecommendationKind; text: string };
  tips: string[];
};

/** Validates the request body. Notes are dropped even if sent. */
export function parseInsightRequest(body: unknown): InsightRequest | null {
  const value = body as { entries?: unknown; periodLabel?: unknown; tzOffset?: unknown } | null;
  if (!Array.isArray(value?.entries) || value.entries.length === 0 || value.entries.length > MAX_INSIGHT_ENTRIES) return null;
  const entries = value.entries.map((raw) => sanitizeEntry(raw, false)).filter((entry): entry is MoodEntry => entry !== null);
  if (!entries.length) return null;
  const periodLabel = typeof value.periodLabel === 'string' && /^[\w\s-]{1,30}$/.test(value.periodLabel) ? value.periodLabel : 'recent check-ins';
  const tzOffset = Number.isInteger(value.tzOffset) && Math.abs(value.tzOffset as number) <= 14 * 60 ? value.tzOffset as number : 0;
  return { entries, periodLabel, tzOffset };
}

const percent = (share: number) => `${Math.round(share * 100)}%`;
const pattern = (p: { label: string; count: number; average: number }) => `${p.label} (${p.count}×, avg "${levelOf(p.average).label}")`;

/** The patterns as plain text for the prompt. Uses only fixed labels, so nothing the person typed reaches the model. */
export function describeAnalysis(analysis: MoodAnalysis, periodLabel: string): string {
  const lines = [
    `Period: ${periodLabel}. Check-ins: ${analysis.count}.`,
    `Average mood: "${levelOf(analysis.average).label}". Sad side: ${percent(analysis.sadShare)}. Happy side: ${percent(analysis.happyShare)}.`,
    `Trend: ${analysis.trend > 0.08 ? 'brighter lately' : analysis.trend < -0.08 ? 'dipping lately' : 'fairly steady'}.`,
    `Lowest: "${levelOf(analysis.lowest.value).label}"${analysis.lowest.triggers.length ? ` with ${analysis.lowest.triggers.join(', ')}` : ''}. Highest: "${levelOf(analysis.highest.value).label}"${analysis.highest.triggers.length ? ` with ${analysis.highest.triggers.join(', ')}` : ''}.`,
    `By time of day: ${analysis.byTimeOfDay.map((p) => `${TIMES_OF_DAY.find((t) => t.id === p.id)?.label} ${p.count}× avg "${levelOf(p.average).label}"`).join('; ') || 'not enough data'}.`,
    `By place: ${analysis.byPlace.map(pattern).join('; ') || 'no places logged'}.`,
    `Triggers linked with happy check-ins: ${analysis.lifts.map(pattern).join('; ') || 'none yet'}.`,
    `Triggers linked with sad check-ins: ${analysis.lowers.map(pattern).join('; ') || 'none yet'}.`,
    `Triggers that came with anger or frustration: ${analysis.anger.map((p) => `${p.label} (${p.count}×)`).join('; ') || 'none'}.`,
    `Most common feelings: ${analysis.topFeelings.map((f) => `${f.label} (${f.count}×)`).join(', ') || 'none chosen'}.`,
    `Facial expression readings (on-device, a weak cue only): ${analysis.faces.map((f) => `${f.face} ${f.count}×`).join(', ') || 'none'}.`,
    `Rule-based recommendation: ${analysis.recommendation.kind} (${analysis.recommendation.reasons.join(' ')}).`,
  ];
  return lines.join('\n');
}

const SYSTEM_PROMPT = [
  `You are ${COMPANION_NAME}, the AI wellbeing companion in the ${BRAND.product} app. You write a short, kind interpretation of a person's own mood check-ins, addressed to them as "you".`,
  'Use only the data given. Point out concrete patterns: what tends to lift them, what tends to bring them down, what comes with anger or frustration, the times of day and places where they tend to feel happier or sadder. Mention counts so it feels grounded. If there is little data, say so and keep it brief.',
  'Do not diagnose, label disorders, or give medical advice. Say "seems" and "tends to", not certainties. Facial expression readings are a weak cue; mention them only lightly if at all.',
  'Recommendation kinds: "counsellor" (suggest talking to a counsellor or therapist, warmly and without alarm), "watch" (keep an eye on it, try small changes, consider talking to someone if it continues), "keep_going" (encourage them to keep up what is working and limit known negative triggers). Never choose a less cautious kind than the rule-based one you are given.',
  `If the data includes feeling depressed or hopeless, say gently that they deserve support, that a counsellor can help, and that if they ever feel unsafe they can call ${CRISIS_LINES.map((line) => `${line.label} ${line.phone}`).join(', ')}.`,
  'Tips must be small, practical and specific to their triggers (for example a short walk if outdoors lifts them, a wind-down routine if sleep brings them down). No more than three. Plain, warm English. No markdown.',
].join(' ');

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'Two to four sentences on how they have been feeling over the period.' },
    patterns: { type: 'array', items: { type: 'string' }, description: 'Up to five short observations: triggers of happiness, sadness or anger, times of day, places.' },
    recommendation: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['counsellor', 'watch', 'keep_going'] },
        text: { type: 'string', description: 'One to three sentences.' },
      },
      required: ['kind', 'text'],
    },
    tips: { type: 'array', items: { type: 'string' }, description: 'Up to three small, practical suggestions.' },
  },
  required: ['summary', 'patterns', 'recommendation', 'tips'],
};

const clean = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const cleanList = (value: unknown, count: number, max: number) => (Array.isArray(value) ? value.map((item) => clean(item, max)).filter(Boolean).slice(0, count) : []);

/** Checks the model's JSON and applies the safety floor on the recommendation. */
export function finaliseInsight(raw: unknown, analysis: MoodAnalysis): Insight {
  const value = (raw ?? {}) as Partial<Record<keyof Insight, unknown>> & { recommendation?: { kind?: unknown; text?: unknown } };
  const aiKind = (['counsellor', 'watch', 'keep_going'] as const).find((kind) => kind === value.recommendation?.kind) ?? analysis.recommendation.kind;
  const kind = moreCautious(aiKind, analysis.recommendation.kind);
  const fallbackText: Record<RecommendationKind, string> = {
    counsellor: 'It could really help to talk this through with a counsellor or therapist. You can find one in the directory.',
    watch: 'Keep an eye on how things go. If the low moments continue, talking to someone can help.',
    keep_going: 'Keep doing what is working for you, and notice the things that bring you down.',
  };
  return {
    summary: clean(value.summary, 900) || 'Here is what your check-ins show for this period.',
    patterns: cleanList(value.patterns, 5, 240),
    recommendation: { kind, text: (aiKind === kind && clean(value.recommendation?.text, 500)) || fallbackText[kind] },
    tips: cleanList(value.tips, 3, 240),
  };
}

/**
 * Asks Gemini for the summary, or NVIDIA Nemotron when Gemini isn't set up or
 * fails (nim.ts). Throws if neither can write it.
 */
export async function generateInsight(request: InsightRequest, apiKey: string | undefined, model: string): Promise<{ insight: Insight; analysis: MoodAnalysis }> {
  const analysis = analyseMoods(request.entries, request.tzOffset);
  if (!analysis) throw new Error('No check-ins');
  const prompt = `Here are the patterns from my mood check-ins:\n${describeAnalysis(analysis, request.periodLabel)}`;
  const read = (text: string | undefined) => { try { return JSON.parse(text ?? '') as unknown; } catch { return null; } };
  let parsed: unknown = null;
  if (apiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
      const result = await ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: { systemInstruction: SYSTEM_PROMPT, responseMimeType: 'application/json', responseJsonSchema: RESPONSE_SCHEMA, maxOutputTokens: 4000, temperature: 0.4 },
      });
      parsed = read(result.text);
    } catch (error) {
      if (!nimEnabled()) throw error;
      console.warn(`Gemini mood summary failed, trying NVIDIA: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (!parsed && nimEnabled()) {
    // With a JSON schema, a double quote inside a sentence ends the string early
    // ("steady at" …), so the labels are quoted with single quotes here.
    const { text } = await nimChatWithFallback(NIM_DEFAULTS.fallback, {
      messages: [
        { role: 'system', content: `${SYSTEM_PROMPT} Never put double quotation marks inside your sentences; write mood labels in single quotes, like 'Okay'. Never mention the recommendation kind (such as keep_going) in your text.` },
        { role: 'user', content: prompt.replace(/"/g, "'") },
      ],
      json: { name: 'mood_summary', schema: RESPONSE_SCHEMA },
      maxTokens: 1500,
      temperature: 0.4,
    });
    parsed = read(text);
  }
  if (!parsed) throw new Error('The model did not return a summary');
  return { insight: finaliseInsight(parsed, analysis), analysis };
}
