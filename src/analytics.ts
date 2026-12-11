/**
 * Usage records and feedback sent to the server for the Care Console.
 *
 * - clientId: a random id for this browser, so visits can be counted without
 *   knowing who someone is.
 * - rememberEmail / knownEmail: the email the person gave us themselves (for a
 *   session email or check-in backup). Later records carry it, so their
 *   sessions can be seen together. Explained in the safeguarding policy.
 * - trackActivity: session metadata only (when, how long, topic, mood level).
 *   Never what was said, and never private notes.
 * - sendFeedback: a 1–5 rating and optional review.
 */
import type { SessionSummary } from './useLiveCall';

const CLIENT_KEY = 'aaa-client-id';
const EMAIL_KEY = 'aaa-email';

const randomId = () => crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export function clientId(): string {
  try {
    let id = localStorage.getItem(CLIENT_KEY);
    if (!id || !/^[\w-]{8,64}$/.test(id)) {
      id = randomId();
      localStorage.setItem(CLIENT_KEY, id);
    }
    return id;
  } catch {
    return 'no-storage-client';
  }
}

export function rememberEmail(email: string | null | undefined): void {
  if (!email) return;
  try { localStorage.setItem(EMAIL_KEY, email.trim().toLowerCase()); } catch { /* private mode */ }
}

export function knownEmail(): string | undefined {
  try { return localStorage.getItem(EMAIL_KEY) ?? undefined; } catch { return undefined; }
}

export const newActivityId = randomId;

export type ActivityPayload =
  | { kind: 'talk'; id: string; ticket?: string | null; startedAt: number; durationSec: number; topic?: string; turns: number; counsellors: number; camera: boolean; risk?: string | null }
  | { kind: 'chat'; id: string; startedAt: number; durationSec: number; turns: number; risk?: string | null }
  | { kind: 'mood'; id: string; startedAt: number; durationSec: number; moodValue: number; moodKind: string; triggers: string[]; place?: string; feelings: number; face?: string };

/** The record for a finished voice session (from useLiveCall's summary). */
export function talkActivity(summary: SessionSummary, camera: boolean): ActivityPayload {
  return {
    kind: 'talk',
    id: summary.id,
    ticket: summary.ticket,
    startedAt: summary.startedAt,
    durationSec: summary.durationSec,
    topic: summary.topic,
    turns: summary.transcript.length,
    counsellors: summary.counsellors.length,
    camera,
    risk: summary.risk,
  };
}

/** Fire and forget: analytics must never get in the way of the person. */
export function trackActivity(payload: ActivityPayload): void {
  const body = JSON.stringify({ ...payload, risk: 'risk' in payload ? payload.risk ?? undefined : undefined, clientId: clientId(), email: knownEmail() });
  void fetch('/api/activity', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => undefined);
}

export type FeedbackKind = 'talk' | 'chat' | 'mood';

/**
 * someoneElse: a different person on a shared device. Their rating is sent
 * without this device's id or saved email, so it isn't counted as the device
 * owner's in the Care Console.
 */
export async function sendFeedback(input: { kind: FeedbackKind; id: string; ticket?: string | null; score: number; comment?: string; someoneElse?: boolean }): Promise<void> {
  const { someoneElse, ...rating } = input;
  const response = await fetch('/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...rating,
      comment: rating.comment?.trim() || undefined,
      clientId: someoneElse ? undefined : clientId(),
      email: someoneElse ? undefined : knownEmail(),
    }),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(result.error || 'Your feedback could not be sent.');
  }
}
