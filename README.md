# AnyAdvice Helpline (AAA)

A voice and video wellbeing companion for AnyAdvice. People open the page, press **Start session** and talk out loud with **Ayuda**, an AI companion. They can turn on their camera so Ayuda can see how they seem. A floating particle sphere breathes while she listens and ripples while she speaks.

Ayuda listens, reflects back what she hears and suggests small coping steps. When someone wants professional help, she recommends counsellors and therapists from the AnyAdvice directory and points them to the AnyAdvice app to review profiles and book. At the end of a session, the person can get an email with the transcript and a short survey to rate the session.

The first tab, **Mood check-in**, lets people log how they feel on a scale from Depressed to Excited. The same particle sphere changes colour as they move the slider (or tap one of the eight faces lined up under it), and the camera can optionally read their expression to suggest a point. They then choose the feelings that fit, what's behind them and where they are. **Insights** show patterns over time with an AI summary and a recommendation, and **reminders** send a notification to check in.

Ayuda is an AI companion, **not** a therapist, doctor or emergency service. This is a demo. See [Before launch](#before-launch).

**Docs:** [Safeguarding framework](docs/SAFEGUARDING.md) · [How Ayuda is guided](docs/AI-COMPANION.md) · [Testing and safety scenarios](docs/TESTING.md) · [TODO and review notes](docs/TODO.md)

| Path | What it is |
| --- | --- |
| `/` | The **Mood check-in** tab: the first tab and the page the app opens on (`/mood` works too) |
| `/talk` | The session screen with Ayuda (the **Talk to Ayuda** tab) |
| `/safeguarding` | The Safeguarding Policy and Terms of Use as a full page (it also opens as a pop-up from the app) |
| `/rate` | Rating page opened from the session email |
| `/waitlist` | Join the AnyAdvice app waitlist, with the joined count, a countdown to launch and a sample of the app (it also opens as a pop-up from Mood, Talk and the counsellor views). Handles the confirmation email's **Take the survey** and **Leave the waitlist** links |
| `/join-as-a-professional` | Application form for counsellors, psychologists, psychotherapists, psychiatrists, mental health nurses, social workers and coaches (`/apply` works too) |
| `/contact` | Email, WhatsApp and office, crisis lines first; also careers (the old `/careers/` lands here) |
| `ADMIN_PATH` (`/admin` locally) | Care Console: a dashboard of what needs attention, professional applications, people and their sessions, the waitlist, insights, feedback, AI and voice settings, security and the audit log. In production it lives only at the secret `ADMIN_PATH` (`<path>/<section>` opens a section); `/admin` is then an ordinary page. See [Protect the Care Console](#protect-the-care-console) |

**Links from the earlier anyadvice.org site keep working:** `/privacy/` → `/safeguarding#privacy`, `/terms/` → `/safeguarding`, `/careers/` → `/contact?subject=Careers`, and the old home-page anchors `/#waitlist`, `/#survey`, `/#features`, `/#demo` open the waitlist page (at the join form or the survey). `www.anyadvice.org` redirects to `anyadvice.org`. `robots.txt` and `sitemap.xml` list the public pages; the console, `/rate` and the API send `noindex`.

## Features

- **Voice session.** Real-time, interruptible speech through the Gemini Live API. Before starting, people can tap a topic ("Stress or worry", "Can't sleep", "I just want to vent", "Find a counsellor"…) so Ayuda knows where to begin. During a session the sphere shrinks a little and a short caption strip sits between it and the controls: about four lines, each labelled Ayuda or You, with new words at the bottom and older lines fading out at the top. Scroll up to reread the whole conversation; a small **Latest** pill jumps back. You can mute the mic, hide the captions or choose **Type instead** to use a text chat.
- **Video and facial sentiment.** With the camera on, Ayuda sees about one frame a second and may gently check in ("You look a little tired. Is that how you feel?"). A separate reader runs **on the device** (MediaPipe Face Landmarker) and shows an expression estimate on the camera tile: calm, smiling, low, tense or surprised. That reader uploads nothing. The summary shows the mix of expressions over the session. These are cues, not a diagnosis.
- **Counsellor and therapist recommendations.** Once professionals are listed, Ayuda calls a `find_counsellors` tool with the concerns she heard, plus any preferred format, language or budget, and the best matches appear as cards. **The directory is empty for now** (no sample profiles): the people icon shows "We're welcoming our first verified professionals" with the waitlist, an Apply link for professionals and the crisis lines; the tool is switched off and Ayuda suggests real Ghanaian services instead.
- **Ayuda's context.** Each session's instructions include the date and time in Ghana, what the app offers and where its buttons are, the app launch date, and everyday pressures in Ghana (see [docs/AI-COMPANION.md](docs/AI-COMPANION.md)).
- **Directory and profiles.** A browsable directory of verified counsellors, therapists, psychologists, psychiatrists and coaches (empty until the first are listed). You can filter by type, topic, format and language, and sort by recommended, rating, fee or soonest available. Each profile shows:
  - fees per session and whether a sliding scale is offered
  - weekly available times (Ghana time) and the next opening
  - rating and review count, and client testimonials
  - languages, formats and approaches
  - links to anyadvice.org and the AnyAdvice app
- **AnyAdvice app call to action.** Cards, profiles, the summary, the email and Ayuda herself encourage people to download the AnyAdvice app to review full profiles and book.
- **End session, email and rating.** After **End session**, a summary shows the duration, expression mix, suggestions and transcript. The person can enter an email address to receive a branded email with a 1–5 rating survey, the suggested counsellors with links, and the transcript if they tick the box. The survey opens `/rate`, and ratings appear in the Care Console.
- **Mood check-in.** Modelled on a "state of mind" log:
  1. The start screen greets you by time of day, shows your check-in streak, and asks **How are you feeling right now?** Eight smiley faces, one per step of the scale, drift and bump gently around the top of the screen. Happy and Excited are the biggest; the sad faces get smaller toward Depressed. **Tap a face** to start at that level, or use the slider. A switch chooses **Right now** (an Emotion) or **Today overall** (a Mood).
  2. Move a slider through eight steps: **Depressed** (the deepest end of sad), Sad, A little sad, Okay, A little happy, Happy, Very happy and **Excited** (the peak of happy). The sphere shifts from dim slate indigo through blue and teal to green, gold, orange and coral, and grows slower and smaller toward the sad end.
  3. Optionally press **Read my expression**. The camera reads facial expression **on the device** (the same MediaPipe reader as the session) and suggests a point, e.g. "You look tense. That's close to A little sad. Use this?". The expression is saved with the check-in. Nothing is recorded or uploaded.
  4. Pick the feelings that fit. The list suits the chosen point on the scale, with **Show more**.
  5. Pick what's behind it (24 options such as Work, Money, Family, Partner, Sleep, Loss or grief, Conflict, Loneliness), **where you are** (Home, Work, School, Commuting, Outdoors, Place of worship…; chosen from a list, GPS is never read), and optionally a private note.
  6. The summary responds to the check-in. A Depressed check-in, or Sad with Hopeless, Worthless, Empty or Numb, gets **Talk to Ayuda about this**, **Find a counsellor** (the directory opens filtered to a fitting topic) and **Urgent help**.

  Past check-ins show as a seven-day strip of faces and a list you can delete from. Check-ins stay **only in the browser** (localStorage). With **Talk to Ayuda about this**, Ayuda's greeting mentions the level, feelings, triggers and place, but never the note.
- **Insights** for 7 days, 30 days or all time:
  - average mood, trend, and the share of sad and happy check-ins
  - mood by **time of day** (morning, afternoon, evening, night) and by **place**, with the happiest and hardest marked
  - triggers that **lift you up**, **bring you down**, and come with **anger or frustration**
  - a **recommendation**: *Consider talking to a counsellor*, *Keep an eye on how you feel*, or *Keep up the good energy* (keep making room for what lifts you, limit what brings you down), with buttons to find a counsellor, talk to Ayuda or get urgent help
  - **Ayuda's summary** on request: Gemini writes a short interpretation, patterns and up to three small tips. The browser sends the check-ins for the period **without notes**; nothing is stored.

  The recommendation is rule-based and safety-first (any Depressed check-in, heavy feelings, or half the check-ins on the sad side recommend a counsellor). The AI can explain it or be more cautious, never less (`server/insights.ts`).
- **Check-in reminders.** The bell on the Mood tab sets how often (every hour to once a day) and between which hours. Reminders use **Web Push**, so they arrive even when the app is closed, on Android, Windows, macOS and Linux browsers, and on iPhone or iPad once the app is **added to the Home Screen** (the sheet explains this). Tapping a notification opens the Mood check-in. Without push support, reminders fall back to working while the app is open. **In-app reminder:** whenever a check-in is due, a "Time for your check-in" banner shows at the top of the Mood tab (with **Later**) and a small strip on the Talk tab (with **Check in**), never during a session. It needs no notification permission, so it also works on iPhones that haven't added the app to the Home Screen. With reminders on it follows their schedule (inside their hours, once the interval has passed since the last check-in); with reminders off, people who have checked in before get one gentle nudge a day between 9:00 and 21:00 if they haven't checked in yet. **Later** hides it until the next reminder time. Only the push address and schedule are stored on the server, no mood data. Notifications have **Check in** and **Later** buttons; Later also hides the in-app banner. The app also has a web app manifest and icons, so it can be installed.
- **Email and WhatsApp reminders.** The bell's sheet also has **Email** and **WhatsApp** tabs. People choose a **daily check-in reminder** at a set time and/or a **weekly summary** on Sunday at 18:00 their time. Email is double opt-in (a Confirm link; nothing is stored before it is pressed); WhatsApp sends a 6-digit code to type back. The daily email shows the eight mood faces: tapping one opens the check-in at that level (`/mood?checkin=0…7`). The weekly summary says how many check-ins they did and on how many days, with a kind word, and never any moods. Every message has a Stop link (`/reminders?stop=…`, which asks before stopping, so link scanners can't), and emails carry one-click unsubscribe headers. WhatsApp goes through **WAHA**, a free self-hosted WhatsApp Web gateway: unofficial, so use a dedicated number that WhatsApp may ban (see [docs/WHATSAPP.md](docs/WHATSAPP.md)).
- **Backup & sync (on by default).** With Supabase set up, the first mood check-in starts a private backup automatically: an anonymous Supabase account (no name or email) tied to the device, and everything on the device is uploaded. The done screen says so, with **Manage**. From the cloud button people can **add their email** (a one-time code) to keep the same backup if they lose or change their phone and to see it on other devices; if that email already has a backup, they sign in to it and the device's check-ins are merged in, and the anonymous one is deleted. **Turn off backup** deletes the backup and keeps the check-ins on the device; it then stays off on that device until turned on again (signing out of an email backup turns it off too). **Private notes are never uploaded.** Row Level Security means each person can only read and change their own check-ins. If anonymous sign-ins aren't enabled in Supabase, nothing starts by itself and email sign-in works as before.
- **Tabs.** **Mood check-in** and **Talk to Ayuda** switch without reloading. A live session keeps going while you log a check-in, and a dot on the Talk tab shows it's live.
- **Safety.** Crisis contacts are one tap away (**Urgent help**): Ghana's Mental Health Authority 0800 678 678, emergency 112, ambulance 193 and police 191, with findahelpline.com for everywhere else.
  - Risk words are recognised by type (suicide, self-harm, harm to others, abuse, medical emergency). In a voice session the crisis sheet opens automatically; in the text chat the message is **not sent to the AI** and a fixed reply for that risk type is shown.
  - With `NIM_API_KEY`, every other typed message also goes through **NVIDIA's safety model** (Nemotron Safety Guard), which catches indirect phrasing the word list misses ("everyone would be fine if I disappeared", Pidgin "I wan die"). A suicide or self-harm flag shows the crisis contacts and tells Ayuda to follow her risk steps; other flags (violence, abuse) only steer her reply. If the screen takes more than 1.5 s the reply goes ahead, and a late flag still shows the contacts. It can't read Twi, Ga or Ewe reliably.
  - Ayuda follows a written practice guide based on WHO, APA and safe-messaging guidance, and never calls itself a counsellor or therapist ([details](docs/AI-COMPANION.md)).
- **Safeguarding policy and terms.** Before the first session, people confirm they are 18+ and accept the policy, which opens as a pop-up. It is also linked from the About sheet, the chat, the Mood tab and every session email, and is at `/safeguarding`. The text is in `shared/policy.ts`; it is a draft that needs legal and clinical review.
- **Ratings and reviews.** At the end of a voice session and after every mood check-in, a card asks for 1–5 stars and an optional review. Once someone on the device has rated that kind (a check-in or a session), the card shrinks to one line with the last rating and asks **Who's rating?**: **Me again** (this one felt different; both ratings are kept) or **Someone else** (a shared phone; their rating is sent without the device's id or saved email, so it isn't counted as the owner's). The survey link in the session email still works too. Everything appears in the Care Console.
- **AnyAdvice app waitlist.** Until the app is in the stores, every "Get the app" prompt becomes **Join the waitlist**: a card on the Mood tab, a quiet line under the Talk topics, the "coming soon" box beside counsellor profiles, suggestions and the session summary, the session email, and the `/waitlist` page (for anyadvice.org and shared links). Joining takes a first and last name, email, country (Ghana by default, any country can be chosen), optional phone (a country-code picker that follows the country, then the number without its first 0, saved as +233 241234567) and a consent tick, sent with a **slide to join** control on phones (the fill says "Thank you! 🔥" as it grows, with haptic ticks where the phone allows it and no permission asked; the usual button on wider screens; a keyboard press on the arrow also joins). Joining ends with a burst of 🔥 and happy emoji from the "You're on the list!" tick, as on anyadvice.org, with a choice of *looking for support* or *counsellor or therapist*. The form shows five faces with "Join N people already on the waitlist" (real numbers, so an empty list says "Be one of the first to join"; `WAITLIST_COUNT_START` can add a starting offset) and a countdown to launch styled as a calm digital clock, with days, hours, minutes and seconds ticking live (14 February 2027 unless changed in the Care Console; a small version sits on the Mood card and in the pop-up). The `/waitlist` page is laid out like anyadvice.org: **Join the waitlist** and **Take the survey** buttons, the form beside a demo of the app you can tap through: a chat with a counsellor where you pick replies, ending in a booking card that leads back to the form (labelled as a demo; nothing is sent). The pop-up has the same demo behind **Preview the app**, and a survey section anyone can answer, where joining is the last step. People then see their place in the queue, can take an optional 5-step survey with anyadvice.org's questions and choices (type of counselling; chat, voice or video and how often; how they'd pay and a GH₵100–500+ budget per session, or a professional's usual fee and registration; age range and how they heard of us; a short note), invite a friend by WhatsApp or share link, and get a confirmation email with a one-click **Leave the waitlist** link. Once `APP_STORE_URL` or `PLAY_STORE_URL` is set in `shared/brand.ts`, the store buttons replace the waitlist automatically.
- **Applications from professionals (`/join-as-a-professional`).** A 4-section form with a progress rail: about you (name, email, country, city, phone), registration and training (profession, regulator such as the Ghana Psychology Council, Medical and Dental Council or Nursing and Midwifery Council, registration number, qualification, years in practice), practice (areas, languages, chat/voice/video, hours, usual fee, a short bio, website) and three declarations. No documents are uploaded: ID and certificates are seen on the video interview. One open application per email; applying again gives the same reply, so the form can't be used to find out who has applied. The applicant gets a confirmation email with the next steps; the team can get an alert without applicant details (`ADMIN_NOTIFY_EMAIL`). The waitlist form links here when someone picks *counsellor or therapist*.
- **Care Console (`/admin`).** For the AnyAdvice team. A top bar with the sections as pills (Dashboard, Applications with a count of who is waiting, People, Waitlist, Insights, and **More** for Feedback, AI & voice, Security and System), a bell for waiting applications, the theme switch and an account menu; breadcrumbs and a period picker (7, 30, 90 days, all time) below it.
  - **Dashboard:** a one-line summary, **Needs your attention** (applications to review, crisis support shown, low ratings, missing configuration, two-step sign-in) each with a button that goes there, four headline numbers compared with last week, 14-day charts of sessions and sign-ups, the launch countdown, the review pipeline with who is waiting, quick actions and recent console activity.
  - **Applications:** to review, new, in review, waiting on the applicant, approved and declined, with search, profession filter and **Export CSV**. Open one to see their details, tick the **verification checklist** (registration confirmed with the regulator, identity, interview and safeguarding are required; qualifications and references are recommended; a coach with no regulator doesn't need registration), keep private notes, and decide: **Start review**, **Ask for more info** (with a message), **Approve** (only once the required checks are ticked) or **Decline**, optionally emailing them. Every step is in the history and the audit log. **Delete** for data requests.
  - **Security:** two-step sign-in, password, sign-in protection, browser protections, database and alert status; the **audit log** (sign-ins and failures, exports, settings, decisions; filterable; IPs shortened); and a checklist for the accounts around the app. See [docs/SECURITY.md](docs/SECURITY.md).
  - **Insights:** people (new and returning), repeat users, sessions, voice time, average and median session length, average mood, rating and crisis-support count, each compared with the previous period; an **AI summary** that explains the numbers and suggests what to look at next; charts of activity by day, hour and weekday, session length, topics, mood levels, mood over time, triggers and places; and safety signals. Every chart has a **Table** switch.
  - **People:** everyone who used the service, by **email** when they gave one (for a session email or check-in backup) and by device otherwise. Select a person to see each session: date and time, length, topic or mood, triggers, rating and review. Search, filter (repeat, new, with email, crisis support shown) and **Export CSV**.
  - **Feedback:** ratings by page (voice, mood, chat) and all reviews, filterable.
  - **Waitlist:** the **launch date** behind the countdown (with a live preview); sign-ups by day, where people are (country), people looking for support vs professionals, where they joined, what they want help with and how they'd like to meet, professionals' registration status, and how many also used Talk or Mood; survey answers: budgets and professionals' fees (with medians), how they'd pay, how often, age range, how they heard of us, and their notes. Search, filter, **Export CSV** (with the survey columns) and remove.
  - **AI & voice:** change the **voice model**, **Ayuda's voice** (a dropdown of Gemini's 30 voices with their character), the text chat provider and model (NVIDIA lists only models that passed the safety scenarios; a retired one falls back to Nemotron 3 Ultra), and the summary model. Saved on the server; new sessions use them immediately. Ayuda's instructions are not editable here (they need clinical sign-off).
  - **System:** configuration status, what is stored, and the launch checklist.

  The analytics come from **usage records**: when each session or check-in started, how long it took, and a few fixed facts (topic, turns, counsellors suggested, mood level, triggers, place, whether risk words were detected). **Never** what was said or typed, and never private notes (`server/activity.ts`). The AI summary sees only aggregates, without emails.
