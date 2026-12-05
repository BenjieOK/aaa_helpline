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

/** Each session may send one email. In memory: fine for one instance; use a shared store when scaling out. */
const used = new Map<string, number>();
export function claimSessionEmail(sessionId: string, now = Date.now()): boolean {
  for (const [id, at] of used) if (now - at > TICKET_TTL_MS) used.delete(id);
  if (used.has(sessionId)) return false;
  used.set(sessionId, now);
  return true;
}
