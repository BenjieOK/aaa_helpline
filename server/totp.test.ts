/** Tests: authenticator codes (RFC 6238 test vector), drift window and no replay. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { base32Decode, base32Encode, resetTotpReplay, totpAt, totpUri, verifyTotp } from './totp.js';

test('codes match the RFC 6238 SHA-1 test vectors', () => {
  const secret = Buffer.from('12345678901234567890');
  assert.equal(totpAt(secret, Math.floor(59 / 30)), '287082');
  assert.equal(totpAt(secret, Math.floor(1111111109 / 30)), '081804');
  assert.equal(totpAt(secret, Math.floor(1234567890 / 30)), '005924');
  assert.equal(base32Decode(base32Encode(secret))?.toString(), '12345678901234567890');
});

test('a code works once, within one step of drift, and not when 2FA is off', () => {
  resetTotpReplay();
  const secret = Buffer.from('12345678901234567890');
  const now = 1_800_000_000_000;
  const step = Math.floor(now / 30_000);
  assert.equal(verifyTotp(totpAt(secret, step - 1), now, secret), true, 'previous step is accepted');
  assert.equal(verifyTotp(totpAt(secret, step - 1), now, secret), false, 'but only once');
  assert.equal(verifyTotp(totpAt(secret, step), now, secret), true);
  assert.equal(verifyTotp(totpAt(secret, step + 3), now, secret), false, 'too far ahead');
  assert.equal(verifyTotp('12345', now, secret), false);
  assert.equal(verifyTotp(totpAt(secret, step + 1), now, null), false);
  assert.match(totpUri('ABC'), /^otpauth:\/\/totp\/.+secret=ABC/);
});
