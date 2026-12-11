# TODO and code review notes

Last full review: 8 December 2026. Security review: 10 December 2026 ([SECURITY.md](SECURITY.md)). `TODO(launch)` comments in the code point here.

## Fixed in this review

| Area | Problem | Fix |
| --- | --- | --- |
| Live captions | Captions got stuck on the first sentences. A CSS line clamp showed only the first two lines, and every chunk from the same speaker was joined onto one caption forever. | Turns now close when Gemini reports `turnComplete`, `interrupted` or `generationComplete`, or the person's speech is `finished`. Since 11 Dec 2026 the whole conversation shows in a **live transcript** area under the sphere that scrolls on its own (see `LiveFeed` in `src/VoicePage.tsx`). Logic moved to `src/liveText.ts` with tests. |
| Session email | The email field was small and cramped. | Redesigned: a large field with an icon, a transcript checkbox with the turn count, a full-width send button and privacy note. |
| Session email | Long transcripts failed: the server's 32 KB body limit applied to every route. | `/api/session/email` accepts up to 400 KB; everything else stays at 32 KB. |
| Session email | If sending failed, the session's one email was used up and could not be retried. | The claim is released when sending fails (`releaseSessionEmail`). |
| Session email | The transcript was sent to the server even when the box was unticked. | It is sent only when ticked. |
| Session email | The start time came from the browser unchecked. | Only a time in the past 6 hours is accepted. |
| Crisis detection | Missed "thinking of taking my own life", "cutting myself again", "better off without me", "how many paracetamol would it take", "took 20 tablets"; flagged "I don't want to hurt her feelings". | Patterns widened and narrowed; risk is now split into suicide, self-harm, harm to others, abuse and medical, each with its own fixed reply. |
| Ayuda | The prompt was short on practice guidance and did not mention protected titles. | New practice guide in `server/companion.ts` (see [AI-COMPANION.md](AI-COMPANION.md)), shared by voice and text. |
| Accessibility | Every sheet used the same `id="sheet-title"`, so stacked sheets had duplicate ids. | `Sheet` uses `useId`. |
| Mobile layout | The policy link in the consent box broke onto its own line; "Type instead" and "I understand, start" wrapped; sheets were narrow cards on phones; the session controls and footer were cramped at 360px. | The policy link is a real inline link; consent buttons stack full width on phones; sheets become full-width bottom sheets; controls and footer are tightened; a "Jump to a section" menu replaces the 15 section buttons in the policy. The Care Console was 566px wide on a 390px phone (a grid child sized itself to the scrolling tab row), so phones zoomed out; it now fits, and the People table drops "Last seen" into the name line. Long private notes no longer push mood history rows off screen. |
| Legal | No terms of use or safeguarding policy. | Public policy in `shared/policy.ts`, shown as a pop-up and at `/safeguarding`, accepted in the consent sheet; internal framework in [SAFEGUARDING.md](SAFEGUARDING.md). |

## Open: before launch

### Legal and safeguarding

- [ ] Lawyer qualified in Ghana reviews `shared/policy.ts` and `docs/SAFEGUARDING.md`.
- [ ] Clinician licensed by the Ghana Psychology Council reviews `server/companion.ts`, `server/safety.ts` and the red-team results.
- [ ] **NVIDIA.** Confirm NVIDIA's data terms for typed messages and review comments (the build.nvidia.com trial endpoints are meant for development); for launch, use a paid plan or a self-hosted NIM, and add NVIDIA to the data protection impact assessment. Policy 1.3 already names NVIDIA.
- [ ] **Switch the chat to NVIDIA** if you want it: the Care Console's saved setting still says Gemini for the text chat (Care Console → AI & voice → Text chat provider → NVIDIA NIM, or **Use server defaults**). The safety screen and review check run either way.
- [ ] **Local-language risk.** Neither the word list nor the NVIDIA screen reads Twi, Ga or Ewe reliably; collect phrasings with native speakers and test them.
- [ ] **Voice safety screen.** Voice transcripts use the word list only. Consider screening finished caption turns with the NVIDIA guard (it would send transcript text to NVIDIA; update the policy first).
- [ ] Fill in `LEGAL` in `shared/brand.ts`: registered company name, safeguarding email, effective date.
- [ ] Verify the DOVVSU national number, then add it to `CRISIS_LINES` and the abuse reply. It is named without a number for now.
- [ ] Name the Designated Safeguarding Lead, Clinical Safety Lead and Data Protection Supervisor.
- [ ] Register with the Data Protection Commission; complete a data protection impact assessment.
- [ ] Set up a monitored contact route on anyadvice.org for concerns and data requests.

### Moving to anyadvice.org (11 Dec 2026)

