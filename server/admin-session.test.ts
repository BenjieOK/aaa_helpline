/** Tests: admin cookie signing, expiry and tampering. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAdminCookie, getAdminCookie, isValidAdminCookie } from './admin-session.js';

test('admin cookies are signed, expire, and reject tampering', () => {
  const secret = 'a-long-test-secret-that-is-at-least-thirty-two-characters';
  const now = 1_800_000_000_000;
  const cookie = createAdminCookie(secret, now);

  assert.equal(isValidAdminCookie(cookie, secret, now), true);
  assert.equal(isValidAdminCookie(cookie, 'a-different-secret-that-is-long-enough', now), false);
  assert.equal(isValidAdminCookie(`${cookie}x`, secret, now), false);
  assert.equal(isValidAdminCookie(cookie, secret, now + 8 * 60 * 60 * 1000 + 1000), false);
});

test('admin cookie parser selects the signed session value', () => {
  assert.equal(getAdminCookie('theme=dark; mindful_admin=123.abc; lang=en'), '123.abc');
  assert.equal(getAdminCookie(undefined), undefined);
});
