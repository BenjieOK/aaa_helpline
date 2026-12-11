/**
 * AnyAdvice Helpline server (Express).
 *
 * Serves the built React app and a small JSON API:
 *   POST /api/live-token      single-use Gemini Live token + signed session ticket (starts a voice/video session)
 *   POST /api/session/email   end-of-session email: rating survey, suggested counsellors, optional transcript
 *   POST /api/ratings         saves a 1–5 rating from the survey link
 *   POST /api/feedback        saves a rating and review from the end of a session or check-in
 *   POST /api/activity        records session metadata for analytics (never content or notes; see activity.ts)
 *   GET  /api/waitlist · POST /api/waitlist · POST /api/waitlist/details · POST /api/waitlist/leave
 *                             the AnyAdvice app waitlist (see waitlist.ts)
 *   POST /api/chat            "Type instead" text chat (NVIDIA Nemotron or Gemini, with the NVIDIA safety screen)
 *   POST /api/mood/insights   AI summary of the person's mood check-ins for a period (not stored)
 *   GET  /api/reminders/config · POST /api/reminders · POST /api/reminders/remove · POST /api/reminders/test
 *                             check-in reminders by Web Push (see reminders.ts)
 *   POST /api/reminders/run   sends due reminders; for an external scheduler (Bearer CRON_SECRET)
 *   POST /api/admin/login · GET /api/admin/status · POST /api/admin/logout   Care Console
 *   GET  /api/admin/analytics?days= · POST /api/admin/analytics/summary · GET /api/admin/sessions.csv
 *   GET · PUT · DELETE /api/admin/settings   AI models and voice (settings.ts)
 *   GET  /api/admin/waitlist · GET /api/admin/waitlist.csv · DELETE /api/admin/waitlist?email= · PUT /api/admin/waitlist/launch
 *   GET  /api/config          public settings for the browser (Supabase URL + publishable key)
 *   POST /api/account/delete  deletes a check-in sync account and its backup (Bearer Supabase access token)
 *   GET  /api/health          readiness check (never returns secrets)
 *
 * Secrets (GEMINI_API_KEY, SMTP_*, ADMIN_PASSWORD, SESSION_SECRET) are read from
 * the environment and never sent to the browser. Conversations are not stored.
 */
import { GoogleGenAI } from '@google/genai';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  adminCookieHeader,
  clearAdminCookieHeader,
  createAdminCookie,
  getAdminCookie,
  isAdminConfigured,
  isValidAdminCookie,
  revokeAdminCookie,
  verifyPassword,
} from './admin-session.js';
import { audit, readAudit } from './audit.js';
import { canonicalHost, consoleHtml, contentSecurityPolicy, inlineScriptHashes, isConsolePath, legacyRedirects, noIndexPrivate, parseAdminPath, requireJsonBody, sameOriginWrites, securityHeaders } from './security.js';
import { isTotpEnabled, verifyTotp } from './totp.js';
import {
  applicationStats, applyReview, deleteApplication, findApplication, parseApplication, parseReview, readApplications, saveApplication, submitApplication,
} from './professionals.js';
import { HOURS, LANGUAGES, PROFESSIONS, QUALIFICATIONS, REGULATORS, SESSION_FORMATS, SPECIALISMS, VERIFICATION_CHECKS, APPLICATION_STATUSES, labelFor } from '../shared/professionals.js';
import { counsellorsById } from '../shared/counsellors.js';
import { normalisePhone, parseContactPrefs, type ContactChannel, type ContactPrefs } from '../shared/reminders.js';
import { createLiveToken } from './live.js';
import { getSettings, listModels, parseSettings, resetSettings, saveSettings, VOICES, defaultSettings } from './settings.js';
import { forgetEmail, parseActivity, readActivity, saveActivity } from './activity.js';
import { computeAnalytics } from './analytics.js';
import { writeAdminBrief } from './admin-summary.js';
import { buildApplicationAlertEmail, buildApplicationEmail, buildSessionEmail, buildWaitlistEmail, emailProvider, isEmailConfigured, parseTranscript, sendEmail } from './mail.js';
import { countryName } from '../shared/countries.js';
import { countStart, getLaunch, joinWaitlist, leaveWaitlist, parseDetails, parseJoin, parseLaunch, readWaitlist, saveLaunch, updateWaitlist, waitlistCount, waitlistStats } from './waitlist.js';
import {
  WAITLIST_AGES, WAITLIST_FORMATS, WAITLIST_FREQUENCY, WAITLIST_HEARD, WAITLIST_INTERESTS, WAITLIST_LICENCE, WAITLIST_PAYMENT, WAITLIST_SOURCES,
  budgetLabel, formatLabel as waitlistFormatLabel, interestLabel, labelOf, licenceLabel,
} from '../shared/waitlist.js';
import { parseRating, ratingSummary, readRatings, saveRating, type RatingKind } from './ratings.js';
import { checkDatabase, claimSessionEmail, deleteAccount, releaseSessionEmail, publicSupabaseConfig, storageProvider } from './db.js';
import { codeMac, newSessionTicket, ratingToken, readRatingToken, readSessionTicket, readSignedToken, readWaitlistToken, sameMac, signedToken, waitlistToken } from './tickets.js';
import { contactCounts, contactId, removeContact, runDueContactReminders, saveContact } from './contacts.js';
import { contactDeliverer, describeContact, sendConfirmEmail, stopToken, whatsappCodeText, whatsappWelcomeText } from './notify.js';
import { sendWhatsApp, whatsappEnabled, whatsappStatus } from './whatsapp.js';
import { detectRisk, parseChatMessages, RISK_RESPONSES } from './safety.js';
import { screenedNote, textInstructions } from './companion.js';
import { nimChatWithFallback, nimEnabled, NIM_CHAT_MODELS, NIM_DEFAULTS, nimSafeguards, redactPersonal, screenedRisk, screenMessage } from './nim.js';
import { generateInsight, parseInsightRequest } from './insights.js';
import {
  initReminders, parseSubscription, reminderCount, remindersEnabled, remindersPublicKey,
  removeReminder, runDueReminders, saveReminder, sendTestReminder, startReminderLoop,
} from './reminders.js';