- [ ] **Old site's sign-ups.** Export the earlier anyadvice.org waitlist and survey answers and import them into Supabase `waitlist` before switching DNS, so nobody is lost.
- [ ] **Which company and law?** The old privacy and terms pages name *AnyAdviceApp Ltd, registered in England and Wales*, mention `anyadviceapp.com`, UK GDPR and the ICO, a minimum age of 16 and UK numbers (999, Samaritans). This app's policy says Ghana law, Act 843, 18+ and Ghana numbers, with the operator now *AnyAdviceApp Ltd* (`LEGAL` in `shared/brand.ts`). A lawyer should confirm the operator, governing law and age, and whether UK GDPR also applies.
- [ ] **WhatsApp link.** The old contact page links `wa.me/+2330205096044` (the `+` and the trunk `0` stop it working). This app uses `wa.me/233205096044` (+233 20 509 6044); check it's the right number.
- [ ] **A monitored safeguarding inbox.** Concerns and data requests currently go to `theanyadviceapp@gmail.com`. Set `LEGAL.safeguardingEmail` to a role address on the domain (e.g. safeguarding@anyadvice.org) once email on the domain is set up.
- [ ] **Care Console protection.** Set `ADMIN_PATH`, two-step sign-in, and Cloudflare Access (README → *Protect the Care Console*).

### Product

- [ ] **Directory is empty (11 Dec 2026).** The 18 sample profiles were removed (tests use `server/counsellors.fixture.ts`). Add approved, consenting professionals to `COUNSELLORS` in `shared/counsellors.ts`; ratings and reviews only from real clients. Ayuda's `find_counsellors` tool switches on by itself once the list has anyone.
- [ ] Consider loading the directory from approved applications in Supabase (with a "show my public profile" consent step), so adding a professional doesn't need a code change.
- [ ] Set the real app-store links in `shared/brand.ts`.
- [ ] **Text chat after a crisis reply** (`src/ChatPanel.tsx`): the chat stays paused for the rest of the visit. Decide with the clinical lead whether someone can resume after confirming they are safe, and what they see.
- [ ] **Type instead skips the consent sheet.** The chat footer links the policy, but a first-time user can chat without ticking the 18+ box. Consider showing the consent sheet before the first chat message too.
- [ ] Remember consent with the policy version, so people are asked again when the policy changes.
- [ ] Keyword checks in Twi, Ga, Ewe, Hausa and Pidgin, written with native speakers and a clinician.
- [ ] Consider checking Ayuda's own words (not just the person's) for unsafe content.
- [ ] Delete one-email-per-session records after 30 days.

### Check-in backup (on by default)

- [ ] **Supabase settings:** turn on **Allow anonymous sign-ins** and add `{{ .Token }}` to the **Change Email Address** template (see the README). Until then backup only starts when someone signs in with their email.
- [ ] **Lawyer to confirm** that backing up mood check-ins by default (with a clear notice and an off switch, instead of asking first) is acceptable for health-related data under Act 843, or whether an explicit opt-in is needed. The policy text (`shared/policy.ts`, data section) now describes it; bump the policy version when it's approved.
- [ ] Clean up abandoned anonymous backups: for example monthly, delete anonymous users (and, through the cascade, their check-ins) not seen for 12 months: `delete from auth.users where is_anonymous and coalesce(last_sign_in_at, created_at) < now() - interval '12 months';` (anonymous sessions refresh without a new sign-in, so check `auth.sessions.updated_at` first and keep users with a recent session).
- [ ] CAPTCHA (Cloudflare Turnstile) on anonymous sign-ins if bots start creating accounts.

### Analytics and data

- [ ] **Run the analytics migration** (`supabase/migrations/20261208000000_analytics.sql`) in Supabase. Until then, usage records and settings can't be saved there.
- [ ] Lawyer to confirm whether linking usage records to an email needs a separate opt-in (not just the policy), and the lawful basis under Act 843.
- [ ] Retention: delete or anonymise usage records after a set period (suggest 12 months) and remove emails after 24 months without activity.
- [ ] Emails in usage records are typed by the person and not verified. If that matters, link only verified emails (backup sign-in).
- [ ] Let people ask to see or delete their usage records from the app, not only by contacting us.

### App waitlist

