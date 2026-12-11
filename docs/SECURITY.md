# Security

Security review of the AnyAdvice Helpline and Care Console, 10 December 2026. It covers the code in this repository, its configuration on Render and Supabase, and the accounts around it. It is not a substitute for an independent penetration test, which should happen before real clinical use.

## What we protect, and from whom

| Asset | Why it matters |
| --- | --- |
| The Care Console (secret `ADMIN_PATH`; `/admin` locally) | It shows emails, phone numbers, usage history, ratings, survey notes and professional applications, and it can change how Ayuda behaves. Whoever gets in sees personal data about people in distress. |
| Professional applications | Names, contact details and registration numbers. The approval decides who may counsel vulnerable people, so a fake approval is a safeguarding risk, not just a data one. |
| Secrets | The Gemini and NVIDIA (`NIM_API_KEY`) keys (cost money; server only), the Supabase secret key (bypasses Row Level Security), Mailtrap (sends as us), `SESSION_SECRET` (signs cookies and links). |
| The people using Ayuda | Conversations are never stored, but the service must not be turned against them: no injected scripts, no fake emails from us, no framing of our pages. |

Likely attackers: password guessers and bots against `/admin`; spammers against the public forms; someone who finds a leaked key in git or a chat; a person who applies as a professional with false details; a malicious site trying to act with a signed-in admin's browser (CSRF); and the plain accident of a misconfigured database table.

## Findings

Severity is what would happen if exploited, in this service's context.

| # | Finding | Severity | Status |
| --- | --- | --- | --- |
| 1 | The Care Console was protected by one password only. A phished or reused password gave full access. | High | **Fixed in code, needs one setting.** Two-step sign-in (RFC 6238 codes from any authenticator app, each code usable once). Turn it on with `npm run admin:2fa` and `ADMIN_TOTP_SECRET`. |
| 2 | No security headers: no Content-Security-Policy, framing allowed, no HSTS. Any injected script could run, and the console could be framed for clickjacking. | High | **Fixed.** Strict CSP (scripts only from this site, one hashed inline script, MediaPipe from jsDelivr), `frame-ancestors 'none'` and `X-Frame-Options: DENY`, HSTS, `nosniff`, a strict referrer policy, camera and microphone for this site only, and cross-origin isolation headers. The microphone worklet is now a file so no `blob:` scripts are needed. |
| 3 | Signing out only deleted the cookie in the browser; a copied cookie still worked for 8 hours. Changing the password didn't sign anyone out. | Medium | **Fixed.** Sign-out ends the session on the server. Cookies are signed with a key derived from `SESSION_SECRET`, the password and the two-step key, so changing either signs everyone out. Cookie is `__Host-`, `HttpOnly`, `Secure`, `SameSite=Strict`. |
| 4 | Cross-site request forgery relied on `SameSite` alone. | Medium | **Fixed.** Writes to `/api` from another site are refused (`Origin` and `Sec-Fetch-Site` checks), and console writes must be JSON, which a plain HTML form can't send. |
| 5 | No record of who did what in the console. | Medium | **Fixed.** An append-only audit log (sign-ins and failures, sign-outs, exports, settings, launch date, waitlist removals, every application decision). In Supabase a trigger blocks edits and only allows deleting entries older than two years. IP addresses are shortened. Visible under **Security**. |
| 6 | `/api/health` told anyone which services were configured and whether the database worked. | Low | **Fixed.** It answers `{"ok":true}` only; status is in the console. |
| 7 | CSV exports could carry spreadsheet formulas (`=`, `+`, `-`, `@`, tab, return) typed into a form. | Low | **Fixed** for all exports. |
| 8 | Saving AI settings could echo internal error text to the browser. | Low | **Fixed.** A generic message; details stay in the server log. |
| 9 | New Supabase tables could become readable through the public API by default grants. | Medium | **Fixed** in `20261210000000_professionals_and_security.sql`: default privileges for `anon` and `authenticated` are revoked, and the new tables have RLS on with no policies (server only). |
| 10 | Found while testing: the new JSON-only rule also blocked the console's own sign-out. | Medium | **Fixed** and covered by a test. |
| 11 | The professional application form could be used to find out whether someone had applied. | Low | **Prevented.** A second application from the same email gets the same reply; one open application per email is enforced by the database. |
| 12 | A real Web Push (VAPID) private key was committed in `.env.example` (since "setup data storage"), with a personal email in a comment. Anyone with the key and a subscription address could send notifications as us. | Medium | **Removed from the file (11 Dec 2026); still in git history.** Generate a new pair (`npx web-push generate-vapid-keys`) and set it only on the host and in `.env`. Existing push subscriptions then need reminders turned off and on again. |
| 13 | Email and WhatsApp reminders could be used to send messages to strangers. | Medium | **Prevented.** Double opt-in: a signed Confirm link (3 days) or a 6-digit WhatsApp code (15 min, 5 tries, kept only as an HMAC bound to the number); at most 3 emails or codes to one address a day; IP rate limits. Confirm and Stop pages act only on a button press, so link scanners can't. Stop links are signed. |