/**
 * Instructions for the "Type instead" text chat; shares Ayuda's practice guide
 * with the voice prompt (companion.ts). Built per reply so the date, time and
 * launch date are current.
 */
/** The promise's value if it settles within `ms`, otherwise undefined (the promise keeps running). */
const within = <T>(promise: Promise<T>, ms: number): Promise<T | undefined> =>
  Promise.race([promise, new Promise<undefined>((done) => { setTimeout(done, ms); })]);

const textSystemPrompt = async () => textInstructions({ now: new Date(), launchAt: await getLaunch() });

const app = express();
const PORT = Number(process.env.PORT || 8787);
const SESSION_SECRET = process.env.SESSION_SECRET || '';
const isProduction = process.env.NODE_ENV === 'production';
/** The Care Console's address (ADMIN_PATH, e.g. /console-k3v9t2xq7m; default /admin). See security.ts. */
const ADMIN_PATH = parseAdminPath(process.env.ADMIN_PATH);

if (isProduction) app.set('trust proxy', 1);
app.disable('x-powered-by');

/* Security headers on every response (CSP, HSTS, no framing...) and no cross-site writes. See security.ts. */
const clientDirectory = resolve(process.cwd(), 'dist/client');
app.use(canonicalHost(process.env.PUBLIC_URL));
app.use(securityHeaders({
  csp: contentSecurityPolicy({ scriptHashes: inlineScriptHashes(resolve(clientDirectory, 'index.html')), supabaseUrl: process.env.SUPABASE_URL, production: isProduction }),
  production: isProduction,
  hstsSubdomains: process.env.HSTS_INCLUDE_SUBDOMAINS === '1',
}));
app.use(noIndexPrivate);
/* Old anyadvice.org pages (/privacy/, /terms/, /careers/) → their new homes. */
app.use(legacyRedirects);
app.use(sameOriginWrites({ exempt: ['/api/reminders/run', '/api/reminders/contact/unsubscribe'], allowedOrigins: process.env.PUBLIC_URL ? [process.env.PUBLIC_URL.replace(/\/$/, '')] : [] }));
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

const waitlistLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-ups from this connection. Please try again in a few minutes.' },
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

