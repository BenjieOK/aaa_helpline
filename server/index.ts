/**
 * AnyAdvice Helpline server (Express).
 *
 * Serves the built React app and a small JSON API:
 *   POST /api/live-token      single-use Gemini Live token + signed session ticket (starts a voice/video session)
 *   POST /api/session/email   end-of-session email: rating survey, suggested counsellors, optional transcript
 *   POST /api/ratings         saves a 1–5 rating from the survey link
 *   POST /api/chat            "Type instead" text chat (NVIDIA NIM if configured, otherwise Gemini)
 *   POST /api/admin/login · GET /api/admin/status · POST /api/admin/logout   Care Console
 *   GET  /api/health          readiness check (never returns secrets)
 *
 * Secrets (GEMINI_API_KEY, SMTP_*, ADMIN_PASSWORD, SESSION_SECRET) are read from
 * the environment and never sent to the browser. Conversations are not stored.
 */
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { GoogleGenAI } from '@google/genai';
import { generateText } from 'ai';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { resolve } from 'node:path';
import {
  adminCookieHeader,
  clearAdminCookieHeader,
  createAdminCookie,
  getAdminCookie,
  isAdminConfigured,
  isValidAdminCookie,
  verifyPassword,
} from './admin-session.js';
import { BRAND, COMPANION_NAME } from '../shared/brand.js';
import { counsellorsById } from '../shared/counsellors.js';
import { createLiveToken, LIVE_MODEL, LIVE_VOICE } from './live.js';
import { buildSessionEmail, isEmailConfigured, parseTranscript, sendEmail } from './mail.js';
import { parseRating, ratingSummary, saveRating } from './ratings.js';
import { claimSessionEmail, newSessionTicket, ratingToken, readRatingToken, readSessionTicket } from './tickets.js';
import { CRISIS_RESPONSE, isCrisisMessage, parseChatMessages } from './safety.js';

/** Instructions for the "Type instead" text chat (the voice prompt lives in live.ts). */
const TEXT_SYSTEM_PROMPT = [
  `You are ${COMPANION_NAME}, a warm, careful wellbeing companion from ${BRAND.product}. You are not a therapist, doctor, or emergency service.`,
  `If someone wants professional help, tell them they can browse counsellors and therapists in this app and download the ${BRAND.org} app from ${BRAND.website} to review full profiles and book.`,
  'Listen without judgement. Use plain, kind language and short, thoughtful replies. Reflect what the person says before offering ideas.',
  'Ask at most one gentle question at a time. Offer practical, low-risk coping ideas only when relevant, and never make promises about outcomes.',
  'Do not diagnose, prescribe, claim to provide treatment, or tell someone to stop professional care. Encourage a qualified professional when appropriate.',
  'Never present yourself as human. Do not foster dependence or suggest that you replace trusted people or professional support.',
  'If someone may be in immediate danger, encourage local emergency services or a trusted person nearby. Do not claim to monitor or contact anyone.',
  'Avoid asking for identifying or medical details. If asked for a diagnosis, explain your limits and suggest talking with a qualified professional.',
].join(' ');

const app = express();
const PORT = Number(process.env.PORT || 8787);
const MODEL = process.env.NIM_MODEL || 'meta/llama-3.3-70b-instruct';
const GEMINI_TEXT_MODEL = process.env.GEMINI_TEXT_MODEL || 'gemini-flash-latest';
const SESSION_SECRET = process.env.SESSION_SECRET || '';
const isProduction = process.env.NODE_ENV === 'production';

if (isProduction) app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

/* Rate limits per IP address, so the AI, email and sign-in endpoints can't be abused. */
const chatLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'You have sent a few messages quickly. Please pause for a minute and try again.' },
});

const liveTokenLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: 6,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'You have started several calls in a short time. Please wait a few minutes and try again.' },
});

const emailLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 4,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many email requests. Please wait a few minutes and try again.' },
});

const ratingLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many ratings sent. Please try again later.' },
});

const EMAIL_PATTERN = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;

/** The address people open the app at, for links in emails. */
function publicOrigin(request: Request): string {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
  return `${request.protocol}://${request.get('host')}`;
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please wait 15 minutes before trying again.' },
});

/** True when the request carries a valid, unexpired Care Console cookie. */
function hasAdminSession(request: Request): boolean {
  return isAdminConfigured()
    && isValidAdminCookie(getAdminCookie(request.headers.cookie), SESSION_SECRET);
}

