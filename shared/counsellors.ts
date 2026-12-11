/**
 * Counsellor & therapist directory, plus the matching Ayuda uses to recommend people.
 *
 * No sample or demo profiles: COUNSELLORS holds only verified professionals
 * and starts empty (see the note above it). Tests use fictional profiles from
 * server/counsellors.fixture.ts, which the app never imports.
 *
 * Shared by the browser (cards, profiles, directory, tool calls) and the server
 * (session emails).
 */

/** What someone may want help with. Also the enum the AI's find_counsellors tool may use. */
export const CONCERNS = [
  'anxiety', 'panic', 'depression', 'stress', 'burnout', 'trauma', 'grief', 'self_harm',
  'relationships', 'couples', 'family', 'parenthood', 'loneliness', 'self_esteem',
  'social_anxiety', 'academic', 'career', 'anger', 'financial', 'substance', 'sleep',
  'health', 'life_change', 'eating', 'ocd', 'identity',
] as const;
export type Concern = typeof CONCERNS[number];

export const FORMATS = ['video', 'voice', 'in_person'] as const;
export type SessionFormat = typeof FORMATS[number];

/** Kind of professional, used for the directory filter. */
export const KINDS = ['counsellor', 'therapist', 'psychologist', 'psychiatrist', 'coach'] as const;
export type ProfessionalKind = typeof KINDS[number];
export const KIND_LABELS: Record<ProfessionalKind, string> = {
  counsellor: 'Counsellors',
  therapist: 'Therapists',
  psychologist: 'Psychologists',
  psychiatrist: 'Psychiatrists',
  coach: 'Coaches',
};

/** 0 = Sunday … 6 = Saturday, like Date.getUTCDay(). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** A weekly block when the professional takes sessions, in Ghana time (GMT, no daylight saving). */
export type AvailabilityBlock = { day: Weekday; from: string; to: string };

export type Testimonial = { quote: string; author: string; rating: number; when: string };

export type Counsellor = {
  id: string;
  name: string;
  kind: ProfessionalKind;
  title: string;
  bio: string;
  specialties: Concern[];
  approaches: string[];
  languages: string[];
  formats: SessionFormat[];
  /** Fee per session in Ghana cedis. */
  priceGhs: number;
  sessionMinutes: number;
  slidingScale: boolean;
  location: string;
  schedule: AvailabilityBlock[];
  yearsExperience: number;
  rating: number;
  reviewCount: number;
  crisisTrained: boolean;
  /** Real client reviews, shared with the client's consent. Empty until there are some. */
  testimonials: Testimonial[];
};

/** A directory entry chosen for someone, with which of their concerns it covers and why. */
export type CounsellorMatch = Counsellor & { matched: Concern[]; reason: string };

/**
 * Builds a weekly schedule from short strings such as "Mon-Fri 09:00-13:00" or
 * "Tue,Thu 17:00-20:00", to keep directory entries readable.
 */
export function hours(...specs: string[]): AvailabilityBlock[] {
  const blocks: AvailabilityBlock[] = [];
  for (const spec of specs) {
    const [days, range] = spec.split(' ');
    const [from, to] = range.split('-');
    const dayList = days.split(',').flatMap((part) => {
      const [start, end] = part.split('-').map((d) => WEEKDAYS.indexOf(d as typeof WEEKDAYS[number]));
      if (end === undefined) return [start];
      return Array.from({ length: end - start + 1 }, (_, i) => start + i);
    });
    for (const day of dayList) blocks.push({ day: day as Weekday, from, to });
  }
  return blocks;
}

/**
 * The live directory: verified professionals people can browse and Ayuda can
 * suggest. It is empty until the first professionals are approved.
 *
 * To list someone: approve their application in Care Console → Applications
 * (registration, identity, interview and safeguarding checked), get their
 * written consent to a public profile, then add them here in this shape. Use
 * `hours()` for their weekly schedule. Leave `rating`/`reviewCount` at 0 and
 * `testimonials` empty until real reviews exist; never invent them.
 *
 * While the list is empty: the directory shows a "coming soon" screen with the
 * waitlist and crisis lines, Ayuda's find_counsellors tool is switched off and
 * her instructions say so (server/companion.ts, server/live.ts).
 */
export const COUNSELLORS: Counsellor[] = [];

/** True once at least one verified professional is listed. */
export const DIRECTORY_OPEN = COUNSELLORS.length > 0;

/* ------------------------------------------------------------------ */
/* Labels                                                               */
/* ------------------------------------------------------------------ */

