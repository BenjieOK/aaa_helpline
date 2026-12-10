/** Tests: admin cookie signing, expiry, tampering, sign-out and password changes. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { adminCookieHeader, createAdminCookie, getAdminCookie, isValidAdminCookie, revokeAdminCookie } from './admin-session.js';

const secret = 'a-long-test-secret-that-is-at-least-thirty-two-characters';

test('admin cookies are signed, expire, and reject tampering', () => {
  const now = 1_800_000_000_000;
  const cookie = createAdminCookie(secret, now);

  assert.equal(isValidAdminCookie(cookie, secret, now), true);
  assert.equal(isValidAdminCookie(cookie, 'a-different-secret-that-is-long-enough', now), false);
  assert.equal(isValidAdminCookie(`${cookie}x`, secret, now), false);
  assert.equal(isValidAdminCookie(cookie.replace(/^\d+/, (n) => String(Number(n) + 60)), secret, now), false, 'a longer expiry breaks the signature');
  assert.equal(isValidAdminCookie(cookie, secret, now + 8 * 60 * 60 * 1000 + 1000), false);
});

test('signing out revokes that session, and changing the password signs everyone out', () => {
  const now = Date.now();
  const a = createAdminCookie(secret, now);
  const b = createAdminCookie(secret, now);
  revokeAdminCookie(a, now);
  assert.equal(isValidAdminCookie(a, secret, now), false);
  assert.equal(isValidAdminCookie(b, secret, now), true, 'other sessions keep working');

  const before = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = 'a-brand-new-admin-password';
  assert.equal(isValidAdminCookie(b, secret, now), false);
  process.env.ADMIN_PASSWORD = before;
  if (before === undefined) delete process.env.ADMIN_PASSWORD;
  assert.equal(isValidAdminCookie(b, secret, now), true);
});

test('admin cookie parser reads the __Host- cookie in production and the plain one in development', () => {
  assert.equal(getAdminCookie('theme=dark; aaa_admin=123.abc; lang=en'), '123.abc');
  assert.equal(getAdminCookie('__Host-aaa_admin=456.def'), '456.def');
  assert.equal(getAdminCookie(undefined), undefined);
  const header = adminCookieHeader('v', true);
  assert.match(header, /^__Host-aaa_admin=v; HttpOnly; SameSite=Strict; Path=\/; Max-Age=\d+; Secure$/);
  assert.doesNotMatch(adminCookieHeader('v', false), /Secure|__Host-/);
});