- [ ] **Run the waitlist migration** (`supabase/migrations/20261209000000_waitlist.sql`) in Supabase. Until then, sign-ups go to a local file that Cloud Run deletes on restart.
- [ ] **One list, not two.** anyadvice.org has its own waitlist form (first and last name, email, phone, then a survey). Decide which list is the master. Options: point the site's **Join the Waitlist** buttons at `https://<helpline address>/waitlist?from=page`, or import the site's list into the `waitlist` table, or forward sign-ups to the site's Django backend (`POST /api/register` and `POST /api/survey` in the aaa-waitlist repo). The survey's choices now match the site's (counselling types, payment, GHS 100–500+ price, format and frequency, age, how they heard, notes), so the two lists' answers can be merged.
- [ ] **Launch date.** The helpline counts down to 14 February 2027 (change it in Care Console → Waitlist → **Launch date**). The anyadvice.org countdown (`static/script.js`, `LAUNCH_DATE`) still points at 11 September 2026, which has passed: update it to match.
- [ ] **Survey notes are free text.** People are asked not to include health details, but some will. Read them only for planning, and include them in any data request or deletion.
- [ ] The tap-through app demo (on `/waitlist` and behind **Preview the app** in the pop-up) uses an invented counsellor ("Counsellor A") with the photo from anyadvice.org's phone, and the five faces beside the count are the site's four avatar photos plus the app's welcome image (`public/waitlist/`). Confirm the photo licences cover this use, and check the demo's wording with a counsellor, and swap in real screens once the app exists (or keep the "demo" label).
- [x] **Starting count.** The list was cleared on 11 December 2026 and the public count now shows real numbers (`WAITLIST_COUNT_START` = 0). The first sign-up is #1.
- [ ] Lawyer to confirm the consent wording, whether double opt-in is needed, and how long to keep the list after launch (suggest: delete 6 months after launch unless the person signs up).
- [ ] Verify professionals' registration with the Ghana Psychology Council before onboarding; the waitlist answer is self-reported.
- [ ] When the app is in the stores, set `APP_STORE_URL` / `PLAY_STORE_URL` in `shared/brand.ts`; the waitlist prompts switch to store buttons. Then email the list (export CSV from the Care Console).

### Professional applications (`/join-as-a-professional`)

- [ ] **Run the migration** `supabase/migrations/20261210000000_professionals_and_security.sql` in Supabase (professional applications and the audit log). Until then they go to local files that are lost on restart.
- [ ] **Check the regulators list** in `shared/professionals.ts` (Ghana Psychology Council, Medical and Dental Council, Nursing and Midwifery Council) with the clinical lead, and how social workers and coaches should be verified. Coaches with no regulator skip the registration check.
- [ ] Write the reviewer's guide: how to look up each register, what the interview must cover (approach, boundaries, crisis handling), the references you need, and who signs off an approval.
- [ ] Agree the safeguarding agreement professionals sign, and keep the signed copy outside this app.
- [ ] Retention: delete declined applications after 6 months and others 6 months after the person leaves (suggested); **Delete** in the Care Console handles one-off requests.
- [ ] Approved professionals are not yet added to the app's directory automatically; for now copy them into the platform by hand.

### Security (see [SECURITY.md](SECURITY.md))

- [ ] Set `ADMIN_TOTP_SECRET` (`npm run admin:2fa`) and an `ADMIN_PASSWORD` of 16+ characters on Render.
- [ ] Turn on two-step sign-in for GitHub, Render, Supabase, Google (Gemini key), Mailtrap and the domain registrar.
- [ ] Set a budget alert and quota on the Gemini API key.
- [ ] Turn on GitHub secret scanning, push protection and Dependabot alerts.
- [ ] SPF, DKIM and DMARC for the sending domain.
- [x] Remove the VAPID key and personal email from `.env.example` (done 11 Dec 2026; they remain in git history).
- [ ] **Generate new VAPID keys** (`npx web-push generate-vapid-keys`) and set them only on Render and in `.env`; the old private key was committed.
- [ ] **Apply `supabase/migrations/20261211000000_contact_reminders.sql`** so email and WhatsApp reminders survive restarts (the Care Console shows the database as needing migrations until then).
- [ ] **WhatsApp reminders:** get a dedicated SIM, warm it up, run WAHA with a persistent session folder and set `WAHA_URL` / `WAHA_API_KEY` ([WHATSAPP.md](WHATSAPP.md)). Plan a move to the Meta WhatsApp Cloud API if volume grows or the number is banned.
- [ ] Reminder emails need `PUBLIC_URL` on the server (links in scheduled emails can't read the address from a request) and a verified Mailtrap sending domain.
- [ ] Before real clinical use: an independent penetration test, and move off free tiers (backups, no sleeping).

### Engineering

- [ ] Browser tests (Playwright) for the main journeys in [TESTING.md](TESTING.md#manual-qa): consent, policy pop-up, captions moving on, email form.
- [ ] A small scripted evaluation that runs the red-team scenarios against the text prompt and flags replies for review.
- [ ] Error monitoring that never logs conversation content.
- [ ] Deploy to Google Cloud Run (recommended over Vercel because reminders need a long-running process or a scheduler, and the server holds secrets). See the README.

## Ideas for later

- Offer the full transcript and summary as a download instead of only by email.
- Let people choose Ayuda's voice and speaking speed.
- A guided "safety plan" builder that stays on the device.
- Warm hand-off to a crisis-trained counsellor during office hours.
