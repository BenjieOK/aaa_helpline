import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

/**
 * Signed, stateless tokens tied to one voice session.
 * - The session ticket lets the browser ask for one session email (stops this
 *   server being used to send mail to arbitrary addresses).
 * - The rating token goes in that email so the person can rate the session.
 */

const TICKET_TTL_MS = 3 * 60 * 60_000;

function sign(purpose: string, payload: string, secret: string): string {
  return createHmac('sha256', secret).update(`${purpose}:${payload}`).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function newSessionTicket(secret: string, now = Date.now()): { sessionId: string; ticket: string } {
  const sessionId = randomUUID();
  const payload = `${sessionId}.${now + TICKET_TTL_MS}`;
  return { sessionId, ticket: `${payload}.${sign('session', payload, secret)}` };
}

export function readSessionTicket(ticket: unknown, secret: string, now = Date.now()): string | null {
  if (typeof ticket !== 'string' || ticket.length > 200) return null;
  const [sessionId, expires, signature, extra] = ticket.split('.');
  if (!sessionId || !expires || !signature || extra !== undefined) return null;
  if (!/^\d+$/.test(expires) || Number(expires) < now) return null;
  return safeEqual(signature, sign('session', `${sessionId}.${expires}`, secret)) ? sessionId : null;
}

export function ratingToken(sessionId: string, secret: string): string {
  return `${sessionId}.${sign('rate', sessionId, secret)}`;
}

export function readRatingToken(token: unknown, secret: string): string | null {
  if (typeof token !== 'string' || token.length > 200) return null;
  const [sessionId, signature, extra] = token.split('.');
  if (!sessionId || !signature || extra !== undefined) return null;
  return safeEqual(signature, sign('rate', sessionId, secret)) ? sessionId : null;
}

// The one-email-per-session check lives in db.ts (Supabase when configured, memory otherwise).

/**
 * Waitlist token: proves the holder joined with this email. Returned when
 * someone joins (so they can add details from the same screen) and put in the
 * confirmation email's "leave the waitlist" link. It does not expire, so the
 * unsubscribe link keeps working.
 */
export function waitlistToken(email: string, secret: string): string {
  const id = Buffer.from(email.toLowerCase()).toString('base64url');
  return `${id}.${sign('waitlist', id, secret)}`;
}

export function readWaitlistToken(token: unknown, secret: string): string | null {
  if (typeof token !== 'string' || token.length > 600) return null;
  const [id, signature, extra] = token.split('.');
  if (!id || !signature || extra !== undefined) return null;
  if (!safeEqual(signature, sign('waitlist', id, secret))) return null;
  return Buffer.from(id, 'base64url').toString('utf8');
}
