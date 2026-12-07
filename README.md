# AnyAdvice Helpline (AAA)

A voice and video wellbeing companion for AnyAdvice. People open the page, press **Start session** and talk out loud with **Ayuda**, an AI companion. They can turn on their camera so Ayuda can see how they seem. A floating particle sphere breathes while she listens and ripples while she speaks.

Ayuda listens, reflects back what she hears and suggests small coping steps. When someone wants professional help, she recommends counsellors and therapists from the AnyAdvice directory and points them to the AnyAdvice app to review profiles and book. At the end of a session, the person can get an email with the transcript and a short survey to rate the session.

The first tab, **Mood check-in**, lets people log how they feel on a scale from Depressed to Excited. The same particle sphere changes colour as they move the slider, and the camera can optionally read their expression to suggest a point. They then choose the feelings that fit, what's behind them and where they are. **Insights** show patterns over time with an AI summary and a recommendation, and **reminders** send a notification to check in.

Ayuda is an AI companion, **not** a therapist, doctor or emergency service. This is a demo. See [Before launch](#before-launch).

| Path | What it is |
| --- | --- |
| `/` | The **Mood check-in** tab: the first tab and the page the app opens on (`/mood` works too) |
| `/talk` | The session screen with Ayuda (the **Talk to Ayuda** tab) |
| `/rate` | Rating page opened from the session email |
| `/admin` | Care Console: configuration status, session ratings, launch checklist (password protected) |

## Features

- **Voice session.** Real-time, interruptible speech through the Gemini Live API, with live captions for both sides. You can mute the mic, hide the captions or choose **Type instead** to use a text chat.
- **Video and facial sentiment.** With the camera on, Ayuda sees about one frame a second and may gently check in ("You look a little tired. Is that how you feel?"). A separate reader runs **on the device** (MediaPipe Face Landmarker) and shows an expression estimate on the camera tile: calm, smiling, low, tense or surprised. That reader uploads nothing. The summary shows the mix of expressions over the session. These are cues, not a diagnosis.
- **Counsellor and therapist recommendations.** Ayuda calls a `find_counsellors` tool with the concerns she heard, plus any preferred format, language or budget. The best matches appear as cards.
- **Directory and profiles.** A browsable directory of 18 counsellors, therapists, psychologists, psychiatrists and coaches. You can filter by type, topic, format and language, and sort by recommended, rating, fee or soonest available. Each profile shows:
  - fees per session and whether a sliding scale is offered
  - weekly available times (Ghana time) and the next opening
  - rating and review count, and client testimonials
  - languages, formats and approaches
  - links to anyadvice.org and the AnyAdvice app
- **AnyAdvice app call to action.** Cards, profiles, the summary, the email and Ayuda herself encourage people to download the AnyAdvice app to review full profiles and book.
- **End session, email and rating.** After **End session**, a summary shows the duration, expression mix, suggestions and transcript. The person can enter an email address to receive a branded email with a 1–5 rating survey, the suggested counsellors with links, and the transcript if they tick the box. The survey opens `/rate`, and ratings appear in the Care Console.
- **Mood check-in.** Modelled on a "state of mind" log:
  1. Choose **Emotion** (how you feel right now) or **Mood** (how you've felt overall today).
  2. Move a slider through eight steps: **Depressed** (the deepest end of sad), Sad, A little sad, Okay, A little happy, Happy, Very happy and **Excited** (the peak of happy). The sphere shifts from dim slate indigo through blue and teal to green, gold, orange and coral, and grows slower and smaller toward the sad end.
  3. Optionally press **Read my expression**. The camera reads facial expression **on the device** (the same MediaPipe reader as the session) and suggests a point, e.g. "You look tense. That's close to A little sad. Use this?". The expression is saved with the check-in. Nothing is recorded or uploaded.
  4. Pick the feelings that fit. The list suits the chosen point on the scale, with **Show more**.
  5. Pick what's behind it (24 options such as Work, Money, Family, Partner, Sleep, Loss or grief, Conflict, Loneliness), **where you are** (Home, Work, School, Commuting, Outdoors, Place of worship…; chosen from a list, GPS is never read), and optionally a private note.
  6. The summary responds to the check-in. A Depressed check-in, or Sad with Hopeless, Worthless, Empty or Numb, gets **Talk to Ayuda about this**, **Find a counsellor** (the directory opens filtered to a fitting topic) and **Urgent help**.

  Past check-ins show as a seven-day strip of coloured dots and a list you can delete from. Check-ins stay **only in the browser** (localStorage). With **Talk to Ayuda about this**, Ayuda's greeting mentions the level, feelings, triggers and place, but never the note.
- **Insights** for 7 days, 30 days or all time:
  - average mood, trend, and the share of sad and happy check-ins
  - mood by **time of day** (morning, afternoon, evening, night) and by **place**, with the happiest and hardest marked
  - triggers that **lift you up**, **bring you down**, and come with **anger or frustration**
  - a **recommendation**: *Consider talking to a counsellor*, *Keep an eye on how you feel*, or *Keep up the good energy* (keep making room for what lifts you, limit what brings you down), with buttons to find a counsellor, talk to Ayuda or get urgent help
  - **Ayuda's summary** on request: Gemini writes a short interpretation, patterns and up to three small tips. The browser sends the check-ins for the period **without notes**; nothing is stored.

  The recommendation is rule-based and safety-first (any Depressed check-in, heavy feelings, or half the check-ins on the sad side recommend a counsellor). The AI can explain it or be more cautious, never less (`server/insights.ts`).
- **Check-in reminders.** The bell on the Mood tab sets how often (every hour to once a day) and between which hours. Reminders use **Web Push**, so they arrive even when the app is closed, on Android, Windows, macOS and Linux browsers, and on iPhone or iPad once the app is **added to the Home Screen** (the sheet explains this). Tapping a notification opens the Mood check-in. Without push support, reminders fall back to working while the app is open. Only the push address and schedule are stored on the server, no mood data. The app also has a web app manifest and icons, so it can be installed.
- **Backup & sync (optional).** With Supabase set up, a cloud button on the Mood tab lets people sign in with their email (a one-time code, or the link in the email) to back up their check-ins and see them on their other devices. **Private notes are never uploaded.** Row Level Security means each person can only read and change their own check-ins. They can sign out or delete their account and backup at any time. Without sign-in, nothing changes: check-ins stay on the device.
- **Tabs.** **Mood check-in** and **Talk to Ayuda** switch without reloading. A live session keeps going while you log a check-in, and a dot on the Talk tab shows it's live.
- **Safety.** Crisis contacts are one tap away (**Urgent help**). They open automatically if crisis words are heard. The lines are Ghana's Mental Health Authority 0800 678 678, emergency 112 and ambulance 193, with findahelpline.com for everywhere else. Ayuda's instructions cover limits, consent and crisis responses.
- **Branding.** The AAA badge, AnyAdvice plum (`#532b53`), Inter and Urbanist fonts, and dark and light themes.

> **Demo data.** Every counsellor profile, schedule, rating and testimonial in `shared/counsellors.ts` is a sample. The UI and emails label them as samples. Replace them with verified professionals and real reviews before launch.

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
- **Email abuse protection.** Sending needs the signed session ticket from that session. Each session can send one email, and requests are rate limited.
- **Storage.** With Supabase configured, the server keeps ratings, reminder subscriptions and the one-email-per-session record in Postgres using the **secret key** (server only). Those tables have Row Level Security on and no policies, so the browser's publishable key can't touch them. Without Supabase the server uses local files and memory, which is fine for development.
- **Rating links** carry a signed token. The rating is saved only when the person presses Send, so email link scanners can't submit ratings.

## Project structure

```
shared/                 Used by both browser and server
  brand.ts              Names (Ayuda, AnyAdvice), website, app download links, crisis lines
  counsellors.ts        Demo directory, availability (next opening, weekly hours), matching
  mood.ts               Mood scale and colours, feelings, triggers, places, insights and recommendation
  reminders.ts          Reminder intervals and next-reminder timing
server/
  index.ts              Express app and all API routes
  live.ts               Ayuda's system prompt, the find_counsellors tool, token minting
  insights.ts           AI mood summary: request checks, prompt, safety floor on the recommendation
  reminders.ts          Check-in reminders by Web Push: subscriptions, schedule, minute timer
  db.ts                 Supabase connection (secret key), health check, one-email-per-session, account delete
  mail.ts               Session email (HTML and text), sending via Mailtrap or SMTP, dev outbox
  tickets.ts            Signed session tickets and rating tokens
  ratings.ts            Rating validation, storage (Supabase or JSON lines), Care Console summary
  safety.ts             Crisis keyword check and chat validation
  admin-session.ts      Care Console password and signed cookie
  *.test.ts             Node test runner tests
supabase/
  migrations/           Database tables and Row Level Security policies (run once per project)
public/
  sw.js                 Service worker: shows reminder notifications, opens the Mood tab when tapped
  manifest.webmanifest  Install as an app (needed for notifications on iPhone)
  *.png                 App and notification icons
src/
  main.tsx, App.tsx     Entry point, the Talk / Mood check-in tabs, routes (/ and /mood, /talk, /rate, /admin)
  VoicePage.tsx         The session screen and its overlays
  MoodPage.tsx          Mood check-in: scale, face reading, feelings, triggers, place, summary, history,
                        insights and reminder settings
  moodLog.ts            The on-device mood log (localStorage)
  cloud.ts              Optional backup & sync: email sign-in, merge with the device log (no notes)
  reminders.ts          Reminder permission, push subscription, in-page fallback
  Orb.tsx               The three.js particle sphere (session modes, or a mood tint)
  useLiveCall.ts        Gemini Live session: audio, video frames, transcript, tool calls, summary
  audio.ts              Microphone capture (AudioWorklet) and gapless playback
  useCamera.ts          Camera, frame capture, expression loop
  expression.ts         MediaPipe loading and blendshape → expression scoring
  Counsellors.tsx       Cards, profile, suggestions panel, directory, app call to action
  SessionSummary.tsx    End-of-session summary and email form
  RatePage.tsx          /rate page
  ChatPanel.tsx         "Type instead" text chat
  ui.tsx                Icons, AAA logo, tabs, crisis contacts, theme toggle, Sheet dialog
  *.test.ts             Tests for the mood scale, log and sync merge
  styles.css            All styles (plain CSS)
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
| `GEMINI_API_KEY` | Yes | Voice/video sessions and the text chat. Create one in [Google AI Studio](https://aistudio.google.com/apikey). |
| `GEMINI_LIVE_MODEL` | No | Live model. Default `gemini-3.1-flash-live-preview`. |
| `GEMINI_VOICE` | No | Ayuda's voice. Default `Aoede`. |
| `GEMINI_TEXT_MODEL` | No | Text chat model. Default `gemini-flash-latest`. |
| `NIM_API_KEY`, `NIM_MODEL` | No | Use NVIDIA NIM for the text chat instead of Gemini. |
| `MAILTRAP_API_TOKEN` | For real email (recommended) | Sends session emails through the Mailtrap Email API. Create it at [API Tokens](https://mailtrap.io/settings/api-tokens). If set, it takes priority over SMTP. |
| `MAILTRAP_SENDER_EMAIL`, `MAILTRAP_SENDER_NAME` | With Mailtrap | The From address, on a domain you've verified in [Mailtrap Sending Domains](https://mailtrap.io/domains). The default demo sender `hello@demomailtrap.co` only delivers to your own Mailtrap account email. |
| `MAILTRAP_CATEGORY` | No | Category shown in Mailtrap's logs. Default `Session summary`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Alternative to Mailtrap | Any SMTP server. For Gmail, use an App Password with `smtp.gmail.com`, port `465`, `SMTP_SECURE=true`. |
| `PUBLIC_URL` | In production | The app's public address, used for rating links in emails. |
| `ADMIN_PASSWORD` | For `/admin` | At least **12** characters. |
| `SESSION_SECRET` | Yes | Random, at least 32 characters. Signs admin cookies, session tickets and rating links. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | For reminders in production | Web Push keys. Create with `npx web-push generate-vapid-keys`. In development a pair is made automatically in `data/vapid-dev.json`. Without them, reminders only work while the app is open. |
| `VAPID_SUBJECT` | No | Contact for push services: `mailto:…` or your site's `https://` address. |
| `CRON_SECRET` | If the host scales to zero | At least 16 characters. An external scheduler calls `POST /api/reminders/run` with `Authorization: Bearer <CRON_SECRET>` every 5 minutes. |
| `SUPABASE_URL` | In production (recommended) | Your Supabase project URL, `https://<project-ref>.supabase.co`. |
| `SUPABASE_SECRET_KEY` | With Supabase | **Server only.** The `sb_secret_…` key (or the legacy `service_role` key as `SUPABASE_SERVICE_ROLE_KEY`). Stores ratings, reminders and the one-email-per-session record. |
| `SUPABASE_PUBLISHABLE_KEY` | For check-in sync | The `sb_publishable_…` key (or the legacy `anon` key as `SUPABASE_ANON_KEY`). Safe in the browser. Without it, the backup button is hidden. |
| `REMINDERS_FILE` | No | Without Supabase: where reminder subscriptions are saved. Default `data/reminders.json`. |
| `RATINGS_FILE` | No | Without Supabase: where ratings are saved. Default `data/ratings.jsonl`. |
| `PORT` | No | Server port locally (default 8787). Cloud Run sets it. |

Things you are likely to change are in code, in one place:

- **Name, website and app links:** `shared/brand.ts`. `COMPANION_NAME` is used in the UI, emails and Ayuda's prompt. When the app is in the stores, set `APP_STORE_URL` and `PLAY_STORE_URL`, and store buttons replace the "Get the app" link. When anyadvice.org has profile pages, update `counsellorProfileUrl`.
- **Crisis lines:** `CRISIS_LINES` in `shared/brand.ts`.
- **Directory:** `COUNSELLORS` in `shared/counsellors.ts`. Keep the `Counsellor` shape, or map your data into it. Matching, the directory, profiles and emails then work unchanged.
- **Ayuda's behaviour:** `VOICE_SYSTEM_PROMPT` in `server/live.ts`.
- **Mood check-in:** the scale labels and colours (`MOOD_LEVELS`), feelings, triggers (`TRIGGERS`), places (`PLACES`), when extra support appears (`needsSupport`) and the recommendation rules (`recommend`) are in `shared/mood.ts`. Reminder intervals are in `shared/reminders.ts`.

## Set up Supabase (data storage)

Without Supabase the app still runs, but ratings and reminders live in local files, which Cloud Run deletes on every restart, and check-in sync is off.

1. **Create a project** at [supabase.com/dashboard](https://supabase.com/dashboard) → **New project**. Pick a region near your users (e.g. `eu-west-2` London or `eu-central-1` for Ghana) and save the database password somewhere safe.
2. **Create the tables.** Either:
   - **SQL Editor:** paste all of `supabase/migrations/20261206000000_init.sql` and press **Run**; or
   - **CLI:** `npx supabase login`, `npx supabase link --project-ref <project-ref>`, then `npx supabase db push`.
3. **Copy the keys** from **Project Settings → API Keys** into `.env` (and your host's secrets): `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`. Keep the secret key out of the browser, Git and chat.
4. **Set up sign-in** (for check-in sync), under **Authentication**:
   - **URL Configuration:** set **Site URL** to your public address (e.g. `https://helpline.anyadvice.org`) and add **Redirect URLs** `https://helpline.anyadvice.org/mood` and `http://localhost:5175/mood`.
   - **Sign In / Providers → Email:** keep it enabled. Signing in with the code or link also confirms the address.
   - **Emails → Templates → Magic Link:** add the code so people can type it (important on iPhone Home Screen apps, where a link opens Safari instead of the app). For example: `<p>Your AnyAdvice sign-in code is <strong>{{ .Token }}</strong></p><p>Or <a href="{{ .ConfirmationURL }}">sign in on this device</a>.</p>`
   - **Emails → SMTP Settings:** turn on custom SMTP. Supabase's built-in email is only for testing (a few emails an hour). Mailtrap's SMTP works: host `live.smtp.mailtrap.io`, port `587`, user `api`, password = your Mailtrap API token, sender = your verified address.
5. **Restart the server** and open `/admin`. The **Data storage** card should say *Supabase connected · check-in sync on*. `GET /api/health` shows `"storage":"supabase","databaseOk":true`.

Existing local ratings in `data/ratings.jsonl` aren't copied automatically; they were test data in development.

## Scripts

- `npm run dev`: API (watch mode) and Vite dev server together.
- `npm test`: crisis routing, chat validation, voice prompt safety, session tickets, one-email-per-session, rating tokens, counsellor matching, budget handling, availability, directory data, email escaping, admin cookies, the mood scale, support rules, insights and recommendation, the AI summary's safety floor, push address checks, reminder timing, the on-device log, the sync merge (notes never uploaded, deletes on other devices applied) and the local storage fallback.
- `npm run typecheck`: TypeScript check.
- `npm run build`: type-check, then build the client (`dist/client`) and server (`dist/server/index.js`).
- `npm start`: run the built server.
- `GET /api/health`: readiness check. It reports what is configured, never the values.

## Before launch

1. **Clinical review.** Have a qualified mental-health professional review Ayuda's prompt, the crisis wording, the camera check-ins and the referral flow. The keyword crisis check is a safety net, not a risk assessment.
2. **Replace demo data.** Load verified, licensed professionals and real reviews into the directory (ideally from the AnyAdvice platform), and set the real app-store links.
3. **Check the crisis lines** are current for every country you serve.
4. **Privacy and consent.**
   - Voice and video go to Google Gemini. Review Google's data terms; the paid tier differs from the free tier.
   - Publish a privacy notice covering voice, video, on-device expression reading, emailed transcripts, and mood check-ins kept in the browser.
   - Facial expression reading can be sensitive. Keep it opt-in, as it is now.
5. **Email.** Verify a sending domain you control in Mailtrap (it gives you the SPF/DKIM records), set `MAILTRAP_API_TOKEN` and `MAILTRAP_SENDER_EMAIL`, and set `PUBLIC_URL`. Watch delivery in [Mailtrap Email Logs](https://mailtrap.io/sending/email_logs).
6. **Storage.** Set up Supabase ([steps above](#set-up-supabase-data-storage)) so ratings, reminders and the one-email-per-session check survive restarts and work across several instances. Add check-in backup to your privacy notice (email address and check-ins without notes, stored in Supabase), and choose a Supabase region that suits your data-protection obligations (e.g. Ghana's Data Protection Act).
7. **Secrets.** Use the host's secret manager, a strong admin password, and rotate any key that was exposed.
8. **Deploy (Google Cloud Run):**
   - Create the service from this folder.
   - Map `GEMINI_API_KEY`, `MAILTRAP_API_TOKEN`, `ADMIN_PASSWORD`, `SESSION_SECRET`, `VAPID_PRIVATE_KEY` and `CRON_SECRET` from Secret Manager.
   - Reminders need a running server: set **minimum instances to 1**, or create a Cloud Scheduler job that calls `POST /api/reminders/run` every 5 minutes with the `CRON_SECRET` bearer header. Set the other variables as plain environment variables.
   - Allow unauthenticated access so people can open `/`; `/admin` keeps its own password.
9. **Verify after deploying.** Log a mood check-in (try **Read my expression**), open **Insights** and **Write my summary**, turn on reminders and **Send a test**, and use **Talk to Ayuda about this**. Run a voice session, turn the camera on, ask for a counsellor, end the session, send the email, rate it, and check `/admin`. Confirm no API key appears in the browser's developer tools. Set budget alerts in Google Cloud.