Checked and fine: dependencies (`npm audit`: 0 known vulnerabilities, production and development); git history (no `.env` committed; but see finding 12 about `.env.example`); rate limits on every public endpoint; the Gemini key never reaches the browser (sessions get a single-use token that expires); rating and waitlist links are signed; the Supabase secret key is server-only; private mood notes never leave the device; conversations are not stored.

## Still open, in order

1. **Turn on two-step sign-in** for the console (`ADMIN_TOTP_SECRET`) and use a 16+ character `ADMIN_PASSWORD`. The Security page shows *Action needed* until then. Set a secret `ADMIN_PATH`, and put Cloudflare Access in front of it (README → *Protect the Care Console*).
2. **Two-step sign-in on every account around the app:** GitHub, Render, Supabase, the Google account that owns the Gemini key, Mailtrap, the domain registrar and the email inboxes that can reset them. Most breaches start here, not in the code. Include the WhatsApp number used for reminders (two-step verification in WhatsApp) and the WAHA server.
3. **Verify professionals properly.** The software only enforces that the checks are ticked. Someone must actually look up the register, see the ID on the interview and take up references. Write that down as a procedure (see [TODO.md](TODO.md)).
4. **One shared console password.** Everyone uses the same login, so the audit log can't say *which* person approved someone. Before more than two or three people review applications, move to personal accounts (for example Supabase Auth with an allow-list) with roles: reviewer, admin.
5. **Spending caps.** Set a budget alert and quota on the Gemini key. Voice sessions are rate-limited per connection, but a determined abuser with many IPs can still cost money.
6. **GitHub:** secret scanning with push protection, Dependabot alerts, and branch protection on `master`. Replace the personal email in `.env.example` with a placeholder if the repository is public.
7. **Email authentication:** SPF, DKIM and DMARC for the sending domain, so nobody can send convincing mail as AnyAdvice.
8. **Bots on the public forms.** Rate limits and a hidden honeypot field are in place. If spam appears, add Cloudflare Turnstile to `/waitlist` and `/join-as-a-professional`, or put the site behind Cloudflare.
9. **State held in memory.** Rate limits, sign-out revocation, the used-code lists (two-step and WhatsApp codes) and the per-address reminder limit live in the server's memory: a restart forgets them (a signed-out cookie could work again until its 8 hours run out), and they aren't shared if you run more than one instance. Fine on one Render instance; move them to Supabase or Redis before scaling.
10. **Free tiers.** Render free has no persistent disk and Supabase free has no point-in-time backups. Export CSVs regularly until you're on paid plans.
11. **Styles allow `'unsafe-inline'`** in the CSP (React sets some inline styles). Low risk because scripts are locked down.
12. **Before real clinical use:** an independent penetration test, a data protection impact assessment, and registration with Ghana's Data Protection Commission.

## Runbooks

**Turn on two-step sign-in**

1. Run `npm run admin:2fa`. It prints a key and a setup link.
2. Add it to an authenticator app (Google Authenticator, 1Password, Authy…) by typing the key or opening the link on your phone.
3. Put the key in Render → the service → **Environment** as `ADMIN_TOTP_SECRET`, then redeploy. Everyone is signed out.
4. Sign in to the console (your `ADMIN_PATH`): you're asked for the 6-digit code. Keep the key in your password manager so a second person can be set up, or you can recover if the phone is lost.

**Change the console password:** set a new `ADMIN_PASSWORD` on Render and redeploy. All sessions end.

**A key leaked** (in git, a chat, a screenshot): rotate it at the provider first (Google AI Studio, Supabase → API keys, Mailtrap, or generate a new `SESSION_SECRET` on Render), update Render, redeploy, then remove it from wherever it leaked. A key that reached a public GitHub repository is compromised even if the commit is deleted.

**You think someone got into the console:**

1. Change `ADMIN_PASSWORD` and `ADMIN_TOTP_SECRET`, and redeploy. Everyone is signed out.
2. Read **Security → Audit log** for exports, decisions and settings changes you didn't make.
3. Check the AI settings and the launch date, and reopen any application decision you don't recognise.
4. If personal data was exported, follow the breach steps in [SAFEGUARDING.md](SAFEGUARDING.md) (the Data Protection Commission and the people affected).

**Many failed sign-ins** (shown on the Security page): the limiter already allows only 5 tries per 15 minutes per connection. If it continues, make sure two-step sign-in is on and put the console behind Cloudflare Access, or change `ADMIN_PATH` if you think the address leaked.