/* Care Console requests: JSON bodies only, and never cached by the browser or a proxy. */
app.use('/api/admin', requireJsonBody, (_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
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

/** Readiness check for hosting (Render health check). */
app.get('/api/health', (_request, response) => {
  // Public, so it says only that the server is up. The details are in the Care Console (System).
  response.setHeader('Cache-Control', 'no-store');
  response.json({ ok: true });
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
    const [settings, launchAt] = await Promise.all([getSettings(), getLaunch()]);
    const token = await createLiveToken(apiKey, { model: settings.liveModel, voice: settings.voiceName }, Date.now(), { launchAt });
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
    waitlistUrl: `${origin}/waitlist?from=email`,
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
    if (rating.comment) rating.comment = await redactPersonal(rating.comment);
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
    if (rating.comment) rating.comment = await redactPersonal(rating.comment);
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

/* ── The AnyAdvice app waitlist (waitlist.ts) ────────────────────────────── */

const canSign = () => SESSION_SECRET.length >= 32;

/** Logs a waitlist error; when the table is missing, says how to create it. */
function logWaitlistError(what: string, error: unknown) {
  const message = error instanceof Error ? error.message : 'Unknown error';
  console.error(`${what}:`, message);
  if (/schema cache|does not exist|relation .*waitlist/i.test(message)) {
    console.error('  → The waitlist table is missing. In Supabase, open SQL Editor, paste all of supabase/migrations/20261209000000_waitlist.sql and press Run. No restart needed.');
  }
}

/** How many people have joined, and the launch date for the countdown. Cached briefly. */
app.get('/api/waitlist', activityLimiter, async (_request, response) => {
  try {
    const [total, launchAt] = await Promise.all([waitlistCount(), getLaunch()]);
    response.setHeader('Cache-Control', 'public, max-age=20');
    response.json({ total: total + countStart(), launchAt });
  } catch (error) {
    logWaitlistError('Waitlist count failed', error);
    response.status(503).json({ error: 'Not available.' });
  }
});

/**
 * Joins the waitlist and emails a confirmation. Joining again with the same
 * email changes nothing and sends nothing. A token comes back only for a new
 * sign-up, so nobody can change someone else's entry by typing their email.
 */
app.post('/api/waitlist', waitlistLimiter, async (request, response) => {
  const body = (request.body ?? {}) as Record<string, unknown>;
  // A hidden field people never see; bots fill it in.
  if (typeof body.website === 'string' && body.website.trim()) {
    response.json({ already: false, position: null, total: null, token: null, emailed: false });
    return;
  }
  const entry = parseJoin(body);
  if ('error' in entry) {
    response.status(400).json({ error: entry.error });
    return;
  }
  try {
    const joined = await joinWaitlist(entry);
    // The public count and places start from WAITLIST_COUNT_START (shared/brand.ts).
    const start = countStart();
    const result = { ...joined, position: joined.position + start, total: joined.total + start };
    if (result.already) {
      response.json({ already: true, position: null, total: result.total, token: null, emailed: false });
      return;
    }
    const token = canSign() ? waitlistToken(entry.email, SESSION_SECRET) : null;
    let emailed = false;
    if (token && (isEmailConfigured() || !isProduction)) {
      const origin = publicOrigin(request);
      const message = buildWaitlistEmail({
        name: entry.firstName,
        role: entry.role,
        position: result.position,
        detailsUrl: `${origin}/waitlist?t=${encodeURIComponent(token)}&r=${entry.role}`,
        leaveUrl: `${origin}/waitlist?leave=${encodeURIComponent(token)}`,
        appUrl: `${origin}/`,
        policyUrl: `${origin}/safeguarding`,
      });
      try {
        await sendEmail({ to: entry.email, ...message, category: 'Waitlist' });
        emailed = true;
      } catch (error) {
        // They're on the list either way; the email is a courtesy.
        console.error('Waitlist email failed:', error instanceof Error ? error.message : 'Unknown error');
      }
    }
    response.json({ already: false, position: result.position, total: result.total, token, emailed });
  } catch (error) {
    logWaitlistError('Joining waitlist failed', error);
    response.status(503).json({ error: "We couldn't add you just now. Please try again in a moment." });
  }
});

/** Optional details after joining (from the success screen or the email link). */
app.post('/api/waitlist/details', waitlistLimiter, async (request, response) => {
  const email = canSign() ? readWaitlistToken(request.body?.token, SESSION_SECRET) : null;
  if (!email) {
    response.status(400).json({ error: 'This link is not valid.' });
    return;
  }
  try {
    const saved = await updateWaitlist(email, parseDetails(request.body));
    if (!saved) {
      response.status(404).json({ error: "This email isn't on the waitlist any more." });
      return;
    }
    response.json({ saved: true });
  } catch (error) {
    logWaitlistError('Waitlist details failed', error);
    response.status(503).json({ error: 'Not saved. Please try again.' });
  }
});

/** The "Leave the waitlist" link in the confirmation email. */
app.post('/api/waitlist/leave', waitlistLimiter, async (request, response) => {
  const email = canSign() ? readWaitlistToken(request.body?.token, SESSION_SECRET) : null;
  if (!email) {
    response.status(400).json({ error: 'This link is not valid.' });
    return;
  }
  try {
    await leaveWaitlist(email);
    response.json({ left: true });
  } catch (error) {
    logWaitlistError('Leaving waitlist failed', error);
    response.status(503).json({ error: 'That did not work. Please try again.' });
  }
});

/**
 * "Type instead" chat.
 * 1. Keyword tripwires (safety.ts): a fixed crisis reply, nothing sent to any AI.
 * 2. NVIDIA safety screen (nim.ts), when NIM_API_KEY is set: catches indirect
 *    phrasing the tripwires miss. A suicide or self-harm flag brings up crisis
 *    support and steers Ayuda's reply with screenedNote; other flags only steer
 *    the reply. If the screen is slow or down, the chat carries on without it.
 * 3. The reply: the provider chosen in the Care Console first (NVIDIA Nemotron
 *    3 Ultra or Gemini), then the other one if it fails. If both fail on a
 *    message the screen flagged, the fixed crisis reply is sent instead.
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

  if (!nimEnabled() && !process.env.GEMINI_API_KEY) {
    response.status(503).json({ error: 'The AI service is not configured yet. Please contact the service owner.' });
    return;
  }

  // The screen usually answers in under a second. Wait up to 1.5 s so its
  // result can steer the reply; if it is slower, write the reply anyway and
  // still use a late result to bring up crisis support.
  const screening = screenMessage(latestUserMessage, 8000);
  const [settings, basePrompt, early] = await Promise.all([getSettings(), textSystemPrompt(), within(screening, 1500)]);
  const system = early?.unsafe
    ? `${basePrompt}\n\n${screenedNote(screenedRisk(early) === 'suicide' ? 'suicide' : null, early.categories)}`
    : basePrompt;

  // A retired or failing saved model falls back to the default chat model only;
  // the faster Nemotron models missed the risk steps in testing (nim.ts).
  const viaNim = async () => (await nimChatWithFallback(settings.nimModel, {
    messages: [{ role: 'system', content: system }, ...messages],
    maxTokens: 600,
    timeoutMs: 15_000,
  }, NIM_DEFAULTS.chat)).text;
  const viaGemini = async () => {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { apiVersion: 'v1beta' } });
    const result = await ai.models.generateContent({
      model: settings.textModel,
      contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      config: { systemInstruction: system, maxOutputTokens: 600 },
    });
    if (!result.text) throw new Error('Empty reply');
    return result.text;
  };
  const providers: [string, () => Promise<string>][] = [];
  if (nimEnabled()) providers.push(['NVIDIA NIM', viaNim]);
  if (process.env.GEMINI_API_KEY) providers.push(['Gemini', viaGemini]);
  if (settings.textProvider === 'gemini') providers.reverse();

  for (const [name, reply] of providers) {
    try {
      const text = await reply();
      const screened = screenedRisk(early !== undefined ? early : await within(screening, 1500));
      response.json(screened ? { reply: text, crisis: true, risk: screened } : { reply: text });
      return;
    } catch (error) {
      console.error(`${name} text request failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }
  const screened = screenedRisk(early !== undefined ? early : await within(screening, 3000));
  if (screened) {
    // The AI could not answer, but the screen saw risk: send the fixed reply rather than an error.
    // Its last line says the message wasn't sent to an AI, which isn't true here (the screen read it).
    response.json({ reply: RISK_RESPONSES[screened].replace(/\n\nThis message was not sent to the AI model\.$/, ''), crisis: true, risk: screened });
    return;
  }
  response.status(502).json({ error: 'The AI service could not respond right now. Please try again in a moment.' });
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
  if (!process.env.GEMINI_API_KEY && !nimEnabled()) {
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
  response.json({
    enabled: remindersEnabled(),
    publicKey: remindersPublicKey(),
    // Email and WhatsApp reminders (contacts.ts): need signed links, and a way to send.
    email: canSign() && (isEmailConfigured() || !isProduction),
    whatsapp: canSign() && whatsappEnabled(),
  });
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
    const push = remindersEnabled() ? await runDueReminders() : 0;
    const contacts = canSign() ? await runContactReminders() : 0;
    response.json({ sent: push + contacts, push, contacts });
  } catch (error) {
    console.error('Reminder run failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'Reminders could not be sent right now.' });
  }
});

/* ── Check-in reminders by email and WhatsApp (contacts.ts, notify.ts) ───────
 * Double opt-in: an email Confirm link, or a code sent on WhatsApp and typed
 * into the app. Nothing is stored before that. Every message has a Stop link. */

/** The address links in scheduled messages point to (there's no request to read it from). */
const appOrigin = () => process.env.PUBLIC_URL?.replace(/\/$/, '') || `http://localhost:${PORT}`;
const deliverContact = contactDeliverer(appOrigin, SESSION_SECRET);
const runContactReminders = () => runDueContactReminders(deliverContact);

/** No more than 3 confirmation emails or codes to one address a day, whoever asks. */
const contactAsks = new Map<string, number[]>();
function allowContactAsk(id: string, now = Date.now()): boolean {
  const recent = (contactAsks.get(id) ?? []).filter((at) => now - at < 24 * 60 * 60_000);
  if (recent.length >= 3) return false;
  contactAsks.set(id, [...recent, now]);
  if (contactAsks.size > 5000) contactAsks.delete(contactAsks.keys().next().value!);
  return true;
}
/** Wrong-code attempts per WhatsApp code token. */
const codeTries = new Map<string, number>();
const CODE_USED = -1;

type ConfirmData = { c: ContactChannel; a: string; p: ContactPrefs; cid: string | null; h?: string };

async function confirmContact(data: ConfirmData) {
  const prefs = parseContactPrefs(data.p);
  if (!prefs) return null;
  const contact = await saveContact({ channel: data.c, address: data.a, prefs, clientId: typeof data.cid === 'string' && CLIENT_ID.test(data.cid) ? data.cid : null });
  return {
    contact,
    body: {
      channel: contact.channel,
      address: describeContact(contact.channel, contact.address),
      prefs: { daily: contact.daily, dailyMinute: contact.dailyMinute, weekly: contact.weekly },
      stopToken: stopToken(contact, SESSION_SECRET),
    },
  };
}

/** Step 1: email → sends a Confirm link. WhatsApp → sends a 6-digit code and returns a token for step 2. */
app.post('/api/reminders/contact', reminderLimiter, async (request, response) => {
  const channel = request.body?.channel as unknown;
  const prefs = parseContactPrefs(request.body?.prefs);
  const clientId = typeof request.body?.clientId === 'string' && CLIENT_ID.test(request.body.clientId) ? request.body.clientId as string : null;
  if (!canSign() || (channel !== 'email' && channel !== 'whatsapp')) {
    response.status(503).json({ error: 'Email and WhatsApp reminders are not set up on this server yet.' });
    return;
  }
  if (!prefs) {
    response.status(400).json({ error: 'Choose a daily reminder, a weekly summary, or both.' });
    return;
  }

  if (channel === 'email') {
    const raw = typeof request.body?.address === 'string' ? request.body.address.trim().toLowerCase() : '';
    if (raw.length > 254 || !EMAIL_PATTERN.test(raw)) {
      response.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!isEmailConfigured() && isProduction) {
      response.status(503).json({ error: 'Email is not set up on this server yet.' });
      return;
    }
    if (!allowContactAsk(contactId('email', raw))) {
      response.status(429).json({ error: 'We have already sent a few emails to this address today. Please check your inbox and spam folder.' });
      return;
    }
    try {
      await sendConfirmEmail({ email: raw, prefs, clientId, origin: publicOrigin(request), secret: SESSION_SECRET });
      response.json({ sent: true });
    } catch (error) {
      console.error('Reminder confirmation email failed:', error instanceof Error ? error.message : error);
      response.status(503).json({ error: "We couldn't send the email just now. Please try again later." });
    }
    return;
  }

  const phone = normalisePhone(request.body?.address);
  if (!phone) {
    response.status(400).json({ error: 'Please enter your WhatsApp number, like 024 123 4567, or with the country code, like +44 7700 900123.' });
    return;
  }
  if (!whatsappEnabled()) {
    response.status(503).json({ error: 'WhatsApp reminders are not set up on this server yet.' });
    return;
  }
  if (!allowContactAsk(contactId('whatsapp', phone))) {
    response.status(429).json({ error: 'We have already sent a few codes to this number today. Please try again tomorrow.' });
    return;
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  try {
    await sendWhatsApp(phone, whatsappCodeText(code));
    const token = signedToken('contact-code', { c: 'whatsapp', a: phone, p: prefs, cid: clientId, h: codeMac(code, phone, SESSION_SECRET), exp: Date.now() + 15 * 60_000 }, SESSION_SECRET);
    response.json({ sent: true, token, address: describeContact('whatsapp', phone) });
  } catch (error) {
    console.error('WhatsApp code failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: "We couldn't send a WhatsApp message to this number. Check it's on WhatsApp, or try email instead." });
  }
});

/** Step 2 (email): the Confirm button on /reminders?confirm=… */
app.post('/api/reminders/contact/confirm', reminderLimiter, async (request, response) => {
  const data = canSign() ? readSignedToken<ConfirmData>('contact-confirm', request.body?.token, SESSION_SECRET) : null;
  if (!data || data.c !== 'email' || typeof data.a !== 'string') {
    response.status(400).json({ error: 'This link has expired or is not complete. Please set up email reminders again in the app.' });
    return;
  }
  try {
    const confirmed = await confirmContact(data);
    if (!confirmed) {
      response.status(400).json({ error: 'This link is not valid.' });
      return;
    }
    response.json(confirmed.body);
  } catch (error) {
    console.error('Confirming email reminders failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'That did not work. Please try again.' });
  }
});

/** Step 2 (WhatsApp): the code typed into the app, with the token from step 1. */
app.post('/api/reminders/contact/verify', reminderLimiter, async (request, response) => {
  const token = request.body?.token;
  const data = canSign() ? readSignedToken<ConfirmData>('contact-code', token, SESSION_SECRET) : null;
  const code = typeof request.body?.code === 'string' ? request.body.code.replace(/\s/g, '') : '';
  if (!data || data.c !== 'whatsapp' || typeof data.a !== 'string' || typeof data.h !== 'string') {
    response.status(400).json({ error: 'This code has expired. Please ask for a new one.' });
    return;
  }
  const key = String(token).slice(-43);
  const tries = codeTries.get(key) ?? 0;
  if (tries === CODE_USED) {
    response.status(400).json({ error: 'This code has already been used. Check the reminder settings, or ask for a new code.' });
    return;
  }
  if (tries >= 5) {
    response.status(429).json({ error: 'Too many wrong codes. Please ask for a new one.' });
    return;
  }
  if (!/^\d{6}$/.test(code) || !sameMac(codeMac(code, data.a, SESSION_SECRET), data.h)) {
    codeTries.set(key, tries + 1);
    if (codeTries.size > 5000) codeTries.delete(codeTries.keys().next().value!);
    response.status(400).json({ error: "That code doesn't match. Please check the WhatsApp message and try again." });
    return;
  }
  codeTries.set(key, CODE_USED); // the same code can't confirm twice
  try {
    const confirmed = await confirmContact(data);
    if (!confirmed) {
      response.status(400).json({ error: 'This code is not valid.' });
      return;
    }
    const stopUrl = `${publicOrigin(request)}/reminders?stop=${encodeURIComponent(confirmed.body.stopToken)}`;
    void sendWhatsApp(confirmed.contact.address, whatsappWelcomeText(confirmed.contact, stopUrl))
      .catch((error: unknown) => console.error('WhatsApp welcome failed:', error instanceof Error ? error.message : error));
    response.json(confirmed.body);
  } catch (error) {
    console.error('Confirming WhatsApp reminders failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'That did not work. Please try again.' });
  }
});

/** The Stop button on /reminders?stop=…, and Stop in the app. */
app.post('/api/reminders/contact/stop', reminderLimiter, async (request, response) => {
  const data = canSign() ? readSignedToken<{ id: string }>('contact-stop', request.body?.token, SESSION_SECRET) : null;
  if (!data || typeof data.id !== 'string') {
    response.status(400).json({ error: 'This link is not valid.' });
    return;
  }
  try {
    await removeContact(data.id);
    const [channel] = data.id.split(':');
    response.json({ stopped: true, channel });
  } catch (error) {
    console.error('Stopping reminders failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'That did not work. Please try again.' });
  }
});

/** One-click unsubscribe from the email client's own button (RFC 8058: POST, token in the URL). */
app.post('/api/reminders/contact/unsubscribe', reminderLimiter, async (request, response) => {
  const data = canSign() ? readSignedToken<{ id: string }>('contact-stop', request.query.t, SESSION_SECRET) : null;
  if (!data || typeof data.id !== 'string') {
    response.status(400).send('Not valid.');
    return;
  }
  await removeContact(data.id).catch(() => undefined);
  response.send('Unsubscribed.');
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
    if (deleted.email) {
      await forgetEmail(deleted.email).catch((error: unknown) => console.error('Unlinking activity failed:', error instanceof Error ? error.message : error));
      await leaveWaitlist(deleted.email).catch((error: unknown) => console.error('Leaving waitlist failed:', error instanceof Error ? error.message : error));
      await removeContact(contactId('email', deleted.email.toLowerCase())).catch((error: unknown) => console.error('Stopping email reminders failed:', error instanceof Error ? error.message : error));
    }
    response.json({ deleted: true });
  } catch (error) {
    console.error('Account delete failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'Your account could not be deleted right now. Please try again.' });
  }
});

/* Care Console sign-in, status and sign-out. */
/** Whether sign-in also asks for an authenticator code. */
app.get('/api/admin/login-info', (_request, response) => {
  response.json({ configured: isAdminConfigured(), totp: isTotpEnabled() });
});

app.post('/api/admin/login', loginLimiter, async (request, response) => {
  if (!isAdminConfigured()) {
    response.status(503).json({ error: 'Admin sign-in is not configured. Set an ADMIN_PASSWORD of at least 12 characters and a SESSION_SECRET of at least 32 characters on the server.' });
    return;
  }
  // Check both before answering, so the reply doesn't say which one was wrong.
  const passwordOk = verifyPassword(request.body?.password);
  const codeOk = !isTotpEnabled() || (passwordOk && verifyTotp(request.body?.code));
  if (!passwordOk || !codeOk) {
    await audit('login_failed', { ip: request.ip, detail: isTotpEnabled() ? 'password or code' : 'password' });
    response.status(401).json({ error: isTotpEnabled() ? 'That password or code did not match. Please try again.' : 'That password did not match. Please try again.' });
    return;
  }
  await audit('login', { ip: request.ip, detail: isTotpEnabled() ? 'password + code' : 'password' });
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
  const [contacts, whatsapp] = await Promise.all([contactCounts(), whatsappStatus()]);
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
    contactReminders: contacts,
    whatsappConfigured: whatsappEnabled(),
    whatsappStatus: whatsapp,
    ratings,
    voiceName: settings.voiceName,
    nvidiaConfigured: nimEnabled(),
    safeguards: nimSafeguards(),
    model: settings.nimModel,
    adminConfigured: Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length >= 12),
    sessionSecretConfigured: SESSION_SECRET.length >= 32,
    totpEnabled: isTotpEnabled(),
    adminPasswordLength: process.env.ADMIN_PASSWORD?.length ?? 0,
    publicUrl: Boolean(process.env.PUBLIC_URL),
    adminAlerts: Boolean(process.env.ADMIN_NOTIFY_EMAIL),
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
  if (!process.env.GEMINI_API_KEY && !nimEnabled()) {
    response.status(503).json({ error: 'Add GEMINI_API_KEY or NIM_API_KEY to write AI summaries.' });
    return;
  }
  try {
    const analytics = await loadAnalytics(periodDays(request.body?.days));
    if (!analytics.kpis.sessions) {
      response.status(400).json({ error: 'There is no activity in this period yet.' });
      return;
    }
    const brief = await writeAdminBrief(analytics, process.env.GEMINI_API_KEY, (await getSettings()).insightsModel);
    await audit('brief_written', { ip: request.ip });
    response.json({ ...brief, at: new Date().toISOString() });
  } catch (error) {
    console.error('Admin summary failed:', error instanceof Error ? error.message : error);
    response.status(502).json({ error: 'The summary could not be written right now. Please try again.' });
  }
});

/** One CSV cell: always quoted, and a leading = + - @ tab or return is neutralised so spreadsheets don't run it as a formula. */
function csvCell(value: unknown): string {
  const text = value === undefined || value === null ? '' : String(value);
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
}

/** Every session in the period as a spreadsheet (CSV). */
app.get('/api/admin/sessions.csv', requireAdmin, async (request, response) => {
  try {
    const analytics = await loadAnalytics(periodDays(request.query.days));
    const lines = [['user', 'started_at', 'type', 'duration_sec', 'topic', 'mood', 'triggers', 'turns', 'counsellors_suggested', 'risk_flag', 'rating', 'review'].join(',')];
    for (const user of analytics.users) {
      for (const s of user.history) {
        if (analytics.period.from && s.startedAt < analytics.period.from) continue;
        lines.push([user.label, s.startedAt, s.kind, s.durationSec, s.topic, s.mood, s.triggers?.join('; '), s.turns, s.counsellors, s.risk, s.rating, s.comment].map(csvCell).join(','));
      }
    }
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="anyadvice-sessions-${new Date().toISOString().slice(0, 10)}.csv"`);
    await audit('sessions_exported', { ip: request.ip, detail: `${lines.length - 1} rows` });
    response.setHeader('Cache-Control', 'no-store');
    response.send(`\uFEFF${lines.join('\r\n')}`);
  } catch (error) {
    console.error('CSV export failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'The export could not be created.' });
  }
});

/* Waitlist in the Care Console. */
async function loadWaitlist() {
  const [list, activity] = await Promise.all([readWaitlist(), readActivity().catch(() => [])]);
  return waitlistStats(list, activity, { sources: WAITLIST_SOURCES, interests: WAITLIST_INTERESTS, formats: WAITLIST_FORMATS, licence: WAITLIST_LICENCE });
}

app.get('/api/admin/waitlist', requireAdmin, async (_request, response) => {
  try {
    response.setHeader('Cache-Control', 'no-store');
    const [stats, launchAt] = await Promise.all([loadWaitlist(), getLaunch()]);
    response.json({ ...stats, launchAt, countStart: countStart() });
  } catch (error) {
    console.error('Waitlist failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'The waitlist could not be loaded. If you use Supabase, run supabase/migrations/20261209000000_waitlist.sql.' });
  }
});

app.get('/api/admin/waitlist.csv', requireAdmin, async (request, response) => {
  try {
    const { entries } = await loadWaitlist();
    const start = countStart();
    const lines = [['signup', 'place_shown', 'joined_at', 'first_name', 'last_name', 'country', 'email', 'phone', 'role', 'source', 'interests', 'formats', 'frequency', 'payment', 'budget_or_fee_ghs', 'age', 'heard_from', 'licence', 'notes', 'survey_at', 'used_talk_or_mood', 'sessions'].join(',')];
    for (const e of [...entries].reverse()) {
      lines.push([
        e.position, e.position + start, e.joinedAt, e.firstName, e.lastName, countryName(e.country), e.email, e.phone, e.role, WAITLIST_SOURCES[e.source], e.interests.map(interestLabel).join('; '), e.formats.map(waitlistFormatLabel).join('; '),
        labelOf(WAITLIST_FREQUENCY, e.frequency), labelOf(WAITLIST_PAYMENT, e.payment), e.budget && budgetLabel(e.budget), labelOf(WAITLIST_AGES, e.age), labelOf(WAITLIST_HEARD, e.heard),
        e.licence && licenceLabel(e.licence), e.notes, e.surveyAt, e.usedApp ? 'yes' : 'no', e.sessions,
      ].map(csvCell).join(','));
    }
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="anyadvice-waitlist-${new Date().toISOString().slice(0, 10)}.csv"`);
    await audit('waitlist_exported', { ip: request.ip, detail: `${lines.length - 1} rows` });
    response.setHeader('Cache-Control', 'no-store');
    response.send(`﻿${lines.join('\r\n')}`);
  } catch (error) {
    console.error('Waitlist CSV failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'The export could not be created.' });
  }
});

/** The launch date for the countdown on the waitlist. null hides it. */
app.put('/api/admin/waitlist/launch', requireAdmin, async (request, response) => {
  const raw = request.body?.launchAt;
  const launchAt = raw === null || raw === '' ? null : parseLaunch(raw);
  if (raw && !launchAt) {
    response.status(400).json({ error: 'Choose a valid date.' });
    return;
  }
  try {
    const saved = await saveLaunch(launchAt);
    await audit('launch_saved', { ip: request.ip, detail: saved ?? 'cleared' });
    response.json({ launchAt: saved });
  } catch (error) {
    console.error('Saving launch date failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'Not saved. If you use Supabase, run supabase/migrations/20261208000000_analytics.sql.' });
  }
});

/** Removes someone (for example when they ask by email). */
app.delete('/api/admin/waitlist', requireAdmin, async (request, response) => {
  const email = typeof request.query.email === 'string' ? request.query.email.trim().toLowerCase() : '';
  if (!EMAIL_PATTERN.test(email)) {
    response.status(400).json({ error: 'Invalid email.' });
    return;
  }
  try {
    const removed = await leaveWaitlist(email);
    if (removed) await audit('waitlist_removed', { ip: request.ip, target: email });
    response.json({ removed });
  } catch (error) {
    console.error('Waitlist remove failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'Could not remove.' });
  }
});

/* ── Professionals who apply to offer sessions (professionals.ts) ───────── */

const applyLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many applications from this connection. Please try again later.' },
});

/** Logs an applications error; when the table is missing, says how to create it. */
function logApplicationError(what: string, error: unknown) {
  const message = error instanceof Error ? error.message : 'Unknown error';
  console.error(`${what}:`, message);
  if (/schema cache|does not exist|relation .*professional_applications/i.test(message)) {
    console.error('  → The applications table is missing. In Supabase, open SQL Editor, run supabase/migrations/20261210000000_professionals_and_security.sql.');
  }
}

/** The public application form at /join-as-a-professional. */
app.post('/api/professionals/apply', applyLimiter, async (request, response) => {
  const body = (request.body ?? {}) as Record<string, unknown>;
  const thanks = { received: true };
  // A hidden field people never see; bots fill it in.
  if (typeof body.website2 === 'string' && body.website2.trim()) {
    response.json(thanks);
    return;
  }
  const application = parseApplication(body);
  if ('error' in application) {
    response.status(400).json({ error: application.error });
    return;
  }
  try {
    const { duplicate } = await submitApplication(application);
    // The same reply either way, so the form can't be used to find out who has applied.
    if (!duplicate) {
      const origin = publicOrigin(request);
      if (isEmailConfigured() || !isProduction) {
        await sendEmail({ to: application.email, ...buildApplicationEmail('received', { firstName: application.firstName, policyUrl: `${origin}/safeguarding` }), category: 'Applications' })
          .catch((error: unknown) => console.error('Application email failed:', error instanceof Error ? error.message : 'Unknown error'));
        const alertTo = process.env.ADMIN_NOTIFY_EMAIL?.trim();
        if (alertTo && EMAIL_PATTERN.test(alertTo)) {
          const open = applicationStats(await readApplications().catch(() => [])).open;
          await sendEmail({ to: alertTo, ...buildApplicationAlertEmail({ profession: labelFor(PROFESSIONS, application.profession), consoleUrl: `${origin}${ADMIN_PATH}/applications`, open }), category: 'Applications' })
            .catch((error: unknown) => console.error('Application alert failed:', error instanceof Error ? error.message : 'Unknown error'));
        }
      }
    }
    response.json(thanks);
  } catch (error) {
    logApplicationError('Saving application failed', error);
    response.status(503).json({ error: "We couldn't save your application just now. Please try again in a moment." });
  }
});

app.get('/api/admin/applications', requireAdmin, async (_request, response) => {
  try {
    const list = await readApplications();
    response.json({ applications: list, stats: applicationStats(list) });
  } catch (error) {
    logApplicationError('Reading applications failed', error);
    response.status(503).json({ error: 'Applications could not be loaded. If you use Supabase, run supabase/migrations/20261210000000_professionals_and_security.sql.' });
  }
});

/** Review: status, verification checks, private notes; emails the applicant on a decision. */
app.patch('/api/admin/applications/:id', requireAdmin, async (request, response) => {
  const change = parseReview(request.body);
  if ('error' in change) {
    response.status(400).json({ error: change.error });
    return;
  }
  try {
    const current = await findApplication(String(request.params.id));
    if (!current) {
      response.status(404).json({ error: 'That application no longer exists.' });
      return;
    }
    const next = applyReview(current, change);
    if ('error' in next) {
      response.status(400).json({ error: next.error });
      return;
    }
    await saveApplication(next);
    const statusChanged = next.status !== current.status;
    let emailed = false;
    if (statusChanged && change.notify && (next.status === 'needs_info' || next.status === 'approved' || next.status === 'rejected') && (isEmailConfigured() || !isProduction)) {
      try {
        await sendEmail({ to: next.email, ...buildApplicationEmail(next.status, { firstName: next.firstName, message: change.message, policyUrl: `${publicOrigin(request)}/safeguarding` }), category: 'Applications' });
        emailed = true;
      } catch (error) {
        console.error('Application status email failed:', error instanceof Error ? error.message : 'Unknown error');
      }
    }
    const what = [
      statusChanged && `status ${current.status} → ${next.status}${emailed ? ' (emailed)' : ''}`,
      change.checks && `checks: ${next.checks.join(', ') || 'none'}`,
      change.notes !== undefined && 'notes edited',
    ].filter(Boolean).join('; ');
    await audit('application_updated', { ip: request.ip, target: `${next.firstName} ${next.lastName} (${next.id.slice(0, 8)})`, detail: what });
    response.json({ application: next, emailed });
  } catch (error) {
    logApplicationError('Updating application failed', error);
    response.status(503).json({ error: 'Not saved. Please try again.' });
  }
});

/** Erases an application (for example when the person asks under data protection law). */
app.delete('/api/admin/applications/:id', requireAdmin, async (request, response) => {
  try {
    const current = await findApplication(String(request.params.id));
    const removed = current ? await deleteApplication(current.id) : false;
    if (removed && current) await audit('application_deleted', { ip: request.ip, target: `${current.firstName} ${current.lastName} (${current.id.slice(0, 8)})` });
    response.json({ removed });
  } catch (error) {
    logApplicationError('Deleting application failed', error);
    response.status(503).json({ error: 'Could not delete. Please try again.' });
  }
});

app.get('/api/admin/applications.csv', requireAdmin, async (request, response) => {
  try {
    const list = await readApplications();
    const lines = [['applied_at', 'status', 'first_name', 'last_name', 'email', 'phone', 'country', 'city', 'profession', 'regulator', 'registration_number', 'qualification', 'institution', 'years_experience', 'specialisms', 'languages', 'formats', 'hours', 'fee_ghs', 'website', 'checks', 'updated_at'].join(',')];
    for (const a of list) {
      lines.push([
        a.createdAt, labelFor(APPLICATION_STATUSES, a.status), a.firstName, a.lastName, a.email, a.phone, countryName(a.country), a.city,
        a.profession === 'other' ? a.professionOther : labelFor(PROFESSIONS, a.profession), a.regulatorOther ?? labelFor(REGULATORS, a.regulator), a.registrationNumber,
        labelFor(QUALIFICATIONS, a.qualification), a.institution, a.yearsExperience, a.specialisms.map((x) => labelFor(SPECIALISMS, x)).join('; '),
        a.languages.map((x) => labelFor(LANGUAGES, x)).join('; '), a.formats.map((x) => labelFor(SESSION_FORMATS, x)).join('; '), labelFor(HOURS, a.hours), a.fee,
        a.website, a.checks.map((x) => labelFor(VERIFICATION_CHECKS, x)).join('; '), a.updatedAt,
      ].map(csvCell).join(','));
    }
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="anyadvice-applications-${new Date().toISOString().slice(0, 10)}.csv"`);
    await audit('applications_exported', { ip: request.ip, detail: `${list.length} rows` });
    response.send(`\uFEFF${lines.join('\r\n')}`);
  } catch (error) {
    logApplicationError('Applications CSV failed', error);
    response.status(503).json({ error: 'The export could not be created.' });
  }
});

/** The Care Console's own activity: sign-ins, exports, changes and decisions. */
app.get('/api/admin/audit', requireAdmin, async (_request, response) => {
  try {
    response.json({ entries: await readAudit(300) });
  } catch (error) {
    console.error('Reading audit log failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'The audit log could not be loaded. If you use Supabase, run supabase/migrations/20261210000000_professionals_and_security.sql.' });
  }
});

/**
 * Everything the Dashboard needs in one call: this week against last week,
 * the last 14 days, the waitlist, applications waiting, low ratings, recent
 * Care Console activity and anything that needs setting up.
 */
app.get('/api/admin/dashboard', requireAdmin, async (_request, response) => {
  const settled = async <T,>(work: Promise<T>): Promise<T | null> => work.catch((error: unknown) => {
    console.error('Dashboard part failed:', error instanceof Error ? error.message : error);
    return null;
  });
  const [activities, ratings, waitlist, applications, auditLog, launchAt] = await Promise.all([
    settled(readActivity()), settled(readRatings()), settled(loadWaitlist()), settled(readApplications()), settled(readAudit(8)), settled(getLaunch()),
  ]);
  const week = activities && ratings ? computeAnalytics(activities, ratings, 7) : null;
  const month = activities && ratings ? computeAnalytics(activities, ratings, 30) : null;
  const storage = storageProvider();
  const database = storage === 'supabase' ? await checkDatabase() : null;
  const setup = [
    !process.env.GEMINI_API_KEY && 'Voice and chat need GEMINI_API_KEY.',
    !isEmailConfigured() && 'No email provider: confirmation and decision emails are not sent.',
    storage === 'local' && 'Data is in local files and is lost when the server restarts. Set up Supabase.',
    database && !database.ok && 'The database needs its migrations run (System shows which).',
    !isTotpEnabled() && 'Turn on two-step sign-in for the Care Console (Security).',
  ].filter(Boolean);
  response.json({
    week: week && { kpis: week.kpis, previous: week.previous, risks: week.risks },
    daily: month ? month.daily.slice(-14) : [],
    waitlist: waitlist && { total: waitlist.total, last7: waitlist.last7, previous7: waitlist.previous7, professionals: waitlist.professionals, daily: waitlist.daily.slice(-14) },
    applications: applications && {
      stats: applicationStats(applications),
      waiting: applications.filter((a) => a.status === 'new' || a.status === 'reviewing' || a.status === 'needs_info').slice(0, 5)
        .map((a) => ({ id: a.id, name: `${a.firstName} ${a.lastName}`, profession: a.profession === 'other' ? (a.professionOther ?? 'Other') : labelFor(PROFESSIONS, a.profession), status: a.status, createdAt: a.createdAt, country: a.country })),
    },
    lowRatings: month ? month.reviews.filter((r) => r.score <= 2).slice(0, 3) : [],
    audit: auditLog ?? [],
    launchAt,
    countStart: countStart(),
    setup,
  });
});

app.get('/api/admin/settings', requireAdmin, async (_request, response) => {
  const [settings, models] = await Promise.all([getSettings(), listModels(process.env.GEMINI_API_KEY)]);
  response.setHeader('Cache-Control', 'no-store');
  response.json({ settings, defaults: defaultSettings(), voices: VOICES, models, nimAvailable: nimEnabled(), nimModels: NIM_CHAT_MODELS });
});

app.put('/api/admin/settings', requireAdmin, async (request, response) => {
  const next = parseSettings(request.body, await getSettings());
  if ('error' in next) {
    response.status(400).json({ error: next.error });
    return;
  }
  try {
    const { saved: _saved, ...clean } = next as typeof next & { saved?: boolean };
    const settings = await saveSettings(clean);
    await audit('settings_saved', { ip: request.ip, detail: `voice ${clean.liveModel} · ${clean.voiceName}; text ${clean.textProvider === 'nim' ? clean.nimModel : clean.textModel}` });
    response.json({ settings: { ...settings, saved: true } });
  } catch (error) {
    console.error('Saving settings failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'Settings could not be saved. If you use Supabase, run supabase/migrations/20261208000000_analytics.sql.' });
  }
});

app.delete('/api/admin/settings', requireAdmin, async (request, response) => {
  try {
    await resetSettings();
    await audit('settings_reset', { ip: request.ip });
    response.json({ settings: await getSettings() });
  } catch (error) {
    console.error('Resetting settings failed:', error instanceof Error ? error.message : error);
    response.status(503).json({ error: 'Settings could not be reset.' });
  }
});

app.post('/api/admin/logout', async (request, response) => {
  const cookie = getAdminCookie(request.headers.cookie);
  if (hasAdminSession(request)) await audit('logout', { ip: request.ip });
  revokeAdminCookie(cookie);
  response.setHeader('Set-Cookie', clearAdminCookieHeader(isProduction));
  response.json({ authenticated: false });
});

app.use('/api', (_request, response) => {
  response.status(404).json({ error: 'API route not found.' });
});

/*
 * Serve the built React app; any non-API path returns index.html (client-side
 * routes /, /mood, /talk, /rate, /reminders, /waitlist, /join-as-a-professional, /contact).
 * The Care Console is served only at ADMIN_PATH, marked so the app opens it
 * there; at any other address (including /admin when ADMIN_PATH is set) it
 * doesn't exist.
 */
// redirect: false, so /waitlist stays /waitlist (public/waitlist/ holds its photos).
app.use(express.static(clientDirectory, { index: false, redirect: false }));
let consolePage: string | null = null;
app.get(/.*/, async (request, response, next) => {
  if (!isConsolePath(request.path, ADMIN_PATH)) {
    response.sendFile(resolve(clientDirectory, 'index.html'));
    return;
  }
  try {
    consolePage ??= consoleHtml(await readFile(resolve(clientDirectory, 'index.html'), 'utf8'), ADMIN_PATH);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    response.type('html').send(consolePage);
  } catch (error) {
    next(error);
  }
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
// Email and WhatsApp reminders run in the same minute loop, with or without push.
void initReminders(isProduction).then((enabled) => {
  if (!enabled) console.warn('Push reminders are off: set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to enable them.');
}).catch((error: unknown) => console.error('Reminders could not start:', error instanceof Error ? error.message : error))
  .finally(() => startReminderLoop(canSign() ? runContactReminders : undefined));
