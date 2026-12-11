/**
 * Mood check-in vocabulary and analysis, shared by the browser and the server.
 *
 * The scale runs from 0 (Depressed, the deepest end of sad) to 1 (Excited, the
 * peak of happy). Colours are interpolated along it, so the sphere shifts from
 * a dim slate indigo through blue and teal to green, gold, orange and coral.
 *
 * `analyseMoods` turns a list of check-ins into patterns (time of day, places,
 * what lifts or lowers the person, anger triggers) and a safety-first
 * recommendation. The browser shows these directly; the server uses the same
 * function to keep the AI summary honest (see server/insights.ts).
 */

export type MoodKind = 'emotion' | 'mood';

/** The on-device facial expression estimate (same values as src/expression.ts). */
export type FaceRead = 'calm' | 'smiling' | 'low' | 'tense' | 'surprised';
export const FACE_READS: FaceRead[] = ['calm', 'smiling', 'low', 'tense', 'surprised'];

export type MoodEntry = {
  id: string;
  kind: MoodKind;
  /** 0 = Depressed … 1 = Excited. */
  value: number;
  feelings: string[];
  triggers: string[];
  /** Where they were, from PLACES. */
  place?: string;
  /** The expression read from their face while logging, if they turned the camera on. */
  face?: FaceRead;
  /** Private note: stays on the device, never sent anywhere. */
  note?: string;
  /** ISO time it was logged. */
  at: string;
};

/** Eight steps, saddest first. Each has the sphere's two colours and liveliness at that point. */
export const MOOD_LEVELS = [
  { label: 'Depressed', a: '#5a5f8f', b: '#2e3a5c', energy: 0.25 },
  { label: 'Sad', a: '#4d72d9', b: '#3b4f9e', energy: 0.45 },
  { label: 'A little sad', a: '#5aa6e8', b: '#5b7fd1', energy: 0.65 },
  { label: 'Okay', a: '#6cc9c0', b: '#8aa9d6', energy: 0.8 },
  { label: 'A little happy', a: '#7fd47c', b: '#4fbfa2', energy: 0.95 },
  { label: 'Happy', a: '#f4cc4e', b: '#94d46a', energy: 1.1 },
  { label: 'Very happy', a: '#ffa15a', b: '#f7d462', energy: 1.25 },
  { label: 'Excited', a: '#ff6f91', b: '#ffb347', energy: 1.45 },
] as const;

/** One emoji per level, for places that can't draw the app's faces (emails, WhatsApp). */
export const MOOD_EMOJI = ['😢', '😞', '🙁', '😐', '🙂', '😊', '😄', '🤩'] as const;

const STEPS = MOOD_LEVELS.length - 1;

/** The scale position of a step, e.g. levelValue(3) is "Okay". */
export const levelValue = (index: number) => index / STEPS;

/** Where the slider starts: "Okay". */
export const DEFAULT_MOOD_VALUE = levelValue(3);

/** Which step a 0–1 value falls in. 0–2 are the sad side, 3 is Okay, 4–7 the happy side. */
export function levelIndex(value: number): number {
  return Math.min(STEPS, Math.max(0, Math.round(value * STEPS)));
}

