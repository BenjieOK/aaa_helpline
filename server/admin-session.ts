/**
 * Care Console (admin) sign-in: password check and a signed, expiring cookie.
 *
 * The cookie value is "<expiry>.<HMAC-SHA256(expiry, SESSION_SECRET)>", so the
 * server needs no session store. Requires ADMIN_PASSWORD (12+ characters) and
 * SESSION_SECRET (32+ characters).
 */
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

const COOKIE_NAME = 'mindful_admin';
const SESSION_TTL_SECONDS = 8 * 60 * 60;

/** Admin sign-in is enabled only when both secrets are set and long enough. */
export function isAdminConfigured(): boolean {
  return Boolean(
    process.env.ADMIN_PASSWORD
    && process.env.ADMIN_PASSWORD.length >= 12
    && process.env.SESSION_SECRET
    && process.env.SESSION_SECRET.length >= 32,
  );
}

function sign(expiresAt: string, secret: string): string {
  return createHmac('sha256', secret).update(expiresAt).digest('hex');
}

/** Constant-time password comparison (hashes first so lengths don't leak). */
export function verifyPassword(provided: unknown): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || typeof provided !== 'string') return false;
  const expectedHash = createHash('sha256').update(expected).digest();
  const providedHash = createHash('sha256').update(provided).digest();
  return timingSafeEqual(expectedHash, providedHash);
}

/** New cookie value valid for SESSION_TTL_SECONDS. */
export function createAdminCookie(secret: string, now = Date.now()): string {
  const expiresAt = String(Math.floor(now / 1000) + SESSION_TTL_SECONDS);
  return `${expiresAt}.${sign(expiresAt, secret)}`;
}

/** Checks format, expiry and signature of a cookie value. */
export function isValidAdminCookie(value: string | undefined, secret: string, now = Date.now()): boolean {
  if (!value) return false;
  const [expiresAt, signature, extra] = value.split('.');
  if (
    !expiresAt
    || !signature
    || extra !== undefined
    || !/^\d+$/.test(expiresAt)
    || !/^[a-f\d]{64}$/i.test(signature)
  ) return false;

  const expiry = Number(expiresAt);
  const currentTime = Math.floor(now / 1000);
  if (!Number.isSafeInteger(expiry) || expiry <= currentTime) return false;

  const expected = Buffer.from(sign(expiresAt, secret), 'hex');
  const actual = Buffer.from(signature, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Reads our cookie from the raw Cookie header. */
export function getAdminCookie(requestCookie: string | undefined): string | undefined {
  const prefix = `${COOKIE_NAME}=`;
  return requestCookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix))?.slice(prefix.length);
}

/** Set-Cookie header: HttpOnly, SameSite=Strict, Secure in production. */
export function adminCookieHeader(value: string, secure: boolean): string {
  return `${COOKIE_NAME}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_SECONDS}${secure ? '; Secure' : ''}`;
}

export function clearAdminCookieHeader(secure: boolean): string {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure ? '; Secure' : ''}`;
}
