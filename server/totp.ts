/**
 * Time-based one-time codes (RFC 6238, as used by Google Authenticator,
 * Microsoft Authenticator, 1Password and Authy) for the Care Console.
 *
 * Optional: set ADMIN_TOTP_SECRET (base32, from `npm run admin:2fa`) and the
 * sign-in asks for the 6-digit code as well as the password.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** Decodes base32 (spaces, dashes and padding ignored). Null when it isn't base32. */
export function base32Decode(text: string): Buffer | null {
  const clean = text.toUpperCase().replace(/[\s=-]/g, '');
  if (!clean || /[^A-Z2-7]/.test(clean)) return null;
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    value = (value << 5) | ALPHABET.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new random secret (160 bits), base32. */
export const newTotpSecret = () => base32Encode(randomBytes(20));

/** The 6-digit code for one 30-second step. */
export function totpAt(secret: Buffer, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hash = createHmac('sha1', secret).update(message).digest();
  const offset = hash[hash.length - 1] & 15;
  const code = (hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

/** The secret from the environment, or null when 2FA is off. */
export function adminTotpSecret(): Buffer | null {
  const raw = process.env.ADMIN_TOTP_SECRET?.trim();
  if (!raw) return null;
  const secret = base32Decode(raw);
  return secret && secret.length >= 10 ? secret : null;
}

export const isTotpEnabled = () => adminTotpSecret() !== null;

let lastUsedCounter = -1;

/**
 * Checks a code against the current step and one either side (for clock
 * drift). A code can only be used once, so a code seen over someone's shoulder
 * can't be replayed. Returns false when 2FA is off.
 */
export function verifyTotp(code: unknown, now = Date.now(), secret = adminTotpSecret()): boolean {
  if (!secret || typeof code !== 'string') return false;
  const digits = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(digits)) return false;
  const current = Math.floor(now / 1000 / STEP_SECONDS);
  for (const counter of [current - 1, current, current + 1]) {
    if (counter <= lastUsedCounter) continue;
    const expected = Buffer.from(totpAt(secret, counter));
    if (timingSafeEqual(expected, Buffer.from(digits))) {
      lastUsedCounter = counter;
      return true;
    }
  }
  return false;
}

/** For tests: forget which codes were used. */
export const resetTotpReplay = () => { lastUsedCounter = -1; };

/** The link an authenticator app reads from a QR code. */
export function totpUri(secret: string, account = 'Care Console', issuer = 'AnyAdvice Helpline'): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
}
