# AnyAdvice Helpline (AAA)

A voice and video wellbeing companion for AnyAdvice. People open the page, press **Start session** and talk out loud with **Ayuda**, an AI companion. They can turn on their camera so Ayuda can see how they seem. A floating particle sphere breathes while she listens and ripples while she speaks.

Ayuda listens, reflects back what she hears and suggests small coping steps. When someone wants professional help, she recommends counsellors and therapists from the AnyAdvice directory and points them to the AnyAdvice app to review profiles and book. At the end of a session, the person can get an email with the transcript and a short survey to rate the session.

Ayuda is an AI companion, **not** a therapist, doctor or emergency service. This is a demo. See [Before launch](#before-launch).

| Path | What it is |
| --- | --- |
| `/` | The session screen with Ayuda |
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
End session → POST /api/session/email ───▶ check ticket, one email per session ──▶ SMTP
Email link /rate → POST /api/ratings ────▶ verify signed token → data/ratings.jsonl
```

- **Secrets stay on the server.** The browser gets only a single-use token. It must open a session within 60 seconds, and the session lasts at most 30 minutes. Ayuda's model, voice, prompt and tools are locked into the token, so a browser cannot change them.
- **No conversation storage.** Captions live in the browser tab. A transcript passes through the server only when the person asks to email it, and is not kept.
- **Email abuse protection.** Sending needs the signed session ticket from that session. Each session can send one email, and requests are rate limited.
- **Rating links** carry a signed token. The rating is saved only when the person presses Send, so email link scanners can't submit ratings.

## Project structure

```
shared/                 Used by both browser and server
  brand.ts              Names (Ayuda, AnyAdvice), website, app download links, crisis lines
  counsellors.ts        Demo directory, availability (next opening, weekly hours), matching
server/
  index.ts              Express app and all API routes
  live.ts               Ayuda's system prompt, the find_counsellors tool, token minting
  mail.ts               Session email (HTML and text), SMTP sending, dev outbox
  tickets.ts            Signed session tickets and rating tokens
  ratings.ts            Rating validation, storage (JSON lines), Care Console summary
  safety.ts             Crisis keyword check and chat validation
  admin-session.ts      Care Console password and signed cookie
  *.test.ts             Node test runner tests
src/
  main.tsx, App.tsx     Entry point and routes (/, /rate, /admin and the Care Console)
  VoicePage.tsx         The session screen and its overlays
  Orb.tsx               The three.js particle sphere
  useLiveCall.ts        Gemini Live session: audio, video frames, transcript, tool calls, summary
  audio.ts              Microphone capture (AudioWorklet) and gapless playback
  useCamera.ts          Camera, frame capture, expression loop
  expression.ts         MediaPipe loading and blendshape → expression scoring
  Counsellors.tsx       Cards, profile, suggestions panel, directory, app call to action
  SessionSummary.tsx    End-of-session summary and email form
  RatePage.tsx          /rate page
  ChatPanel.tsx         "Type instead" text chat
  ui.tsx                Icons, AAA logo, theme toggle, Sheet dialog
  styles.css            All styles (plain CSS)
```

Every source file starts with a comment that explains what it does.

## Run it locally

1. Install Node.js 20.19 or newer, then run `npm install`.
2. Copy `.env.example` to `.env` and fill it in (see [Configuration](#configuration)). You need at least `GEMINI_API_KEY`.
3. Run `npm run dev`. Open `http://localhost:5175/`. Microphones and cameras need `localhost` or HTTPS.

Without SMTP, development builds save each email to `data/outbox/` as an HTML file, and the summary tells you so.

## Configuration

All settings are environment variables (`.env` locally, the host's secret manager in production).

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes | Voice/video sessions and the text chat. Create one in [Google AI Studio](https://aistudio.google.com/apikey). |
| `GEMINI_LIVE_MODEL` | No | Live model. Default `gemini-3.1-flash-live-preview`. |
| `GEMINI_VOICE` | No | Ayuda's voice. Default `Aoede`. |
| `GEMINI_TEXT_MODEL` | No | Text chat model. Default `gemini-flash-latest`. |
| `NIM_API_KEY`, `NIM_MODEL` | No | Use NVIDIA NIM for the text chat instead of Gemini. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | For real email | Mail server. For Gmail, use an App Password with `smtp.gmail.com`, port `465`, `SMTP_SECURE=true`. |
| `PUBLIC_URL` | In production | The app's public address, used for rating links in emails. |
| `ADMIN_PASSWORD` | For `/admin` | At least **12** characters. |
| `SESSION_SECRET` | Yes | Random, at least 32 characters. Signs admin cookies, session tickets and rating links. |
| `RATINGS_FILE` | No | Where ratings are saved. Default `data/ratings.jsonl`. |
| `PORT` | No | Server port locally (default 8787). Cloud Run sets it. |

Things you are likely to change are in code, in one place:

- **Name, website and app links:** `shared/brand.ts`. `COMPANION_NAME` is used in the UI, emails and Ayuda's prompt. When the app is in the stores, set `APP_STORE_URL` and `PLAY_STORE_URL`, and store buttons replace the "Get the app" link. When anyadvice.org has profile pages, update `counsellorProfileUrl`.
- **Crisis lines:** `CRISIS_LINES` in `shared/brand.ts`.
- **Directory:** `COUNSELLORS` in `shared/counsellors.ts`. Keep the `Counsellor` shape, or map your data into it. Matching, the directory, profiles and emails then work unchanged.
- **Ayuda's behaviour:** `VOICE_SYSTEM_PROMPT` in `server/live.ts`.

## Scripts

- `npm run dev`: API (watch mode) and Vite dev server together.
- `npm test`: crisis routing, chat validation, voice prompt safety, session tickets, one-email-per-session, rating tokens, counsellor matching, budget handling, availability, directory data, email escaping and admin cookies.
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
   - Publish a privacy notice covering voice, video, on-device expression reading, and emailed transcripts.
   - Facial expression reading can be sensitive. Keep it opt-in, as it is now.
5. **Email.** Configure SMTP with a sending domain you control (SPF/DKIM), and set `PUBLIC_URL`.
6. **Storage.** Ratings are a local file. On Cloud Run the disk is temporary, so move ratings to a database. The one-email-per-session check is in memory, so use a shared store if you run several instances.
7. **Secrets.** Use the host's secret manager, a strong admin password, and rotate any key that was exposed.
8. **Deploy (Google Cloud Run):**
   - Create the service from this folder.
   - Map `GEMINI_API_KEY`, `SMTP_PASS`, `ADMIN_PASSWORD` and `SESSION_SECRET` from Secret Manager. Set the other variables as plain environment variables.
   - Allow unauthenticated access so people can open `/`; `/admin` keeps its own password.
9. **Verify after deploying.** Run a voice session, turn the camera on, ask for a counsellor, end the session, send the email, rate it, and check `/admin`. Confirm no API key appears in the browser's developer tools. Set budget alerts in Google Cloud.
