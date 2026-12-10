/**
 * Sets up two-step sign-in for the Care Console.
 *
 *   npm run admin:2fa
 *
 * Prints a new secret. Add it to your authenticator app (Google Authenticator,
 * Microsoft Authenticator, 1Password, Authy...), then set ADMIN_TOTP_SECRET to
 * the same value on the server (Render → Environment) and restart. Sign-in
 * then asks for the 6-digit code as well as the password. Changing or removing
 * the secret signs everyone out.
 *
 * Keep the secret private: anyone with it (and the password) can sign in.
 */
import { newTotpSecret, totpUri } from '../server/totp.js';

const secret = newTotpSecret();
console.log(`
Two-step sign-in for the Care Console
─────────────────────────────────────
1. In your authenticator app, add an account by "setup key" (or "enter code manually"):

     Account:  AnyAdvice Care Console
     Key:      ${secret.match(/.{1,4}/g)!.join(' ')}
     Type:     Time-based

   Or open this link on the phone with the app (some apps accept it pasted):
     ${totpUri(secret)}

2. On the server, set:  ADMIN_TOTP_SECRET=${secret}
   (Render: your service → Environment → Add, then Save; it restarts.)

3. Sign in at /admin with the password and the 6-digit code from the app.

Store the key in your password manager too, in case you lose your phone.
`);
