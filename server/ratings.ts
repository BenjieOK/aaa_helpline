import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { db } from './db.js';

/**
 * Ratings and reviews: a score from 1 to 5 and an optional comment for a voice
 * session, text chat or mood check-in. They come from the survey link in the
 * session email or from the rating card shown at the end of a session or
 * check-in. Each is tied to a random session (or check-in) id, plus the device
 * id and email when the person has given one, so the Care Console can show
 * them next to that person's sessions.
 * Stored in the Supabase `ratings` table when Supabase is configured (one row per
 * session; a new score replaces the old one). Otherwise JSON lines on local disk,
 * which is lost when a Cloud Run instance restarts.
 */
export type RatingKind = 'talk' | 'chat' | 'mood';
export type Rating = { sessionId: string; score: number; comment?: string; at: string; kind?: RatingKind; clientId?: string; email?: string };

const FILE = resolve(process.cwd(), process.env.RATINGS_FILE || 'data/ratings.jsonl');
/** The Care Console summarises at most this many of the latest ratings. */
const SUMMARY_LIMIT = 5000;

export function parseRating(body: unknown): { score: number; comment?: string } | null {
  if (typeof body !== 'object' || body === null) return null;
  const { score, comment } = body as Record<string, unknown>;
  if (typeof score !== 'number' || !Number.isInteger(score) || score < 1 || score > 5) return null;
  if (comment !== undefined && typeof comment !== 'string') return null;
  const clean = typeof comment === 'string' ? comment.trim().slice(0, 1000) : '';
  return clean ? { score, comment: clean } : { score };
}

export async function saveRating(rating: Rating): Promise<void> {
  const supabase = db();
  if (supabase) {
    const base = { session_id: rating.sessionId, score: rating.score, comment: rating.comment ?? null, rated_at: rating.at };
    const full = { ...base, kind: rating.kind ?? 'talk', client_id: rating.clientId ?? null, email: rating.email ?? null };
    let { error } = await supabase.from('ratings').upsert(full, { onConflict: 'session_id' });
    // Before the analytics migration has run, the extra columns don't exist yet.
    if (error && /column/i.test(error.message)) ({ error } = await supabase.from('ratings').upsert(base, { onConflict: 'session_id' }));
    if (error) throw new Error(`Supabase: ${error.message}`);
    return;
  }
  await mkdir(dirname(FILE), { recursive: true });
  await appendFile(FILE, `${JSON.stringify(rating)}\n`);
}

export async function readRatings(): Promise<Rating[]> {
  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('ratings')
      .select('*')
      .order('rated_at', { ascending: false })
      .limit(SUMMARY_LIMIT);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data ?? []).map((row) => ({
      sessionId: row.session_id,
      score: row.score,
      comment: row.comment ?? undefined,
      at: row.rated_at,
      kind: row.kind ?? 'talk',
      clientId: row.client_id ?? undefined,
      email: row.email ?? undefined,
    }));
  }

  let raw = '';
  try {
    raw = await readFile(FILE, 'utf8');
  } catch {
    return [];
  }
  // The latest rating for a session replaces earlier ones (people may change their score).
  const bySession = new Map<string, Rating>();
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const rating = JSON.parse(line) as Rating;
      const previous = bySession.get(rating.sessionId);
      bySession.set(rating.sessionId, { ...rating, kind: rating.kind ?? previous?.kind ?? 'talk', clientId: rating.clientId ?? previous?.clientId, email: rating.email ?? previous?.email });
    } catch { /* skip a damaged line */ }
  }
  return [...bySession.values()];
}

export async function ratingSummary() {
  const ratings = await readRatings();
  const count = ratings.length;
  const average = count ? ratings.reduce((sum, r) => sum + r.score, 0) / count : null;
  const distribution = [1, 2, 3, 4, 5].map((score) => ratings.filter((r) => r.score === score).length);
  const recentComments = ratings
    .filter((r) => r.comment)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 8)
    .map(({ score, comment, at }) => ({ score, comment: comment!, at }));
  return { count, average, distribution, recentComments };
}