- **Branding.** The AAA badge, AnyAdvice plum (`#532b53`), Inter and Urbanist fonts, and dark and light themes.

> **No demo data.** The directory in `shared/counsellors.ts` starts empty. Add professionals only after approving them in Care Console → Applications and getting their consent to a public profile; ratings and reviews only from real clients. Tests use fictional profiles in `server/counsellors.fixture.ts`, which the app never imports.

## How it works

```
Browser                                   This server (Express)                     Google
───────                                   ─────────────────────                     ──────
Start session ──── POST /api/live-token ─▶ mint single-use token (prompt, voice,  ─▶ Gemini auth tokens
                ◀── token + session ticket   tools locked in) + sign a ticket
mic 16 kHz PCM, camera 1 fps JPEG ───────────────────────────────────────────────▶ Gemini Live
Ayuda's 24 kHz audio, transcripts, tool calls ◀──────────────────────────────────── (WebSocket)
find_counsellors tool call → matched locally from shared/counsellors.ts → tool response
End session → POST /api/session/email ───▶ check ticket, one email per session ──▶ Mailtrap (or SMTP)
Email link /rate → POST /api/ratings ────▶ verify signed token → Supabase `ratings` (or data/ratings.jsonl)
Mood tab, signed in ─────────────────────────────────────────────────────────────▶ Supabase `mood_entries`
                                            (publishable key + the person's login; RLS: own rows only)
```

