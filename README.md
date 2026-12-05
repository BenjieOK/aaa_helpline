# Mindful Support

A standalone, anonymous-first **voice** wellbeing companion, modelled on the ASPEX Info Booth call experience. The client is a full-screen "call" with **Mira**: a floating, breathing particle sphere (three.js) that ripples while you speak and while Mira replies. It uses Google's Gemini Live API for real-time, interruptible speech with live captions. A "Type instead" text chat (NVIDIA NIM) is still available.

The client is at `/`. The password-protected service console is at `/admin`.

### How a call works

1. The browser asks `POST /api/live-token`. The server uses `GEMINI_API_KEY` to mint a **single-use token** that is valid for 60 seconds to start one session (30 minutes max). The model, voice and system prompt are locked into the token, so the browser cannot change Mira's instructions. Unlike the reference app, the real API key never reaches the browser.
2. The browser connects straight to Gemini Live with that token. Mic audio is streamed as 16 kHz PCM; Mira's 24 kHz audio is played back and drives the sphere.
3. Input and output transcripts appear as captions. If the person's words match the crisis check in `server/safety.ts`, the crisis contacts sheet opens on screen. The model is also instructed to refer to emergency help and crisis lines.

Key files: `src/VoicePage.tsx` (screen), `src/Orb.tsx` (sphere), `src/useLiveCall.ts` (session), `src/audio.ts` (mic and playback), `server/live.ts` (prompt and token).

## Run it locally

1. Install Node.js 20.19 or newer.
2. In this folder, run `npm install`.
3. Copy `.env.example` to `.env`.
4. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey) and put it in `GEMINI_API_KEY`. Optionally, for "Type instead", create an NVIDIA API key at [NVIDIA Build](https://build.nvidia.com/) and put it in `NIM_API_KEY`.
5. Set `ADMIN_PASSWORD` to a unique password and `SESSION_SECRET` to a random value at least 32 characters long. Keep these values private.
6. Run `npm run dev`. Open the client at `http://localhost:5175/` (microphones need `localhost` or HTTPS) and the admin console at `http://localhost:5175/admin`.

The API key is used only by the server. It is never sent to the browser. The default model is `meta/llama-3.3-70b-instruct`; set `NIM_MODEL` if you choose a different model available to your NVIDIA account.

## Before hosting

1. **Review the safety copy.** Ask a qualified mental-health professional to review the assistant prompt, crisis wording, and referral links. This is a supportive demo, not therapy, diagnosis, medical advice, or emergency care. Its keyword crisis check is not a clinical risk assessment.
2. **Choose where to offer it.** Replace or supplement the emergency and helpline links for the countries you serve. Check every local phone number and service is current.
3. **Check privacy and consent.** The browser keeps the conversation in memory until the chat is closed; the app does not store transcripts for later. Voice is streamed to Google Gemini (and typed messages to NVIDIA NIM) to generate replies. Before any real use, review Google's and NVIDIA's current service terms and data handling (the Gemini paid tier has different data-use terms from the free tier) and your legal obligations. Publish a privacy notice and get appropriate consent. Do not collect names or other identifying details in this demo.
4. **Create production secrets.** Put `NIM_API_KEY`, `ADMIN_PASSWORD`, and `SESSION_SECRET` in the hosting provider's secret manager. Do not commit `.env`, put secrets in frontend variables, or share them with interview users. Use a unique admin password and rotate exposed keys.
5. **Build and check.** Run `npm test`, `npm run typecheck`, and `npm run build`.
6. **Deploy the standalone folder.** Google Cloud Run is a simple fit (and matches the reference site's hosting style):
   - Create/select a Google Cloud project, enable billing, and enable Cloud Run.
   - In Secret Manager, create secrets named `GEMINI_API_KEY`, `NIM_API_KEY` (optional), `ADMIN_PASSWORD`, and `SESSION_SECRET`. Give the Cloud Run runtime service account the **Secret Manager Secret Accessor** role.
   - Create a Cloud Run service from this folder's source. Map those secrets into the service as environment variables and set `NIM_MODEL` to `meta/llama-3.3-70b-instruct`.
   - Allow unauthenticated access to the service so clients can open `/`. The `/admin` page still requires the separate admin password. Cloud Run supplies `PORT`; the server listens on it.
7. **Verify after deployment.** Open `/`, test a normal conversation, test the crisis support response, check `/admin` sign-in and sign-out, and confirm the API key is not visible in browser developer tools. Set a usage budget/alerts in NVIDIA Build and Cloud Billing.

No database, email service, or analytics integration is required for this demo. The admin console reports configuration only; it does not expose conversations. Add a privacy-reviewed database, consent/retention controls, a professional escalation workflow, and production-grade authentication before storing or handling real client records. Do not market the demo as a clinical service.

## Helpful checks

- `npm test` — crisis routing, request validation, voice config/prompt safety, and admin session tests.
- `npm run typecheck` — TypeScript check.
- `npm run build` — type-check and create the production client/server bundles.
- `GET /api/health` — basic service readiness; never returns secret values.
