/**
 * Text helpers for the live session, kept free of React so they can be tested:
 *
 * - appendCaption: adds a transcription chunk to the running transcript. A
 *   chunk joins the last caption only while that speaker's turn is still open;
 *   after Ayuda finishes or is interrupted (or the person's speech is marked
 *   finished) the next chunk starts a new caption.
 * - captionTail: the end of a long caption, so on-screen captions always show
 *   what is being said now rather than the first lines of a long turn.
 * - greetingNote: the hidden note sent when the session opens, telling Ayuda
 *   about a mood check-in or a topic the person picked.
 */
export type CaptionRole = 'user' | 'assistant';
export type Caption = { id: number; role: CaptionRole; text: string };

/**
 * Returns the transcript with `chunk` added. `open` says whether the last
 * caption's turn is still going (true = join it if it's the same speaker).
 */
export function appendCaption(captions: Caption[], role: CaptionRole, chunk: string, open: boolean, nextId: () => number, max = 600): Caption[] {
  if (!chunk) return captions;
  const last = captions.at(-1);
  if (last && last.role === role && open) {
    return [...captions.slice(0, -1), { ...last, text: joinChunk(last.text, chunk) }];
  }
  const text = chunk.replace(/^\s+/, '');
  if (!text) return captions;
  return [...captions, { id: nextId(), role, text }].slice(-max);
}

/** Joins transcription chunks as they come: chunks carry their own spacing, and may split a word. */
const joinChunk = (previous: string, chunk: string) => (previous ? previous + chunk : chunk.trimStart());

/**
 * The last `max` characters of a caption, starting at a word boundary, with
 * "…" in front when text was cut. Short captions are returned unchanged.
 */
export function captionTail(text: string, max = 160): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(-max);
  const space = cut.indexOf(' ');
  const start = space > 0 && space < 30 ? cut.slice(space + 1) : cut;
  return `…${start}`;
}

/** A topic the person can pick before starting, to help them begin. */
export type Topic = { id: string; label: string; icon: string; note: string };

export const TOPICS: Topic[] = [
  { id: 'stress', label: 'Stress or worry', icon: 'psychology_alt', note: 'stress, worry or anxiety' },
  { id: 'low', label: 'Feeling low', icon: 'cloud', note: 'feeling low or down' },
  { id: 'sleep', label: "Can't sleep", icon: 'bedtime', note: 'trouble sleeping' },
  { id: 'relationships', label: 'Relationships & family', icon: 'diversity_3', note: 'relationships or family' },
  { id: 'pressure', label: 'Work, school or money', icon: 'work', note: 'pressure from work, school or money' },
  { id: 'grief', label: 'Grief or loss', icon: 'local_florist', note: 'grief or a loss' },
  { id: 'vent', label: 'I just want to vent', icon: 'record_voice_over', note: 'wanting to vent and be listened to, without advice unless they ask' },
  { id: 'counsellor', label: 'Find a counsellor', icon: 'groups', note: 'finding a counsellor or therapist' },
];

/**
 * The hidden note that opens a session. `checkIn` is a one-line description of
 * a mood check-in (see shared/mood.ts describeForAyuda); `topic` is a Topic id.
 */
export function greetingNote({ checkIn, topic }: { checkIn?: string; topic?: string } = {}): string {
  const parts = ['(The caller has just connected.'];
  if (checkIn) parts.push(`Just before this they logged a mood check-in in the app. ${checkIn}.`);
  const picked = TOPICS.find((item) => item.id === topic);
  if (picked?.id === 'counsellor') {
    parts.push('They chose "Find a counsellor" before connecting. After greeting them, ask briefly what they would like help with and any preferences (format, language, budget), then use find_counsellors.');
  } else if (picked) {
    parts.push(`Before connecting they chose the topic "${picked.label}" (${picked.note}). Acknowledge it gently in your greeting and invite them to share, without assuming any details.`);
  }
  parts.push(checkIn ? 'Please greet them now, and gently mention their check-in.)' : 'Please greet them now.)');
  return parts.join(' ');
}