const LABELS: Partial<Record<Concern, string>> = {
  self_harm: 'self-harm', social_anxiety: 'social anxiety', life_change: 'life changes',
  self_esteem: 'self-esteem', ocd: 'OCD', identity: 'identity & LGBTQ+', eating: 'eating & body image',
  academic: 'school & exams', substance: 'alcohol & drugs', health: 'health worries',
};
/** Human-readable name for a concern id, e.g. "self_harm" → "self-harm". */
export const concernLabel = (concern: string) => LABELS[concern as Concern] ?? concern.replace(/_/g, ' ');
export const formatLabel = (format: SessionFormat) => (format === 'in_person' ? 'in person' : format);

/* ------------------------------------------------------------------ */
/* Availability                                                         */
/* ------------------------------------------------------------------ */

const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};
const toTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

export type Opening = { daysAway: number; day: Weekday; time: string; label: string };

/**
 * The next time this person has a free block, from `now`, in Ghana time (GMT).
 * Openings start on the next full hour. It doesn't know about
 * existing bookings; the AnyAdvice app has the live calendar.
 */
export function nextOpening(counsellor: Pick<Counsellor, 'schedule'>, now = new Date()): Opening | null {
  const today = now.getUTCDay();
  const minuteNow = now.getUTCHours() * 60 + now.getUTCMinutes();
  for (let daysAway = 0; daysAway < 8; daysAway++) {
    const day = ((today + daysAway) % 7) as Weekday;
    const blocks = counsellor.schedule.filter((b) => b.day === day).sort((a, b) => toMinutes(a.from) - toMinutes(b.from));
    for (const block of blocks) {
      let start = toMinutes(block.from);
      if (daysAway === 0) start = Math.max(start, Math.ceil((minuteNow + 1) / 60) * 60);
      if (start + 30 <= toMinutes(block.to)) {
        const time = toTime(start);
        const label = daysAway === 0 ? `Today ${time}` : daysAway === 1 ? `Tomorrow ${time}` : `${WEEKDAYS[day]} ${time}`;
        return { daysAway, day, time, label };
      }
    }
  }
  return null;
}

/** Weekly hours grouped by day, Monday first, e.g. [{ day: 'Mon', ranges: ['09:00–13:00'] }]. */
export function weeklyHours(counsellor: Pick<Counsellor, 'schedule'>): { day: string; ranges: string[] }[] {
  const order: Weekday[] = [1, 2, 3, 4, 5, 6, 0];
  return order.map((day) => ({
    day: WEEKDAYS[day],
    ranges: counsellor.schedule.filter((b) => b.day === day).map((b) => `${b.from}–${b.to}`),
  }));
}

/* ------------------------------------------------------------------ */
/* Matching                                                             */
/* ------------------------------------------------------------------ */

export type MatchRequest = { concerns: string[]; format?: string; language?: string; urgent?: boolean; maxPriceGhs?: number };

/**
 * Picks the best `limit` professionals for what someone described.
 * Score: +3 per matching specialty, + rating, +1.5 for preferred format and
 * language, +2 for crisis training when urgent, a small penalty for being
 * further away in time, and a penalty for going over the stated budget.
 * With no recognisable concerns it falls back to the best rated.
 */
export function matchCounsellors(request: MatchRequest, limit = 3, now = new Date(), directory: readonly Counsellor[] = COUNSELLORS): CounsellorMatch[] {
  const wanted = new Set(request.concerns.filter((c): c is Concern => (CONCERNS as readonly string[]).includes(c)));
  const format = (FORMATS as readonly string[]).includes(request.format ?? '') ? request.format as SessionFormat : undefined;
  const language = request.language?.trim().toLowerCase();

  return directory
    .map((counsellor) => {
      const matched = counsellor.specialties.filter((s) => wanted.has(s));
      let score = matched.length * 3 + counsellor.rating;
      if (format && counsellor.formats.includes(format)) score += 1.5;
      if (language && counsellor.languages.some((l) => l.toLowerCase() === language)) score += 1.5;
      if (request.urgent && counsellor.crisisTrained) score += 2;
      if (request.maxPriceGhs && counsellor.priceGhs > request.maxPriceGhs) score -= 3;
      score -= (nextOpening(counsellor, now)?.daysAway ?? 7) * 0.15;
      const reason = matched.length
        ? `Works with ${matched.map(concernLabel).join(', ')}`
        : `Broad experience · ${counsellor.approaches[0]}`;
      return { ...counsellor, matched, reason, score };
    })
    .filter((c) => wanted.size === 0 || c.matched.length > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ score: _score, ...match }) => match);
}

/** Looks up directory entries by id (used by the server to build the session email). */
export function counsellorsById(ids: unknown, directory: readonly Counsellor[] = COUNSELLORS): Counsellor[] {
  if (!Array.isArray(ids)) return [];
  return ids.slice(0, 6).map((id) => directory.find((c) => c.id === id)).filter((c): c is Counsellor => Boolean(c));
}
