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

/**
 * Signed JSON tokens for email and WhatsApp reminders (stateless: nothing is
 * stored until the person confirms).
 * - 'contact-confirm': the Confirm link in the email, with the choices made. Expires.
 * - 'contact-code': returned to the browser after a WhatsApp code is sent. Holds
 *   an HMAC of the code, never the code itself. Expires.
 * - 'contact-stop': the Stop link in every reminder. Does not expire.
 */
export type SignedPurpose = 'contact-confirm' | 'contact-code' | 'contact-stop';

export function signedToken(purpose: SignedPurpose, data: Record<string, unknown>, secret: string): string {
  const body = Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${body}.${sign(purpose, body, secret)}`;
}

/** The token's data if the signature is right and it hasn't expired (`exp`, ms). */
export function readSignedToken<T extends Record<string, unknown>>(purpose: SignedPurpose, token: unknown, secret: string, now = Date.now()): T | null {
  if (typeof token !== 'string' || token.length > 1200) return null;
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined) return null;
  if (!safeEqual(signature, sign(purpose, body, secret))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T & { exp?: unknown };
    if (typeof data !== 'object' || data === null) return null;
    if (data.exp !== undefined && (typeof data.exp !== 'number' || data.exp < now)) return null;
    return data;
  } catch {
    return null;
  }
}

/** HMAC of a one-time code, bound to the number it was sent to. */
export const codeMac = (code: string, address: string, secret: string) => sign('contact-code-value', `${address}:${code}`, secret);
export const sameMac = safeEqual;
