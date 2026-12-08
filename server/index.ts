/**
 * AnyAdvice Helpline server (Express).
 *
 * Serves the built React app and a small JSON API:
 *   POST /api/live-token      single-use Gemini Live token + signed session ticket (starts a voice/video session)
 *   POST /api/session/email   end-of-session email: rating survey, suggested counsellors, optional transcript
 *   POST /api/ratings         saves a 1–5 rating from the survey link
 *   POST /api/feedback        saves a rating and review from the end of a session or check-in
 *   POST /api/activity        records session metadata for analytics (never content or notes; see activity.ts)
 *   POST /api/chat            "Type instead" text chat (NVIDIA NIM if configured, otherwise Gemini)
 *   POST /api/mood/insights   AI summary of the person's mood check-ins for a period (not stored)
 *   GET  /api/reminders/config · POST /api/reminders · POST /api/reminders/remove · POST /api/reminders/test
 *                             check-in reminders by Web Push (see reminders.ts)
 *   POST /api/reminders/run   sends due reminders; for an external scheduler (Bearer CRON_SECRET)
 *   POST /api/admin/login · GET /api/admin/status · POST /api/admin/logout   Care Console
 *   GET  /api/admin/analytics?days= · POST /api/admin/analytics/summary · GET /api/admin/sessions.csv
 *   GET · PUT · DELETE /api/admin/settings   AI models and voice (settings.ts)
 *   GET  /api/config          public settings for the browser (Supabase URL + publishable key)
 *   POST /api/account/delete  deletes a check-in sync account and its backup (Bearer Supabase access token)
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
import { counsellorsById } from '../shared/counsellors.js';
import { createLiveToken } from './live.js';
import { getSettings, listModels, parseSettings, resetSettings, saveSettings, VOICES, defaultSettings } from './settings.js';
import { forgetEmail, parseActivity, readActivity, saveActivity } from './activity.js';
import { computeAnalytics } from './analytics.js';
import { writeAdminBrief } from './admin-summary.js';
import { buildSessionEmail, emailProvider, isEmailConfigured, parseTranscript, sendEmail } from './mail.js';
import { parseRating, ratingSummary, readRatings, saveRating, type RatingKind } from './ratings.js';
import { checkDatabase, claimSessionEmail, deleteAccount, releaseSessionEmail, publicSupabaseConfig, storageProvider } from './db.js';
import { newSessionTicket, ratingToken, readRatingToken, readSessionTicket } from './tickets.js';
import { detectRisk, parseChatMessages, RISK_RESPONSES } from './safety.js';
import { textInstructions } from './companion.js';
import { generateInsight, parseInsightRequest } from './insights.js';
import {
  initReminders, parseSubscription, reminderCount, remindersEnabled, remindersPublicKey,
  removeReminder, runDueReminders, saveReminder, sendTestReminder, startReminderLoop,
} from './reminders.js';

/** Instructions for the "Type instead" text chat; shares Ayuda's practice guide with the voice prompt (companion.ts). */
const TEXT_SYSTEM_PROMPT = textInstructions();

const app = express();
const PORT = Number(process.env.PORT || 8787);
const SESSION_SECRET = process.env.SESSION_SECRET || '';
const isProduction = process.env.NODE_ENV === 'production';

if (isProduction) app.set('trust proxy', 1);
app.disable('x-powered-by');
// Small request bodies everywhere, except the session email, which can carry a
// long transcript (parseTranscript allows up to 100,000 characters).
const SESSION_EMAIL_PATH = '/api/session/email';
const smallJson = express.json({ limit: '32kb' });
app.use((request, response, next) => (request.path === SESSION_EMAIL_PATH ? next() : smallJson(request, response, next)));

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

const insightLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'You have asked for several summaries quickly. Please try again in a few minutes.' },
});

const reminderLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many reminder changes. Please try again in a few minutes.' },
});

const activityLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests.' },
});

const adminAiLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 12,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'You have asked for several summaries quickly. Please try again in a few minutes.' },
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
app.get('/api/health', async (_request, response) => {
  const storage = storageProvider();
  const database = storage === 'supabase' ? await checkDatabase() : null;
  response.json({
    ok: true,
    voiceConfigured: Boolean(process.env.GEMINI_API_KEY),
    nvidiaConfigured: Boolean(process.env.NIM_API_KEY),
    storage,
    databaseOk: database ? database.ok : null,
    syncAvailable: publicSupabaseConfig() !== null,
  });
});

/**
 * Public settings for the browser: the Supabase URL and publishable key for
 * optional check-in sync (safe to share; Row Level Security protects the data).
 */
app.get('/api/config', (_request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.json({ supabase: publicSupabaseConfig() });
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
    const settings = await getSettings();
    const token = await createLiveToken(apiKey, { model: settings.liveModel, voice: settings.voiceName });
    // A ticket lets this browser request one end-of-session email for this call.
    const ticket = SESSION_SECRET.length >= 32 ? newSessionTicket(SESSION_SECRET).ticket : null;
    response.json({ token, model: settings.liveModel, ticket });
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
app.post(SESSION_EMAIL_PATH, emailLimiter, express.json({ limit: '400kb' }), async (request, response) => {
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
  // The browser says when the session started; only accept a time in the last few hours.
  const now = Date.now();
  const startedAt = typeof body.startedAt === 'number' && body.startedAt <= now && body.startedAt > now - 6 * 3600_000 ? new Date(body.startedAt) : new Date(now);
  if (!isEmailConfigured() && isProduction) {
    response.status(503).json({ error: 'Email is not set up on this service yet.' });
    return;
  }
  let claimed = false;
  try {
    claimed = await claimSessionEmail(sessionId);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Session email claim failed');
    response.status(503).json({ error: 'The email could not be sent right now. Please try again later.' });
    return;
  }
  if (!claimed) {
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
    policyUrl: `${origin}/safeguarding`,
  });
  try {
    const delivery = await sendEmail({ to: email, ...message });
    response.json({ sent: true, delivery });
  } catch (error) {
    // Nothing was sent, so let the person try again for this session.
    await releaseSessionEmail(sessionId).catch(() => undefined);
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

const RATING_KINDS: RatingKind[] = ['talk', 'chat', 'mood'];
const CLIENT_ID = /^[\w-]{8,64}$/;

/**
 * Rating and review from the card at the end of a session or check-in. A voice
 * session is identified by its signed ticket; a check-in or chat by its own id.
 */
app.post('/api/feedback', ratingLimiter, async (request, response) => {
  const body = (request.body ?? {}) as Record<string, unknown>;
  const rating = parseRating(body);
  const kind = body.kind as RatingKind;
  const ticketId = SESSION_SECRET.length >= 32 && body.ticket ? readSessionTicket(body.ticket, SESSION_SECRET) : null;
  const sessionId = ticketId ?? (typeof body.id === 'string' && CLIENT_ID.test(body.id) ? body.id : null);
  if (!rating || !RATING_KINDS.includes(kind) || !sessionId) {
    response.status(400).json({ error: 'Please choose from 1 to 5 stars.' });
    return;
  }
  const clientId = typeof body.clientId === 'string' && CLIENT_ID.test(body.clientId) ? body.clientId : undefined;
  const email = typeof body.email === 'string' && body.email.length <= 254 && EMAIL_PATTERN.test(body.email.trim()) ? body.email.trim().toLowerCase() : undefined;
  try {
    await saveRating({ sessionId, ...rating, kind, clientId, email, at: new Date().toISOString() });
    response.json({ saved: true });
  } catch (error) {
    console.error('Saving feedback failed:', error instanceof Error ? error.message : 'Unknown error');
    response.status(500).json({ error: 'Your feedback could not be saved. Please try again.' });
  }
});

/**
 * Session metadata for the Care Console (see activity.ts): when, how long, and
 * a few fixed facts. Never conversation content or notes.
 */
app.post('/api/activity', activityLimiter, async (request, response) => {
  const body = (request.body ?? {}) as Record<string, unknown>;
  const ticketId = body.kind === 'talk' && SESSION_SECRET.length >= 32 && body.ticket ? readSessionTicket(body.ticket, SESSION_SECRET) : null;
  const activity = parseActivity(body, Date.now(), ticketId);
  if (!activity) {
    response.status(400).json({ error: 'Invalid record.' });
    return;
  }
  try {
    await saveActivity(activity);
    response.status(204).end();
  } catch (error) {
    console.error('Saving activity failed:', error instanceof Error ? error.message : 'Unknown error');
    response.status(503).json({ error: 'Not saved.' });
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
  const risk = detectRisk(latestUserMessage);
  if (risk) {
    response.json({ reply: RISK_RESPONSES[risk], crisis: true, risk });
    return;
  }

  if (!process.env.NIM_API_KEY && !process.env.GEMINI_API_KEY) {
    response.status(503).json({ error: 'The AI service is not configured yet. Please contact the service owner.' });
    return;
  }

  const settings = await getSettings();
  if (settings.textProvider === 'gemini' || !process.env.NIM_API_KEY) {
    if (!process.env.GEMINI_API_KEY) {
      response.status(503).json({ error: 'The AI service is not configured yet. Please contact the service owner.' });
      return;
    }
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { apiVersion: 'v1beta' } });
      const result = await ai.models.generateContent({
        model: settings.textModel,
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
      model: nim.chatModel(settings.nimModel),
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

/**
 * AI summary of mood check-ins. The browser sends check-ins without notes;
 * nothing is stored. The recommendation can't be less cautious than the
 * rule-based one (see insights.ts).
 */
app.post('/api/mood/insights', insightLimiter, async (request, response) => {
  const parsed = parseInsightRequest(request.body);
  if (!parsed) {
    response.status(400).json({ error: 'Please send between 1 and 150 check-ins.' });
    return;
  }
  if (!process.env.GEMINI_API_KEY) {
    response.status(503).json({ error: 'AI summaries are not set up yet. Your patterns below still work.' });
    return;
  }
  try {
    const { insight } = await generateInsight(parsed, process.env.GEMINI_API_KEY, (await getSettings()).insightsModel);
    response.setHeader('Cache-Control', 'no-store');
    response.json(insight);
  } catch (error) {
    console.error(`Mood insight failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    response.status(502).json({ error: 'The summary could not be written right now. Please try again in a moment.' });
  }
});

/* Check-in reminders by Web Push. Only the push address and schedule are stored, no mood data. */
app.get('/api/reminders/config', (_request, response) => {
  response.json({ enabled: remindersEnabled(), publicKey: remindersPublicKey() });
});

app.post('/api/reminders', reminderLimiter, async (request, response) => {
  if (!remindersEnabled()) {
    response.status(503).json({ error: 'Reminders are not set up on this server yet.' });
    return;
  }
  const subscription = parseSubscription(request.body?.subscription);
  if (!subscription) {
    response.status(400).json({ error: "This browser's notification address wasn't accepted." });
    return;
  }
  try {
    const nextAt = await saveReminder(subscription, request.body?.schedule);
    if (nextAt === null) {
      response.status(400).json({ error: 'Please choose a valid reminder schedule.' });
      return;
    }
    response.json({ nextAt });
  } catch {
    response.status(503).json({ error: 'Reminders could not be saved right now. Please try again later.' });
  }
});

app.post('/api/reminders/remove', reminderLimiter, async (request, response) => {
  const endpoint = request.body?.endpoint;
  try {
    if (typeof endpoint === 'string') await removeReminder(endpoint);
    response.json({ removed: true });
  } catch {
    response.status(503).json({ error: 'Reminders could not be turned off right now. Please try again later.' });
  }
});

app.post('/api/reminders/test', reminderLimiter, async (request, response) => {
  const endpoint = request.body?.endpoint;
  const sent = typeof endpoint === 'string' && await sendTestReminder(endpoint).catch(() => false);
  if (!sent) {
    response.status(404).json({ error: 'The test notification could not be sent. Try turning reminders off and on again.' });
    return;
  }
  response.json({ sent: true });
});

/** For an external scheduler (e.g. Cloud Scheduler every 5 minutes) when the server can scale to zero. */
app.post('/api/reminders/run', async (request, response) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16 || request.headers.authorization !== `Bearer ${secret}`) {
    response.status(401).json({ error: 'Not allowed.' });
    return;
  }
  try {
    response.json({ sent: await runDueReminders() });
  } catch (error) {
    console.error('Reminder run failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'Reminders could not be sent right now.' });
  }
});

/**
 * Deletes a check-in sync account and its backup, for someone signed in on the
 * Mood page. Needs their Supabase access token (Authorization: Bearer ...).
 */
app.post('/api/account/delete', reminderLimiter, async (request, response) => {
  const token = request.headers.authorization?.match(/^Bearer ([\w.-]{20,4096})$/)?.[1];
  if (!token || storageProvider() !== 'supabase') {
    response.status(token ? 503 : 401).json({ error: token ? 'Accounts are not set up on this server.' : 'Please sign in again first.' });
    return;
  }
  try {
    const deleted = await deleteAccount(token);
    if (!deleted) {
      response.status(401).json({ error: 'Your sign-in has expired. Please sign in again, then delete your account.' });
      return;
    }
    if (deleted.email) await forgetEmail(deleted.email).catch((error: unknown) => console.error('Unlinking activity failed:', error instanceof Error ? error.message : error));
    response.json({ deleted: true });
  } catch (error) {
    console.error('Account delete failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'Your account could not be deleted right now. Please try again.' });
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
  const storage = storageProvider();
  const [database, ratings, reminderTotal, settings] = await Promise.all([
    storage === 'supabase' ? checkDatabase() : Promise.resolve(null),
    ratingSummary().catch((error: unknown) => {
      console.error('Reading ratings failed:', error instanceof Error ? error.message : error);
      return null;
    }),
    reminderCount(),
    getSettings(),
  ]);
  response.json({
    storage,
    databaseOk: database ? database.ok : null,
    databaseError: database?.error ?? null,
    syncAvailable: publicSupabaseConfig() !== null,
    voiceConfigured: Boolean(process.env.GEMINI_API_KEY),
    voiceModel: settings.liveModel,
    textModel: settings.textProvider === 'nim' ? settings.nimModel : settings.textModel,
    emailConfigured: isEmailConfigured(),
    emailProvider: emailProvider(),
    remindersEnabled: remindersEnabled(),
    reminderCount: reminderTotal,
    ratings,
    voiceName: settings.voiceName,
    nvidiaConfigured: Boolean(process.env.NIM_API_KEY),
    model: settings.nimModel,
    adminConfigured: Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length >= 12),
    sessionSecretConfigured: SESSION_SECRET.length >= 32,
    conversationStorage: 'Not stored',
  });
});

const periodDays = (value: unknown): number | null => {
  const days = Number(value);
  return [7, 30, 90, 365].includes(days) ? days : value === 'all' ? null : 30;
};

async function loadAnalytics(days: number | null) {
  const [activities, ratings] = await Promise.all([readActivity(), readRatings()]);
  return computeAnalytics(activities, ratings, days);
}

app.get('/api/admin/analytics', requireAdmin, async (request, response) => {
  try {
    response.setHeader('Cache-Control', 'no-store');
    response.json(await loadAnalytics(periodDays(request.query.days)));
  } catch (error) {
    console.error('Analytics failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'Analytics could not be loaded. If you use Supabase, run supabase/migrations/20261208000000_analytics.sql.' });
  }
});

app.post('/api/admin/analytics/summary', requireAdmin, adminAiLimiter, async (request, response) => {
  if (!process.env.GEMINI_API_KEY) {
    response.status(503).json({ error: 'Add GEMINI_API_KEY to write AI summaries.' });
    return;
  }
  try {
    const analytics = await loadAnalytics(periodDays(request.body?.days));
    if (!analytics.kpis.sessions) {
      response.status(400).json({ error: 'There is no activity in this period yet.' });
      return;
    }
    const brief = await writeAdminBrief(analytics, process.env.GEMINI_API_KEY, (await getSettings()).insightsModel);
    response.json({ ...brief, at: new Date().toISOString() });
  } catch (error) {
    console.error('Admin summary failed:', error instanceof Error ? error.message : error);
    response.status(502).json({ error: 'The summary could not be written right now. Please try again.' });
  }
});

/** Every session in the period as a spreadsheet (CSV). */
app.get('/api/admin/sessions.csv', requireAdmin, async (request, response) => {
  try {
    const analytics = await loadAnalytics(periodDays(request.query.days));
    const cell = (value: unknown) => {
      const text = value === undefined || value === null ? '' : String(value);
      // Quote everything, and stop spreadsheet formulas.
      return `"${(/^[=+\-@]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
    };
    const lines = [['user', 'started_at', 'type', 'duration_sec', 'topic', 'mood', 'triggers', 'turns', 'counsellors_suggested', 'risk_flag', 'rating', 'review'].join(',')];
    for (const user of analytics.users) {
      for (const s of user.history) {
        if (analytics.period.from && s.startedAt < analytics.period.from) continue;
        lines.push([user.label, s.startedAt, s.kind, s.durationSec, s.topic, s.mood, s.triggers?.join('; '), s.turns, s.counsellors, s.risk, s.rating, s.comment].map(cell).join(','));
      }
    }
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="anyadvice-sessions-${new Date().toISOString().slice(0, 10)}.csv"`);
    response.setHeader('Cache-Control', 'no-store');
    response.send(`\uFEFF${lines.join('\r\n')}`);
  } catch (error) {
    console.error('CSV export failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'The export could not be created.' });
  }
});

app.get('/api/admin/settings', requireAdmin, async (_request, response) => {
  const [settings, models] = await Promise.all([getSettings(), listModels(process.env.GEMINI_API_KEY)]);
  response.setHeader('Cache-Control', 'no-store');
  response.json({ settings, defaults: defaultSettings(), voices: VOICES, models, nimAvailable: Boolean(process.env.NIM_API_KEY) });
});

app.put('/api/admin/settings', requireAdmin, async (request, response) => {
  const next = parseSettings(request.body, await getSettings());
  if ('error' in next) {
    response.status(400).json({ error: next.error });
    return;
  }
  try {
    const { saved: _saved, ...clean } = next as typeof next & { saved?: boolean };
    response.json({ settings: { ...(await saveSettings(clean)), saved: true } });
  } catch (error) {
    console.error('Saving settings failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: error instanceof Error ? error.message : 'Settings could not be saved.' });
  }
});

app.delete('/api/admin/settings', requireAdmin, async (_request, response) => {
  try {
    await resetSettings();
    response.json({ settings: await getSettings() });
  } catch (error) {
    response.status(503).json({ error: error instanceof Error ? error.message : 'Settings could not be reset.' });
  }
});

app.post('/api/admin/logout', (_request, response) => {
  response.setHeader('Set-Cookie', clearAdminCookieHeader(isProduction));
  response.json({ authenticated: false });
});

app.use('/api', (_request, response) => {
  response.status(404).json({ error: 'API route not found.' });
});

/* Serve the built React app; any non-API path returns index.html (client-side routes /, /mood, /talk, /rate, /admin). */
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

// Reminders need push keys; without them the rest of the app works and reminders report "not set up".
void initReminders(isProduction).then((enabled) => {
  if (enabled) startReminderLoop();
  else console.warn('Check-in reminders are off: set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to enable them.');
}).catch((error: unknown) => console.error('Reminders could not start:', error instanceof Error ? error.message : error));