function requireAdmin(request: Request, response: Response, next: NextFunction): void {
  if (!hasAdminSession(request)) {
    response.status(401).json({ error: 'Admin sign-in required.' });
    return;
  }
  next();
}

/** Readiness check for hosting. Reports what is configured, never the values. */
app.get('/api/health', (_request, response) => {
  response.json({
    ok: true,
    voiceConfigured: Boolean(process.env.GEMINI_API_KEY),
    nvidiaConfigured: Boolean(process.env.NIM_API_KEY),
  });
});

/**
 * Starts a session: mints a single-use Gemini Live token (config locked on the
 * server) and a signed ticket that allows one end-of-session email.
 */
app.post('/api/live-token', liveTokenLimiter, async (_request, response) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    response.status(503).json({ error: 'Voice calls are not configured yet. Please contact the service owner.' });
    return;
  }
  try {
    response.setHeader('Cache-Control', 'no-store');
    const token = await createLiveToken(apiKey);
    // A ticket lets this browser request one end-of-session email for this call.
    const ticket = SESSION_SECRET.length >= 32 ? newSessionTicket(SESSION_SECRET).ticket : null;
    response.json({ token, model: LIVE_MODEL, ticket });
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Unknown provider error';
    console.error(`Gemini token request failed: ${detail}`);
    response.status(502).json({ error: 'The voice service could not start a call right now. Please try again in a moment.' });
  }
});

/**
 * Sends the end-of-session email. Requires the session ticket, allows one email
 * per session, validates the address and transcript, and never stores either.
 */
app.post('/api/session/email', emailLimiter, async (request, response) => {
  const body = (request.body ?? {}) as Record<string, unknown>;
  const sessionId = SESSION_SECRET.length >= 32 ? readSessionTicket(body.ticket, SESSION_SECRET) : null;
  if (!sessionId) {
    response.status(400).json({ error: 'This session can no longer send an email. Please start a new session.' });
    return;
  }
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    response.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  const transcript = body.includeTranscript === true ? parseTranscript(body.transcript) : null;
  if (body.includeTranscript === true && !transcript) {
    response.status(400).json({ error: 'The transcript could not be read. Try again without it.' });
    return;
  }
  const durationSec = typeof body.durationSec === 'number' && body.durationSec >= 0 ? Math.min(body.durationSec, 4 * 3600) : 0;
  const startedAt = typeof body.startedAt === 'number' && Number.isFinite(body.startedAt) ? new Date(body.startedAt) : new Date();
  if (!process.env.SMTP_HOST && isProduction) {
    response.status(503).json({ error: 'Email is not set up on this service yet.' });
    return;
  }
  if (!claimSessionEmail(sessionId)) {
    response.status(409).json({ error: 'An email has already been sent for this session.' });
    return;
  }

  const rate = ratingToken(sessionId, SESSION_SECRET);
  const origin = publicOrigin(request);
  const message = buildSessionEmail({
    startedAt,
    durationSec,
    rateUrl: (score) => `${origin}/rate?t=${encodeURIComponent(rate)}&s=${score}`,
    counsellors: counsellorsById(body.counsellorIds),
    transcript,
  });
  try {
    const delivery = await sendEmail({ to: email, ...message });
    response.json({ sent: true, delivery });
  } catch (error) {
    console.error('Session email failed:', error instanceof Error ? error.message : 'Unknown error');
    response.status(502).json({ error: 'The email could not be sent right now. Please try again later.' });
  }
});

/** Saves a rating from the survey link. The token proves it came from a real session email. */
app.post('/api/ratings', ratingLimiter, async (request, response) => {
  const sessionId = SESSION_SECRET.length >= 32 ? readRatingToken(request.body?.token, SESSION_SECRET) : null;
  const rating = parseRating(request.body);
  if (!sessionId || !rating) {
    response.status(400).json({ error: 'This rating link is not valid.' });
    return;
  }
  try {
    await saveRating({ sessionId, ...rating, at: new Date().toISOString() });
    response.json({ saved: true });
  } catch (error) {
    console.error('Saving rating failed:', error instanceof Error ? error.message : 'Unknown error');
    response.status(500).json({ error: 'Your rating could not be saved. Please try again.' });
  }
});

/**
 * "Type instead" chat. Crisis messages get a fixed reply without calling the AI.
 * Uses NVIDIA NIM when NIM_API_KEY is set, otherwise Gemini (GEMINI_TEXT_MODEL).
 */