- **Secrets stay on the server.** The browser gets only a single-use token. It must open a session within 60 seconds, and the session lasts at most 30 minutes. Ayuda's model, voice, prompt and tools are locked into the token, so a browser cannot change them.
- **No conversation storage.** Captions live in the browser tab. A transcript passes through the server only when the person asks to email it, and is not kept.
- **Usage records, not content.** Each session or check-in sends a small record (time, length, topic or mood level) to `POST /api/activity` for the Care Console, with a random device id and the person's email if they gave one. Voice session records are tied to the signed session ticket.
- **Email abuse protection.** Sending needs the signed session ticket from that session. Each session can send one email, and requests are rate limited.
- **Storage.** With Supabase configured, the server keeps ratings, reminder subscriptions and the one-email-per-session record in Postgres using the **secret key** (server only). Those tables have Row Level Security on and no policies, so the browser's publishable key can't touch them. Without Supabase the server uses local files and memory, which is fine for development.
- **Rating links** carry a signed token. The rating is saved only when the person presses Send, so email link scanners can't submit ratings.

## Project structure

```
shared/                 Used by both browser and server
  brand.ts              Names (Ayuda, AnyAdvice), website, app download links, crisis lines, legal details
  policy.ts             The Safeguarding Policy and Terms of Use (shown as a pop-up and at /safeguarding)
  waitlist.ts           Waitlist choices (roles, interests, formats, survey options, budget scale, sources) shared by browser and server
  counsellors.ts        The directory (empty until professionals are verified), availability (next opening, weekly hours), matching
  mood.ts               Mood scale and colours, feelings, triggers, places, insights and recommendation
  reminders.ts          Reminder intervals and next-reminder timing
  professionals.ts      Professions, regulators, specialisms, application statuses and the verification checklist
server/
  index.ts              Express app and all API routes
  companion.ts          Ayuda's practice guide: role, listening, techniques, safety, boundaries (voice and text)
  live.ts               Voice session config, the find_counsellors tool (only while professionals are listed), token minting
  insights.ts           AI mood summary: request checks, prompt, safety floor on the recommendation
  reminders.ts          Check-in reminders by Web Push: subscriptions, schedule, minute timer
  contacts.ts           Email and WhatsApp reminders: confirmed contacts, when each is due
  notify.ts             Builds and sends those reminders (email templates in mail.ts)
  whatsapp.ts           WAHA adapter: sends WhatsApp messages, pacing and a daily cap
  db.ts                 Supabase connection (secret key), health check, one-email-per-session, account delete
  mail.ts               Session email (HTML and text), sending via Mailtrap or SMTP, dev outbox
  tickets.ts            Signed session tickets and rating tokens
  ratings.ts            Ratings and reviews (talk, chat, mood): validation, storage (Supabase or JSON lines)
  waitlist.ts           App waitlist: form and survey checks, storage (Supabase or JSON lines), launch date, Care Console totals
  activity.ts           Usage records for analytics: validation and storage (never content or notes)
  analytics.ts          Care Console numbers: people, repeat use, session time, charts data, per-person history
  admin-summary.ts      The Care Console's AI summary (aggregates only)
  settings.ts           AI settings changeable in the Care Console: models, voice, text provider
  safety.ts             Risk detection by type, fixed safety replies, chat validation
  admin-session.ts      Care Console password, signed cookie, server-side sign-out
  totp.ts               Two-step sign-in codes (RFC 6238) with replay protection
  security.ts           Security headers (CSP, HSTS…), cross-site write check, JSON-only console writes
  audit.ts              The Care Console audit log (shortened IPs, never throws)
  professionals.ts      Professional applications: form checks, review rules, storage, totals
  *.test.ts             Node test runner tests
supabase/
  migrations/           Database tables and Row Level Security policies (run once per project)
scripts/
  admin-2fa.ts          npm run admin:2fa: makes a two-step sign-in key
public/
  pcm-capture-worklet.js  Microphone AudioWorklet (a file, so the CSP needs no blob: scripts)
  sw.js                 Service worker: shows reminder notifications, opens the Mood tab when tapped
  manifest.webmanifest  Install as an app (needed for notifications on iPhone)
  *.png                 App and notification icons
src/
  main.tsx, App.tsx     Entry point, the Talk / Mood check-in tabs, routes (/ and /mood, /talk, /rate, /waitlist, /join-as-a-professional, /contact, the console)
  consolePath.ts        Where the Care Console lives (from the page the server marks; /admin in development)
  ContactPage.tsx       /contact: email, WhatsApp, office, careers, crisis lines first
  VoicePage.tsx         The session screen and its overlays
  MoodPage.tsx          Mood check-in: scale, face reading, feelings, triggers, place, summary, history,
                        insights and reminder settings
  moodLog.ts            The on-device mood log (localStorage)
  cloud.ts              Backup & sync: automatic anonymous backup after a check-in, adding an email, merge with the device log (no notes)
  reminders.ts          Reminder permission, push subscription, in-page fallback
  Orb.tsx               The three.js particle sphere (session modes, or a mood tint)
  MoodFace.tsx          The eight mood smileys (SVG) and the floating faces on the start screen
  useLiveCall.ts        Gemini Live session: audio, video frames, transcript, tool calls, summary
  liveText.ts           Caption turns, topics and the opening note (tested)
  Policy.tsx            The policy pop-up, policy link and /safeguarding page
  audio.ts              Microphone capture (AudioWorklet) and gapless playback
  useCamera.ts          Camera, frame capture, expression loop
  expression.ts         MediaPipe loading and blendshape → expression scoring
  Counsellors.tsx       Cards, profile, suggestions panel, directory, app call to action
  SessionSummary.tsx    End-of-session summary and email form
  RatePage.tsx          /rate page
  ChatPanel.tsx         "Type instead" text chat
  Feedback.tsx          The rating and review card (end of a session, after a check-in)
  Waitlist.tsx          The waitlist sheet, joined count, countdown, survey, the tap-through app demo, Mood card, Talk line, coming-soon box and /waitlist page
  analytics.ts          Device id, remembered email, usage records and feedback sent to the server
  ApplyPage.tsx         /join-as-a-professional: the application form for mental health professionals
  admin/AdminPage.tsx   The Care Console: top bar, dashboard, applications review, people, waitlist, insights, feedback, AI & voice, security, system
  admin/charts.tsx      SVG charts with tooltips and table views
  ui.tsx                Icons, AAA logo, tabs, crisis contacts, theme toggle, Sheet dialog
  *.test.ts             Tests for the mood scale, log, sync merge, live captions and the policy
  styles.css            All styles (plain CSS)
docs/                   Safeguarding framework, AI companion guide, security, testing, TODO
```

