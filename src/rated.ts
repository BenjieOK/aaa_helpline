/**
 * Remembers, on this device only, the last rating given for each kind of
 * experience, so the full rating card is shown until someone has rated and a
 * short "rate this one too?" line after that.
 */
import type { FeedbackKind } from './analytics';

export type LastRating = { score: number; at: string };

const key = (kind: FeedbackKind) => `aaa-rated-${kind === 'chat' ? 'talk' : kind}`;

/** A stored value back to a rating, or null when it is missing or not one we wrote. */
export function parseLastRating(raw: string | null): LastRating | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<LastRating>;
    const score = Number(value.score);
    if (!Number.isInteger(score) || score < 1 || score > 5) return null;
    if (typeof value.at !== 'string' || !Number.isFinite(Date.parse(value.at))) return null;
    return { score, at: value.at };
  } catch {
    return null;
  }
}

export function lastRating(kind: FeedbackKind): LastRating | null {
  try { return parseLastRating(localStorage.getItem(key(kind))); } catch { return null; }
}

export function rememberRating(kind: FeedbackKind, score: number, at = new Date()): void {
  try { localStorage.setItem(key(kind), JSON.stringify({ score, at: at.toISOString() })); } catch { /* private mode */ }
}