app.post('/api/chat', chatLimiter, async (request, response) => {
  const messages = parseChatMessages(request.body?.messages);
  if (!messages) {
    response.status(400).json({ error: 'Please send a valid message with no more than 12 messages in the conversation.' });
    return;
  }

  const latestUserMessage = messages.at(-1)?.content || '';
  if (isCrisisMessage(latestUserMessage)) {
    response.json({ reply: CRISIS_RESPONSE, crisis: true });
    return;
  }

  if (!process.env.NIM_API_KEY && !process.env.GEMINI_API_KEY) {
    response.status(503).json({ error: 'The AI service is not configured yet. Please contact the service owner.' });
    return;
  }

  if (!process.env.NIM_API_KEY) {
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { apiVersion: 'v1beta' } });
      const result = await ai.models.generateContent({
        model: GEMINI_TEXT_MODEL,
        contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        config: { systemInstruction: TEXT_SYSTEM_PROMPT, maxOutputTokens: 600 },
      });
      if (!result.text) throw new Error('Empty reply');
      response.json({ reply: result.text });
    } catch (error) {
      console.error(`Gemini text request failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
      response.status(502).json({ error: 'The AI service could not respond right now. Please try again in a moment.' });
    }
    return;
  }

  const nim = createOpenAICompatible({
    name: 'nvidia-nim',
    apiKey: process.env.NIM_API_KEY,
    baseURL: 'https://integrate.api.nvidia.com/v1',
  });

  try {
    const result = await generateText({
      model: nim.chatModel(MODEL),
      system: TEXT_SYSTEM_PROMPT,
      messages,
      maxOutputTokens: 400,
    });

    response.json({ reply: result.text });
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Unknown provider error';
    console.error(`NVIDIA NIM request failed: ${detail}`);
    response.status(502).json({ error: 'The AI service could not respond right now. Please try again in a moment.' });
  }
});

/* Care Console sign-in, status and sign-out. */
app.post('/api/admin/login', loginLimiter, (request, response) => {
  if (!isAdminConfigured()) {
    response.status(503).json({ error: 'Admin sign-in is not configured. Set an ADMIN_PASSWORD of at least 12 characters and a SESSION_SECRET of at least 32 characters on the server.' });
    return;
  }

  if (!verifyPassword(request.body?.password)) {
    response.status(401).json({ error: 'That password did not match. Please try again.' });
    return;
  }

  response.setHeader('Set-Cookie', adminCookieHeader(createAdminCookie(SESSION_SECRET), isProduction));
  response.json({ authenticated: true });
});

app.get('/api/admin/status', requireAdmin, async (_request, response) => {
  response.json({
    voiceConfigured: Boolean(process.env.GEMINI_API_KEY),
    voiceModel: LIVE_MODEL,
    textModel: process.env.NIM_API_KEY ? MODEL : GEMINI_TEXT_MODEL,
    emailConfigured: isEmailConfigured(),
    ratings: await ratingSummary(),
    voiceName: LIVE_VOICE,
    nvidiaConfigured: Boolean(process.env.NIM_API_KEY),
    model: MODEL,
    adminConfigured: Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length >= 12),
    sessionSecretConfigured: SESSION_SECRET.length >= 32,
    conversationStorage: 'Not stored',
  });
});

app.post('/api/admin/logout', (_request, response) => {
  response.setHeader('Set-Cookie', clearAdminCookieHeader(isProduction));
  response.json({ authenticated: false });
});

app.use('/api', (_request, response) => {
  response.status(404).json({ error: 'API route not found.' });
});

/* Serve the built React app; any non-API path returns index.html (client-side routes /, /rate, /admin). */
const clientDirectory = resolve(process.cwd(), 'dist/client');
app.use(express.static(clientDirectory, { index: false }));
app.get(/.*/, (_request, response) => {
  response.sendFile(resolve(clientDirectory, 'index.html'));
});

/** Last-resort error handler: friendly JSON errors, no stack traces to the browser. */
app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
  const status = typeof error === 'object'
    && error !== null
    && 'status' in error
    && typeof error.status === 'number'
    ? error.status
    : undefined;

  if (status === 413) {
    response.status(413).json({ error: 'The request is too large. Please shorten your message and try again.' });
    return;
  }
  if (error instanceof SyntaxError || status === 400) {
    response.status(400).json({ error: 'The request could not be read. Please try again.' });
    return;
  }
  console.error('Unhandled server error:', error instanceof Error ? error.message : 'Unknown error');
  response.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`AnyAdvice Helpline listening on port ${PORT}`);
});