Every source file starts with a comment that explains what it does.

## Run it locally

1. Install Node.js 20.19 or newer, then run `npm install`.
2. Copy `.env.example` to `.env` and fill it in (see [Configuration](#configuration)). You need at least `GEMINI_API_KEY`.
3. Run `npm run dev`. Open `http://localhost:5175/`. Microphones and cameras need `localhost` or HTTPS.

Without Mailtrap or SMTP, development builds save each email to `data/outbox/` as an HTML file, and the summary tells you so. Once Mailtrap is set up, check sent emails and delivery status in [Mailtrap Email Logs](https://mailtrap.io/sending/email_logs).

## Configuration

All settings are environment variables (`.env` locally, the host's secret manager in production).

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes | Voice/video sessions, and the text chat and summaries when NVIDIA isn't used or fails. Create one in [Google AI Studio](https://aistudio.google.com/apikey). |
| `GEMINI_LIVE_MODEL` | No | Live model. Default `gemini-3.1-flash-live-preview`. |
| `GEMINI_VOICE` | No | Ayuda's voice. Default `Aoede`. |
| `GEMINI_TEXT_MODEL` | No | Text chat model. Default `gemini-flash-latest`. |
| `GEMINI_INSIGHTS_MODEL` | No | Model for mood summaries and the Care Console's AI summary. Default: the text model. |

The models and voice above are only **defaults**: you can change them any time in the Care Console under **AI & voice**, without a redeploy.
| `NIM_API_KEY` | Recommended | NVIDIA Build key ([build.nvidia.com](https://build.nvidia.com/)). Turns on the Nemotron text chat, the AI safety screen on typed messages, removing names and numbers from review comments, and NVIDIA as a backup for AI summaries. Server only. |
| `NIM_MODEL` | No | Text chat model. Default `nvidia/nemotron-3-ultra-550b-a55b`, the only hosted model that followed Ayuda's risk steps in testing (see [docs/AI-COMPANION.md](docs/AI-COMPANION.md)). |
| `NIM_SAFETY_MODEL`, `NIM_PII_MODEL`, `NIM_FALLBACK_MODEL` | No | Override the safety screen (default `nvidia/llama-3.1-nemotron-safety-guard-8b-v3`), the personal-detail finder (`fastino/gliner2-pii`) or the summary backup (`nvidia/nemotron-3.5-lightning-30b-a3b`). `off` turns one off. |
| `MAILTRAP_API_TOKEN` | For real email (recommended) | Sends session emails through the Mailtrap Email API. Create it at [API Tokens](https://mailtrap.io/settings/api-tokens). If set, it takes priority over SMTP. |
| `MAILTRAP_SENDER_EMAIL`, `MAILTRAP_SENDER_NAME` | With Mailtrap | The From address, on a domain you've verified in [Mailtrap Sending Domains](https://mailtrap.io/domains). The default demo sender `hello@demomailtrap.co` only delivers to your own Mailtrap account email. |
| `MAILTRAP_CATEGORY` | No | Category shown in Mailtrap's logs. Default `Session summary`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Alternative to Mailtrap | Any SMTP server. For Gmail, use an App Password with `smtp.gmail.com`, port `465`, `SMTP_SECURE=true`. |
| `PUBLIC_URL` | In production | The app's public address, used for rating links in emails. |
| `ADMIN_PASSWORD` | For the console | At least **12** characters; use **16 or more** (a passphrase). Changing it signs everyone out. |
| `ADMIN_PATH` | Production | The console's secret address, one segment such as `/console-k3v9t2xq7m` (12+ random characters). Unset = `/admin`. See [Protect the Care Console](#protect-the-care-console). |
| `HSTS_INCLUDE_SUBDOMAINS` | No | `1` adds `includeSubDomains` to HSTS. Only when every `*.anyadvice.org` address serves HTTPS. |
| `ADMIN_TOTP_SECRET` | Recommended in production | Turns on two-step sign-in for the Care Console: a 6-digit code from an authenticator app as well as the password. Create it with `npm run admin:2fa`. Changing or removing it signs everyone out. |
| `ADMIN_NOTIFY_EMAIL` | No | Where to send a short alert (no applicant details) when a professional applies. |
| `SESSION_SECRET` | Yes | Random, at least 32 characters. Signs admin cookies, session tickets and rating links. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | For reminders in production | Web Push keys. Create with `npx web-push generate-vapid-keys`. In development a pair is made automatically in `data/vapid-dev.json`. Without them, reminders only work while the app is open. |
| `VAPID_SUBJECT` | No | Contact for push services: `mailto:…` or your site's `https://` address. |
| `CRON_SECRET` | If the host scales to zero | At least 16 characters. An external scheduler calls `POST /api/reminders/run` with `Authorization: Bearer <CRON_SECRET>` every 5 minutes. |
| `SUPABASE_URL` | In production (recommended) | Your Supabase project URL, `https://<project-ref>.supabase.co`. |
| `SUPABASE_SECRET_KEY` | With Supabase | **Server only.** The `sb_secret_…` key (or the legacy `service_role` key as `SUPABASE_SERVICE_ROLE_KEY`). Stores ratings, reminders and the one-email-per-session record. |
| `SUPABASE_PUBLISHABLE_KEY` | For check-in sync | The `sb_publishable_…` key (or the legacy `anon` key as `SUPABASE_ANON_KEY`). Safe in the browser. Without it, the backup button is hidden. |
| `REMINDERS_FILE` | No | Without Supabase: where reminder subscriptions are saved. Default `data/reminders.json`. |
| `CONTACTS_FILE` | No | Without Supabase: where confirmed email and WhatsApp reminders are saved. Default `data/reminder-contacts.json`. |
| `WAHA_URL`, `WAHA_API_KEY` | For WhatsApp reminders | Your WAHA server and its API key ([docs/WHATSAPP.md](docs/WHATSAPP.md)). Blank = no WhatsApp tab. Optional: `WAHA_SESSION` (default `default`), `WAHA_GAP_MS` (5000), `WAHA_DAILY_LIMIT` (150). |
| `RATINGS_FILE` | No | Without Supabase: where ratings are saved. Default `data/ratings.jsonl`. |
| `ACTIVITY_FILE`, `SETTINGS_FILE`, `WAITLIST_FILE`, `LAUNCH_FILE`, `APPLICATIONS_FILE`, `AUDIT_FILE` | No | Without Supabase: where usage records, Care Console settings, the waitlist, the launch date, professional applications and the audit log are saved. Defaults `data/activity.jsonl`, `data/settings.json`, `data/waitlist.jsonl`, `data/launch.json`, `data/applications.jsonl`, `data/audit.jsonl`. |
| `APP_LAUNCH_AT` | No | Replaces the default launch date for the waitlist countdown (14 February 2027, midnight GMT, `DEFAULT_LAUNCH_AT` in `shared/brand.ts`), e.g. `2027-03-01T09:00:00Z`. A date saved (or cleared) in Care Console → Waitlist wins over both. |
| `WAITLIST_COUNT_START` | No | An optional offset the public waitlist count and queue places start from. Default 0 (`shared/brand.ts`), so people see real numbers. The Care Console always shows real sign-ups. |
| `PORT` | No | Server port locally (default 8787). Cloud Run sets it. |

Things you are likely to change are in code, in one place:

- **Name, website and app links:** `shared/brand.ts`. `COMPANION_NAME` is used in the UI, emails and Ayuda's prompt. When the app is in the stores, set `APP_STORE_URL` and `PLAY_STORE_URL`, and store buttons replace the "Get the app" link. When anyadvice.org has profile pages, update `counsellorProfileUrl`.
- **Crisis lines:** `CRISIS_LINES` in `shared/brand.ts`.
- **Directory:** `COUNSELLORS` in `shared/counsellors.ts`. Keep the `Counsellor` shape, or map your data into it. Matching, the directory, profiles and emails then work unchanged.
- **Ayuda's behaviour:** the practice guide in `server/companion.ts` (see [docs/AI-COMPANION.md](docs/AI-COMPANION.md)). Models and voice: the Care Console.
- **Mood check-in:** the scale labels and colours (`MOOD_LEVELS`), feelings, triggers (`TRIGGERS`), places (`PLACES`), when extra support appears (`needsSupport`) and the recommendation rules (`recommend`) are in `shared/mood.ts`. Reminder intervals are in `shared/reminders.ts`.

## Set up Supabase (data storage)

Without Supabase the app still runs, but ratings and reminders live in local files, which Cloud Run deletes on every restart, and check-in sync is off.

1. **Create a project** at [supabase.com/dashboard](https://supabase.com/dashboard) → **New project**. Pick a region near your users (e.g. `eu-west-2` London or `eu-central-1` for Ghana) and save the database password somewhere safe.
2. **Create the tables.** Either:
   - **SQL Editor:** paste all of `supabase/migrations/20261206000000_init.sql` and press **Run**, then do the same with `supabase/migrations/20261208000000_analytics.sql` (usage records, review columns, Care Console settings) `supabase/migrations/20261209000000_waitlist.sql` (the app waitlist) and `supabase/migrations/20261210000000_professionals_and_security.sql` (professional applications and the audit log); or
   - **CLI:** `npx supabase login`, `npx supabase link --project-ref <project-ref>`, then `npx supabase db push`.
3. **Copy the keys** from **Project Settings → API Keys** into `.env` (and your host's secrets): `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`. Keep the secret key out of the browser, Git and chat.
4. **Set up sign-in** (for check-in sync), under **Authentication**:
   - **URL Configuration:** set **Site URL** to your public address (e.g. `https://helpline.anyadvice.org`) and add **Redirect URLs** `https://helpline.anyadvice.org/mood` and `http://localhost:5175/mood`.
   - **Sign In / Providers → Email:** keep it enabled. Signing in with the code or link also confirms the address.
   - **Sign In / Providers → Allow anonymous sign-ins:** turn it on. This is what lets backup start by itself after the first check-in. Supabase allows 30 anonymous sign-ins per hour per IP address by default (**Rate Limits**); consider turning on CAPTCHA protection (Cloudflare Turnstile) under **Attack Protection** before launch.
   - **Emails → Templates → Change Email Address:** add the code too, because adding an email to an anonymous backup uses this email. For example: `<p>Your AnyAdvice code is <strong>{{ .Token }}</strong></p><p>Or <a href="{{ .ConfirmationURL }}">confirm on this device</a>.</p>`
   - **Emails → Templates → Magic Link:** add the code so people can type it (important on iPhone Home Screen apps, where a link opens Safari instead of the app). For example: `<p>Your AnyAdvice sign-in code is <strong>{{ .Token }}</strong></p><p>Or <a href="{{ .ConfirmationURL }}">sign in on this device</a>.</p>`
   - **Emails → SMTP Settings:** turn on custom SMTP. Supabase's built-in email is only for testing (a few emails an hour). Mailtrap's SMTP works: host `live.smtp.mailtrap.io`, port `587`, user `api`, password = your Mailtrap API token, sender = your verified address.
5. **Restart the server** and open `/admin`. **System** should say *Supabase connected · check-in sync on*, and **Security → Database access** should say *Ready*. (`GET /api/health` only answers `{"ok":true}`, so it tells strangers nothing about the setup.)

Existing local ratings in `data/ratings.jsonl` aren't copied automatically; they were test data in development.

## Deploy to Render (free, for testing)

[`render.yaml`](render.yaml) sets up one free Render web service (Frankfurt, the closest region to Ghana) that builds the app and runs the server. It is for testing: the free plan sleeps after 15 minutes without visitors (the next visit takes up to a minute), its disk is wiped on every restart, and check-in reminders only go out while it is awake. Use Google Cloud Run for launch (see [Before launch](#before-launch)).

1. **Supabase first.** Data must live in Supabase, because Render's free disk doesn't keep files. Create a free project (an EU region such as Frankfurt), then in **SQL Editor** run the files in `supabase/migrations/` in date order: `20261206000000_init.sql`, `20261208000000_analytics.sql`, `20261209000000_waitlist.sql`, `20261210000000_professionals_and_security.sql`. Free projects pause after a week with no activity; restore them from the dashboard.
2. **Push the branch** you want to test to GitHub.
3. **Create the Blueprint.** In Render: **New → Blueprint**, connect GitHub, choose this repository and branch. Render reads `render.yaml` and asks for the values marked `sync: false`:
   - Required: `ADMIN_PASSWORD` (a long one), `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `SUPABASE_PUBLISHABLE_KEY` (Supabase → **Project Settings → API keys**), `GEMINI_API_KEY` ([Google AI Studio](https://aistudio.google.com/apikey); on the free tier Google may use what is sent to improve its products, so test with made-up conversations only).
   - Optional, can be left blank: `MAILTRAP_API_TOKEN` and `MAILTRAP_SENDER_EMAIL` (emails), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (reminders; make the pair with `npx web-push generate-vapid-keys`), `PUBLIC_URL` (only with a custom domain), `ADMIN_TOTP_SECRET` (two-step sign-in, from `npm run admin:2fa`; strongly recommended), `ADMIN_NOTIFY_EMAIL`.
   - `SESSION_SECRET` and `CRON_SECRET` are generated by Render.
4. **Deploy** with **Apply**. The first build takes a few minutes. Later pushes to the branch deploy by themselves.
5. **Supabase sign-in links.** In Supabase, **Authentication → URL Configuration**: set **Site URL** to the Render address (e.g. `https://aaa-helpline.onrender.com`) and add it under **Redirect URLs**.
6. **Check it.** Sign in to `/admin`: **System** should say Supabase is connected and **Security** should show *Ready* for the database. Join at `/waitlist` and look for the row in Supabase's `waitlist` table and in `/admin`. Try a voice session (the microphone works because Render serves HTTPS) and the session email.
7. **Put it on anyadvice.org** (next section).

## Host on anyadvice.org

This app **is** anyadvice.org: it replaces the earlier landing site. `render.yaml` already sets `PUBLIC_URL=https://anyadvice.org`.

1. **Before switching:** export the sign-ups and survey answers from the old site (it sent mail through Gmail) so they can be imported into the `waitlist` table, and save a copy of its privacy and terms pages. Their old paths redirect here.
2. **Render → the service → Settings → Custom Domains:** add `anyadvice.org` and `www.anyadvice.org`. Render shows the DNS records to create.
3. **At your DNS host:** for `anyadvice.org`, the record Render shows (an `A` record to Render's IP, or `ALIAS`/`ANAME` to `<service>.onrender.com` if your DNS host supports it); for `www`, a `CNAME` to `<service>.onrender.com`. Remove the old site's records for both. Keep MX and email (SPF/DKIM) records untouched. Render issues the HTTPS certificate once DNS points at it (minutes to a few hours).
4. **Supabase → Authentication → URL Configuration:** Site URL `https://anyadvice.org`; Redirect URLs `https://anyadvice.org/**`.
5. **Email from your domain:** Mailtrap → **Sending Domains** → add `anyadvice.org`, add its DNS records (SPF, DKIM, DMARC), then set `MAILTRAP_SENDER_EMAIL` (e.g. `hello@anyadvice.org`) and `MAILTRAP_SENDER_NAME` (`AnyAdvice`).
6. **Plan:** the free plan sleeps after 15 minutes, so the first visitor waits up to a minute. For the main website, use at least Render's **Starter** instance.
7. **Check:** `https://www.anyadvice.org/talk` lands on `https://anyadvice.org/talk`; `https://anyadvice.org/privacy/` opens the policy; `/admin` is an ordinary page; your `ADMIN_PATH` shows the console sign-in.

## Protect the Care Console

The console holds personal data about people in distress, so it has layers. The first four are built in; the fifth is the strongest and worth the 15 minutes.

1. **Secret address.** Set `ADMIN_PATH` in Render to one long random segment, e.g. `/console-` plus 12+ random letters and digits (`node -e "console.log('/console-' + require('crypto').randomBytes(9).toString('base64url'))"`). The server serves the console only there and marks that page; the address is never in the public JavaScript, `robots.txt` or the sitemap, and `/admin` becomes an ordinary page. The console's code is a separate file that public pages never load. Don't share the address in chats or tickets; if it leaks, change it (that's all it takes).
2. **Password + two-step code.** A 16+ character `ADMIN_PASSWORD` and `ADMIN_TOTP_SECRET` (`npm run admin:2fa`). Without both, the address is the only thing in the way.
3. **Limits and records.** 5 sign-in tries per 15 minutes per connection, an 8-hour `__Host-` cookie revoked on sign-out, and every sign-in and change in the audit log (Security page).
4. **Never indexed.** The console sends `noindex` and `Cache-Control: no-store`.
5. **A login wall in front of it (recommended): Cloudflare Access.** Move the anyadvice.org DNS to Cloudflare (free), proxy the records, then **Zero Trust → Access → Applications → Self-hosted**: domain `anyadvice.org`, path your `ADMIN_PATH` (add a second rule for `/api/admin`), policy *Allow* → *Emails*: only your team's addresses, login method *One-time PIN*. Strangers then get Cloudflare's login page, never this app. It is free for up to 50 users. A simpler but brittle option is an IP allow-list in a Cloudflare WAF rule, which breaks whenever your mobile or home IP changes.

## Scripts

- `npm run dev`: API (watch mode) and Vite dev server together.
- `npm run admin:2fa`: makes a two-step sign-in key for the Care Console and prints how to add it to an authenticator app and the server.
- `npm test` (123 tests, see [docs/TESTING.md](docs/TESTING.md)): usage-record validation, analytics (people, repeat use, session time, ratings), AI settings, risk detection by type, Ayuda's prompt rules, live captions, the policy text, crisis routing, chat validation, voice prompt safety, session tickets, one-email-per-session, rating tokens, counsellor matching, budget handling, availability, directory data, email escaping, admin cookies, the mood scale, support rules, insights and recommendation, the AI summary's safety floor, push address checks, reminder timing, email and WhatsApp reminders (phone numbers, signed links, the scheduler, the weekly count, the email templates, WAHA requests), the on-device log, the sync merge (notes never uploaded, deletes on other devices applied), the local storage fallback, and the app waitlist (form and survey checks, tokens, the launch date, Care Console totals, the waitlist emails), professional applications (form checks, review rules, the approve guard, totals), two-step codes (RFC 6238 test vectors, replay), the Content-Security-Policy, cross-site write and JSON-only checks, and IP shortening.
- `npm run typecheck`: TypeScript check.
- `npm run build`: type-check, then build the client (`dist/client`) and server (`dist/server/index.js`).
- `npm start`: run the built server.
- `GET /api/health`: readiness check for the host. It answers `{"ok":true}` and nothing else; configuration status is in the Care Console.

## Before launch

1. **Clinical and legal review.** Have a clinician licensed by the Ghana Psychology Council review Ayuda's guide (`server/companion.ts`), the crisis wording, the camera check-ins and the referral flow, and run the [safety scenarios](docs/TESTING.md#safety-scenarios-red-team). Have a lawyer qualified in Ghana review the policy (`shared/policy.ts`) and fill in `LEGAL` in `shared/brand.ts`. The keyword check is a safety net, not a risk assessment. Full list: [docs/TODO.md](docs/TODO.md).
2. **List real professionals.** Add verified, licensed, consenting professionals to the directory (it ships empty), and set the real app-store links.
3. **Check the crisis lines** are current for every country you serve.
4. **Privacy and consent.**
   - Voice and video go to Google Gemini. Review Google's data terms; the paid tier differs from the free tier.
   - Publish a privacy notice covering voice, video, on-device expression reading, emailed transcripts, and mood check-ins kept in the browser.
   - Facial expression reading can be sensitive. Keep it opt-in, as it is now.
   - The waitlist collects names, emails and phone numbers with a consent tick and a one-click leave link. Decide with your lawyer whether to add double opt-in (confirming the email before counting it) and how long to keep the list after launch.
   - Usage records linked to an email are health-related personal data. The policy (section 9) explains them; have your lawyer confirm whether you also need a separate opt-in, and set a retention period (see [docs/TODO.md](docs/TODO.md)).
5. **Email.** Verify a sending domain you control in Mailtrap (it gives you the SPF/DKIM records), set `MAILTRAP_API_TOKEN` and `MAILTRAP_SENDER_EMAIL`, and set `PUBLIC_URL`. Watch delivery in [Mailtrap Email Logs](https://mailtrap.io/sending/email_logs).
6. **Storage.** Set up Supabase ([steps above](#set-up-supabase-data-storage)) so ratings, reminders and the one-email-per-session check survive restarts and work across several instances. Add check-in backup to your privacy notice (email address and check-ins without notes, stored in Supabase), and choose a Supabase region that suits your data-protection obligations (e.g. Ghana's Data Protection Act).
7. **Secrets.** Use the host's secret manager, a strong admin password, and rotate any key that was exposed.
8. **Deploy (Google Cloud Run):**
   - Create the service from this folder.
   - Map `GEMINI_API_KEY`, `MAILTRAP_API_TOKEN`, `ADMIN_PASSWORD`, `SESSION_SECRET`, `VAPID_PRIVATE_KEY` and `CRON_SECRET` from Secret Manager.
   - Reminders need a running server: set **minimum instances to 1**, or create a Cloud Scheduler job that calls `POST /api/reminders/run` every 5 minutes with the `CRON_SECRET` bearer header. Set the other variables as plain environment variables.
   - Allow unauthenticated access so people can open `/`; `/admin` keeps its own password.
9. **Verify after deploying.** Log a mood check-in (try **Read my expression**), open **Insights** and **Write my summary**, turn on reminders and **Send a test**, and use **Talk to Ayuda about this**. Run a voice session, turn the camera on, ask for a counsellor, end the session, send the email, rate it, and check `/admin`. Confirm no API key appears in the browser's developer tools. Set budget alerts in Google Cloud.
