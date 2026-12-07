import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { db } from './db.js';

/**
 * Session ratings: anonymous (a random session id, a score and an optional comment).
 * Stored in the Supabase `ratings` table when Supabase is configured (one row per
 * session; a new score replaces the old one). Otherwise JSON lines on local disk,
 * which is lost when a Cloud Run instance restarts.
 */
export type Rating = { sessionId: string; score: number; comment?: string; at: string };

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
    const { error } = await supabase.from('ratings').upsert({
      session_id: rating.sessionId,
      score: rating.score,
      comment: rating.comment ?? null,
      rated_at: rating.at,
    }, { onConflict: 'session_id' });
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
      .select('session_id, score, comment, rated_at')
      .order('rated_at', { ascending: false })
      .limit(SUMMARY_LIMIT);
    if (error) throw new Error(`Supabase: ${error.message}`);
    return (data ?? []).map((row) => ({ sessionId: row.session_id, score: row.score, comment: row.comment ?? undefined, at: row.rated_at }));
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
      bySession.set(rating.sessionId, rating);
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
