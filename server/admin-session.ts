/**
 * Care Console (admin) sign-in: password (and an optional authenticator code),
 * then a signed, expiring cookie.
 *
 * The cookie value is "<expiry>.<session id>.<HMAC-SHA256>". The signing key
 * is derived from SESSION_SECRET *and* the admin password (and 2FA secret), so
 * changing ADMIN_PASSWORD signs everyone out at once. Signing out revokes that
 * session id on this server until it would have expired anyway.
 *
 * Requires ADMIN_PASSWORD (12+ characters) and SESSION_SECRET (32+ characters).
 * In production the cookie is `__Host-` prefixed: Secure, host-only, Path=/.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const COOKIE_NAME = 'aaa_admin';
const SECURE_COOKIE_NAME = `__Host-${COOKIE_NAME}`;
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

/** Admin sign-in is enabled only when both secrets are set and long enough. */
export function isAdminConfigured(): boolean {
  return Boolean(
    process.env.ADMIN_PASSWORD
    && process.env.ADMIN_PASSWORD.length >= 12
    && process.env.SESSION_SECRET
    && process.env.SESSION_SECRET.length >= 32,
  );
}

/** A key that changes whenever the password or 2FA secret changes, so old cookies stop working. */
function signingKey(secret: string): Buffer {
  const fingerprint = createHash('sha256')
    .update(`${process.env.ADMIN_PASSWORD ?? ''}\u0000${process.env.ADMIN_TOTP_SECRET ?? ''}`)
    .digest('hex');
  return createHmac('sha256', secret).update(`admin-session:${fingerprint}`).digest();
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', signingKey(secret)).update(payload).digest('hex');
}

/** Constant-time password comparison (hashes first so lengths don't leak). */
export function verifyPassword(provided: unknown): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || typeof provided !== 'string' || provided.length > 1024) return false;
  const expectedHash = createHash('sha256').update(expected).digest();
  const providedHash = createHash('sha256').update(provided).digest();
  return timingSafeEqual(expectedHash, providedHash);
}

/** New cookie value valid for SESSION_TTL_SECONDS. */
export function createAdminCookie(secret: string, now = Date.now()): string {
  const expiresAt = String(Math.floor(now / 1000) + SESSION_TTL_SECONDS);
  const sessionId = randomBytes(12).toString('hex');
  const payload = `${expiresAt}.${sessionId}`;
  return `${payload}.${sign(payload, secret)}`;
}

/** Session ids signed out on this server, with when they would expire. */
const revoked = new Map<string, number>();

/** The parts of a well-formed cookie, or null. Doesn't check the signature. */
function parse(value: string | undefined) {
  if (!value || value.length > 200) return null;
  const [expiresAt, sessionId, signature, extra] = value.split('.');
  if (
    !expiresAt || !sessionId || !signature || extra !== undefined
    || !/^\d{1,12}$/.test(expiresAt) || !/^[a-f\d]{24}$/.test(sessionId) || !/^[a-f\d]{64}$/.test(signature)
  ) return null;
  return { expiresAt, sessionId, signature, expiry: Number(expiresAt) };
}

/** Checks format, expiry, signature and sign-out of a cookie value. */
export function isValidAdminCookie(value: string | undefined, secret: string, now = Date.now()): boolean {
  const parts = parse(value);
  if (!parts) return false;
  const currentTime = Math.floor(now / 1000);
  if (!Number.isSafeInteger(parts.expiry) || parts.expiry <= currentTime || parts.expiry > currentTime + SESSION_TTL_SECONDS) return false;
  const expected = Buffer.from(sign(`${parts.expiresAt}.${parts.sessionId}`, secret), 'hex');
  const actual = Buffer.from(parts.signature, 'hex');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return false;
  return !revoked.has(parts.sessionId);
}

/** Signs a session out on this server (the cookie is also cleared in the browser). */
export function revokeAdminCookie(value: string | undefined, now = Date.now()): void {
  const parts = parse(value);
  if (!parts) return;
  const currentTime = Math.floor(now / 1000);
  for (const [id, expiry] of revoked) if (expiry <= currentTime) revoked.delete(id);
  revoked.set(parts.sessionId, parts.expiry);
}

/** Reads our cookie from the raw Cookie header (either name, so dev and production both work). */
export function getAdminCookie(requestCookie: string | undefined): string | undefined {
  const parts = requestCookie?.split(';').map((part) => part.trim()) ?? [];
  for (const name of [SECURE_COOKIE_NAME, COOKIE_NAME]) {
    const found = parts.find((part) => part.startsWith(`${name}=`));
    if (found) return found.slice(name.length + 1);
  }
  return undefined;
}

/** Set-Cookie header: HttpOnly, SameSite=Strict, and `__Host-` + Secure in production. */
export function adminCookieHeader(value: string, secure: boolean): string {
  return `${secure ? SECURE_COOKIE_NAME : COOKIE_NAME}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_SECONDS}${secure ? '; Secure' : ''}`;
}

export function clearAdminCookieHeader(secure: boolean): string {
  return `${secure ? SECURE_COOKIE_NAME : COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure ? '; Secure' : ''}`;
}