export const levelOf = (value: number) => MOOD_LEVELS[levelIndex(value)];
export const isSad = (value: number) => levelIndex(value) <= 2;
export const isHappy = (value: number) => levelIndex(value) >= 4;

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(from: string, to: string, t: number): string {
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  return `#${a.map((channel, i) => Math.round(channel + (b[i] - channel) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** The sphere's colours and liveliness for any point on the scale, blended between steps. */
export function moodTint(value: number): { a: string; b: string; energy: number } {
  const position = Math.min(1, Math.max(0, value)) * STEPS;
  const low = Math.floor(position);
  const high = Math.min(STEPS, low + 1);
  const t = position - low;
  const from = MOOD_LEVELS[low];
  const to = MOOD_LEVELS[high];
  return { a: mix(from.a, to.a, t), b: mix(from.b, to.b, t), energy: from.energy + (to.energy - from.energy) * t };
}

/** Feelings offered for the sad side, the middle and the happy side. The first ones show before "Show more". */
const SAD_FEELINGS = [
  'Sad', 'Anxious', 'Overwhelmed', 'Stressed', 'Lonely', 'Hopeless', 'Drained', 'Worried',
  'Angry', 'Frustrated', 'Scared', 'Ashamed', 'Guilty', 'Disappointed', 'Discouraged', 'Irritated',
  'Empty', 'Numb', 'Hurt', 'Jealous', 'Embarrassed', 'Grieving', 'Rejected', 'Restless', 'Worthless', 'Tired',
];
const MIDDLE_FEELINGS = [
  'Calm', 'Content', 'Indifferent', 'Tired', 'Peaceful', 'Unsure', 'Bored', 'Restless',
  'Satisfied', 'Thoughtful', 'Distracted', 'Relieved', 'Okay', 'Drained', 'Hopeful', 'Patient', 'Irritated',
];
const HAPPY_FEELINGS = [
  'Happy', 'Excited', 'Grateful', 'Joyful', 'Hopeful', 'Proud', 'Calm', 'Confident',
  'Loved', 'Relieved', 'Content', 'Peaceful', 'Motivated', 'Amused', 'Brave', 'Relaxed',
  'Inspired', 'Connected', 'Energetic', 'Playful', 'Satisfied', 'Amazed', 'Thrilled', 'Passionate',
];

/** A face for each feeling, shown on its chip. Decorative: the word carries the meaning. */
const FEELING_EMOJI: Record<string, string> = {
  Sad: '😢', Anxious: '😰', Overwhelmed: '😵‍💫', Stressed: '😫', Lonely: '🥺', Hopeless: '😩', Drained: '🫠', Worried: '😟',
  Angry: '😠', Frustrated: '😤', Scared: '😨', Ashamed: '🙈', Guilty: '😖', Disappointed: '😞', Discouraged: '😔', Irritated: '🙄',
  Empty: '😶', Numb: '😐', Hurt: '💔', Jealous: '🫤', Embarrassed: '😳', Grieving: '😭', Rejected: '😣', Restless: '😬',
  Worthless: '🫥', Tired: '😴',
  Calm: '😌', Content: '☺️', Indifferent: '😑', Peaceful: '🕊️', Unsure: '🤔', Bored: '🥱', Satisfied: '😊', Thoughtful: '🧐',
  Distracted: '😵', Relieved: '😮‍💨', Okay: '🙂', Hopeful: '🤞', Patient: '🧘',
  Happy: '😀', Excited: '🤩', Grateful: '🙏', Joyful: '😄', Proud: '🏅', Confident: '😎', Loved: '🥰', Motivated: '💪',
  Amused: '😆', Brave: '🦁', Relaxed: '🌿', Inspired: '✨', Connected: '🤗', Energetic: '⚡', Playful: '😜', Amazed: '😲',
  Thrilled: '🥳', Passionate: '😍',
};
export const feelingEmoji = (feeling: string): string | undefined => FEELING_EMOJI[feeling];

/** Feelings that count as anger, for "what sets off anger". */
export const ANGER_FEELINGS = ['Angry', 'Frustrated', 'Irritated'];

/** Feelings that fit the chosen point on the scale. */
export function feelingsFor(value: number): string[] {
  if (isSad(value)) return SAD_FEELINGS;
  if (isHappy(value)) return HAPPY_FEELINGS;
  return MIDDLE_FEELINGS;
}

export const FEELINGS_SHOWN = 15;

/** What is behind the feeling: situations and events. Icons are Material Symbols names. */
export const TRIGGERS: { label: string; icon: string }[] = [
  { label: 'Work', icon: 'work' },
  { label: 'School', icon: 'school' },
  { label: 'Money', icon: 'payments' },
  { label: 'Family', icon: 'family_restroom' },
  { label: 'Partner', icon: 'favorite' },
  { label: 'Dating', icon: 'local_florist' },
  { label: 'Friends', icon: 'diversity_3' },
  { label: 'Health', icon: 'medical_services' },
  { label: 'Sleep', icon: 'bedtime' },
  { label: 'Fitness', icon: 'directions_run' },
  { label: 'Food', icon: 'restaurant' },
  { label: 'Self-care', icon: 'spa' },
  { label: 'Hobbies', icon: 'palette' },
  { label: 'Faith', icon: 'church' },
  { label: 'Community', icon: 'groups' },
  { label: 'Identity', icon: 'fingerprint' },
  { label: 'Loss or grief', icon: 'heart_broken' },
  { label: 'Conflict', icon: 'thunderstorm' },
  { label: 'Loneliness', icon: 'person' },
  { label: 'Tasks', icon: 'checklist' },
  { label: 'Social media', icon: 'smartphone' },
  { label: 'News', icon: 'newspaper' },
  { label: 'Weather', icon: 'partly_cloudy_day' },
  { label: 'Travel', icon: 'flight' },
];

/** Where they are when they log. Chosen from a list: the app never reads GPS. */
export const PLACES: { label: string; icon: string }[] = [
  { label: 'Home', icon: 'home' },
  { label: 'Work', icon: 'apartment' },
  { label: 'School', icon: 'school' },
  { label: 'Commuting', icon: 'directions_bus' },
  { label: 'Outdoors', icon: 'park' },
  { label: 'Place of worship', icon: 'church' },
  { label: "Friend's or family's place", icon: 'cottage' },
  { label: 'Gym', icon: 'fitness_center' },
  { label: 'Shop or market', icon: 'storefront' },
  { label: 'Hospital or clinic', icon: 'local_hospital' },
  { label: 'Somewhere else', icon: 'location_on' },
];

export const triggerIcon = (label: string) => TRIGGERS.find((trigger) => trigger.label === label)?.icon ?? 'label';
export const placeIcon = (label: string) => PLACES.find((place) => place.label === label)?.icon ?? 'location_on';

const FEELING_SET = new Set([...SAD_FEELINGS, ...MIDDLE_FEELINGS, ...HAPPY_FEELINGS]);
const TRIGGER_SET = new Set(TRIGGERS.map((trigger) => trigger.label));
const PLACE_SET = new Set(PLACES.map((place) => place.label));

/**
 * Cleans an untrusted entry (from localStorage or a request): keeps only known
 * labels and valid values. Returns null if it isn't a check-in at all.
 * The note is kept only when `keepNote` is true (on the device, never on the server).
 */
export function sanitizeEntry(raw: unknown, keepNote = false): MoodEntry | null {
  const entry = raw as Partial<MoodEntry> | null;
  if (typeof entry !== 'object' || entry === null) return null;
  if (typeof entry.at !== 'string' || Number.isNaN(Date.parse(entry.at))) return null;
  if (entry.kind !== 'emotion' && entry.kind !== 'mood') return null;
  if (typeof entry.value !== 'number' || !(entry.value >= 0 && entry.value <= 1)) return null;
  const list = (value: unknown, allowed: Set<string>) => (Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === 'string' && allowed.has(item)))].slice(0, 12)
    : []);
  return {
    id: typeof entry.id === 'string' ? entry.id.slice(0, 64) : String(Date.parse(entry.at)),
    kind: entry.kind,
    value: entry.value,
    feelings: list(entry.feelings, FEELING_SET),
    triggers: list(entry.triggers, TRIGGER_SET),
    place: typeof entry.place === 'string' && PLACE_SET.has(entry.place) ? entry.place : undefined,
    face: FACE_READS.includes(entry.face as FaceRead) ? entry.face : undefined,
    note: keepNote && typeof entry.note === 'string' && entry.note.trim() ? entry.note.slice(0, 1000) : undefined,
    at: new Date(entry.at).toISOString(),
  };
}

/** A suggestion for the slider from the face reading: where to move it and feelings to pre-select. */
export const FACE_SUGGESTIONS: Record<FaceRead, { value: number | null; feelings: string[]; label: string }> = {
  calm: { value: levelValue(3), feelings: ['Calm'], label: 'calm' },
  smiling: { value: levelValue(5), feelings: ['Happy'], label: 'like you are smiling' },
  low: { value: levelValue(1), feelings: ['Sad'], label: 'a little low' },
  tense: { value: levelValue(2), feelings: ['Stressed'], label: 'tense' },
  surprised: { value: null, feelings: [], label: 'surprised' },
};

/**
 * Whether a check-in should be met with extra support: the Depressed end of
 * the scale, or Sad with a heavy feeling attached.
 */
export function needsSupport(entry: Pick<MoodEntry, 'value' | 'feelings'>): boolean {
  const index = levelIndex(entry.value);
  if (index === 0) return true;
  return index === 1 && entry.feelings.some((feeling) => ['Hopeless', 'Worthless', 'Empty', 'Numb'].includes(feeling));
}

/** A one-line description for Ayuda. Uses only the fixed options, never the private note. */
export function describeForAyuda(entry: MoodEntry): string {
  const when = entry.kind === 'emotion' ? 'right now' : 'overall today';
  const parts = [`They feel "${levelOf(entry.value).label}" ${when}`];
  if (entry.feelings.length) parts.push(`feelings: ${entry.feelings.join(', ')}`);
  if (entry.triggers.length) parts.push(`related to: ${entry.triggers.join(', ')}`);
  if (entry.place) parts.push(`at: ${entry.place}`);
  return parts.join('; ');
}

const CONCERN_BY_TRIGGER: Record<string, string> = {
  'Loss or grief': 'grief', Loneliness: 'loneliness', Partner: 'relationships', Dating: 'relationships',
  Family: 'family', Money: 'financial', School: 'academic', Work: 'stress', Sleep: 'sleep',
  Health: 'health', Identity: 'identity', Food: 'eating', Conflict: 'relationships',
};
const CONCERN_BY_FEELING: Record<string, string> = {
  Anxious: 'anxiety', Worried: 'anxiety', Scared: 'anxiety', Stressed: 'stress', Overwhelmed: 'stress',
  Drained: 'burnout', Angry: 'anger', Frustrated: 'anger', Lonely: 'loneliness', Grieving: 'grief',
  Worthless: 'self_esteem', Hopeless: 'depression', Empty: 'depression', Sad: 'depression',
};

/** Directory topic that best fits a check-in, to pre-filter "Find a counsellor". */
export function suggestedConcern(entry: Pick<MoodEntry, 'value' | 'feelings' | 'triggers'>): string {
  if (needsSupport(entry)) return 'depression';
  for (const trigger of entry.triggers) if (CONCERN_BY_TRIGGER[trigger]) return CONCERN_BY_TRIGGER[trigger];
  for (const feeling of entry.feelings) if (CONCERN_BY_FEELING[feeling]) return CONCERN_BY_FEELING[feeling];
  return '';
}

/** Average value per day for the last `days` days, oldest first (null = no check-in that day). */
export function dailyAverages(entries: MoodEntry[], days = 7, now = new Date()): { date: Date; value: number | null }[] {
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1 - i));
    const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
    const values = entries.filter((entry) => {
      const at = new Date(entry.at);
      return at >= date && at < next;
    }).map((entry) => entry.value);
    return { date, value: values.length ? average(values) : null };
  });
}

/**
 * Days in a row with at least one check-in, counting back from today (or from
 * yesterday, so the streak isn't lost before today's check-in). Local time.
 */
export function checkInStreak(entries: MoodEntry[], now = new Date()): number {
  const key = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  const days = new Set(entries.map((entry) => key(new Date(entry.at))));
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!days.has(key(day))) day.setDate(day.getDate() - 1);
  let streak = 0;
  while (days.has(key(day))) {
    streak += 1;
    day.setDate(day.getDate() - 1);
  }
  return streak;
}

// ── Insights ───────────────────────────────────────────────────

export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'night';
export const TIMES_OF_DAY: { id: TimeOfDay; label: string; hours: string; icon: string }[] = [
  { id: 'morning', label: 'Morning', hours: '5am–12pm', icon: 'wb_twilight' },
  { id: 'afternoon', label: 'Afternoon', hours: '12–5pm', icon: 'light_mode' },
  { id: 'evening', label: 'Evening', hours: '5–9pm', icon: 'wb_sunny' },
  { id: 'night', label: 'Night', hours: '9pm–5am', icon: 'bedtime' },
];

function timeOfDay(hour: number): TimeOfDay {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

const average = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

/** A label's average mood and how often it came up. */
export type Pattern = { label: string; count: number; average: number };

export type RecommendationKind = 'counsellor' | 'watch' | 'keep_going';

export type MoodAnalysis = {
  count: number;
  average: number;
  /** Change in average from the first half of the period to the second (positive = brighter). */
  trend: number;
  sadShare: number;
  happyShare: number;
  lowest: MoodEntry;
  highest: MoodEntry;
  byTimeOfDay: (Pattern & { id: TimeOfDay })[];
  byPlace: Pattern[];
  /** Triggers most linked with happy check-ins, most often first. */
  lifts: Pattern[];
  /** Triggers most linked with sad check-ins. */
  lowers: Pattern[];
  /** Triggers that came with anger, frustration or irritation. */
  anger: Pattern[];
  topFeelings: { label: string; count: number }[];
  faces: { face: FaceRead; count: number }[];
  recommendation: { kind: RecommendationKind; reasons: string[]; concern: string };
};

/** Check-ins in the last `days` days (all of them when days is null), newest first. */
export function inPeriod(entries: MoodEntry[], days: number | null, now = Date.now()): MoodEntry[] {
  const since = days === null ? -Infinity : now - days * 86_400_000;
  return entries.filter((entry) => Date.parse(entry.at) >= since).sort((a, b) => b.at.localeCompare(a.at));
}

/**
 * Patterns and a recommendation for a set of check-ins. `tzOffsetMinutes` is the
 * person's Date.getTimezoneOffset(), so the server buckets times of day in their
 * local time; leave it out in the browser. Returns null with no check-ins.
 */
export function analyseMoods(entries: MoodEntry[], tzOffsetMinutes?: number): MoodAnalysis | null {
  if (!entries.length) return null;
  const hourOf = (at: string) => (tzOffsetMinutes === undefined
    ? new Date(at).getHours()
    : new Date(Date.parse(at) - tzOffsetMinutes * 60_000).getUTCHours());

  const sorted = [...entries].sort((a, b) => a.at.localeCompare(b.at));
  const values = sorted.map((entry) => entry.value);
  const half = Math.floor(sorted.length / 2);
  const trend = sorted.length >= 4 ? average(values.slice(half)) - average(values.slice(0, half)) : 0;

  const group = (keyOf: (entry: MoodEntry) => string[] | string | undefined, from = sorted): Pattern[] => {
    const tally = new Map<string, number[]>();
    from.forEach((entry) => {
      const keys = keyOf(entry);
      (Array.isArray(keys) ? keys : keys ? [keys] : []).forEach((key) => tally.set(key, [...(tally.get(key) ?? []), entry.value]));
    });
    return [...tally.entries()].map(([label, list]) => ({ label, count: list.length, average: average(list) }));
  };

  const triggers = group((entry) => entry.triggers);
  const byCount = (a: Pattern, b: Pattern) => b.count - a.count;
  const lifts = triggers.filter((p) => isHappy(p.average)).sort((a, b) => b.average - a.average || byCount(a, b)).slice(0, 4);
  const lowers = triggers.filter((p) => isSad(p.average)).sort((a, b) => a.average - b.average || byCount(a, b)).slice(0, 4);
  const anger = group((entry) => entry.triggers, sorted.filter((entry) => entry.feelings.some((f) => ANGER_FEELINGS.includes(f))))
    .sort(byCount).slice(0, 4);

  const feelingTally = new Map<string, number>();
  sorted.forEach((entry) => entry.feelings.forEach((f) => feelingTally.set(f, (feelingTally.get(f) ?? 0) + 1)));
  const faceTally = new Map<FaceRead, number>();
  sorted.forEach((entry) => { if (entry.face) faceTally.set(entry.face, (faceTally.get(entry.face) ?? 0) + 1); });

  const sadShare = sorted.filter((entry) => isSad(entry.value)).length / sorted.length;
  const happyShare = sorted.filter((entry) => isHappy(entry.value)).length / sorted.length;
  const mean = average(values);

  return {
    count: sorted.length,
    average: mean,
    trend,
    sadShare,
    happyShare,
    lowest: sorted.reduce((low, entry) => (entry.value < low.value ? entry : low)),
    highest: sorted.reduce((high, entry) => (entry.value > high.value ? entry : high)),
    byTimeOfDay: TIMES_OF_DAY
      .map(({ id }) => ({ id, ...(group((entry) => (timeOfDay(hourOf(entry.at)) === id ? id : undefined))[0] ?? { label: id, count: 0, average: 0 }) }))
      .filter((p) => p.count > 0),
    byPlace: group((entry) => entry.place).sort(byCount),
    lifts,
    lowers,
    anger,
    topFeelings: [...feelingTally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([label, count]) => ({ label, count })),
    faces: [...faceTally.entries()].sort((a, b) => b[1] - a[1]).map(([face, count]) => ({ face, count })),
    recommendation: recommend(sorted, { mean, sadShare, trend, lowers }),
  };
}

/**
 * Safety-first, rule-based recommendation. The AI summary may explain it, but
 * can never soften it (the server keeps whichever is more cautious).
 */
function recommend(entries: MoodEntry[], stats: { mean: number; sadShare: number; trend: number; lowers: Pattern[] }): MoodAnalysis['recommendation'] {
  const reasons: string[] = [];
  const heavy = entries.filter(needsSupport).length;
  const depressed = entries.filter((entry) => levelIndex(entry.value) === 0).length;
  const lowestTrigger = stats.lowers[0]?.label;
  const concern = (lowestTrigger && CONCERN_BY_TRIGGER[lowestTrigger])
    || (depressed || heavy ? 'depression' : suggestedConcern({ value: stats.mean, feelings: [], triggers: stats.lowers.map((p) => p.label) }));

  if (depressed) reasons.push(`You logged feeling depressed ${depressed === 1 ? 'once' : `${depressed} times`}.`);
  else if (heavy) reasons.push('Some check-ins came with feelings like hopeless or empty.');
  if (entries.length >= 4 && stats.sadShare >= 0.5) reasons.push(`About ${Math.round(stats.sadShare * 100)}% of your check-ins were on the sad side.`);
  if (entries.length >= 3 && isSad(stats.mean) && !reasons.length) reasons.push('Your average mood has been on the sad side.');
  if (reasons.length) return { kind: 'counsellor', reasons, concern };

  if (stats.sadShare >= 0.3) reasons.push(`Around ${Math.round(stats.sadShare * 100)}% of your check-ins were on the sad side.`);
  if (stats.trend <= -0.12) reasons.push('Your mood has been dipping lately.');
  if (reasons.length) return { kind: 'watch', reasons, concern };

  return { kind: 'keep_going', reasons: ['Most of your check-ins were okay or better.'], concern };
}

/** Orders recommendation kinds from most to least cautious. */
export const RECOMMENDATION_ORDER: RecommendationKind[] = ['counsellor', 'watch', 'keep_going'];
export const moreCautious = (a: RecommendationKind, b: RecommendationKind): RecommendationKind =>
  (RECOMMENDATION_ORDER.indexOf(a) <= RECOMMENDATION_ORDER.indexOf(b) ? a : b);
