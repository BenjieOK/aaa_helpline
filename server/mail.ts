/**
 * End-of-session email: building the branded HTML/text message and sending it.
 *
 * Delivery, in order of preference:
 *   1. Mailtrap Email API (official `mailtrap` SDK) when MAILTRAP_API_TOKEN is set.
 *   2. SMTP (nodemailer) when SMTP_HOST is set.
 *   3. Development only: the email is written to data/outbox/ so the flow can be
 *      tested without a mail provider. In production this fails with a clear error.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { MailtrapClient } from 'mailtrap';
import type { Transporter } from 'nodemailer';
import { APP_DOWNLOAD_URL, APP_LIVE, APP_NAME, BRAND, COMPANION_NAME, CRISIS_LINES, FIND_A_HELPLINE, counsellorProfileUrl } from '../shared/brand.js';
import { concernLabel, formatLabel, nextOpening, type Counsellor } from '../shared/counsellors.js';
import { MOOD_EMOJI, MOOD_LEVELS } from '../shared/mood.js';
import { minuteLabel } from '../shared/reminders.js';

export type TranscriptLine = { role: 'user' | 'assistant'; text: string };
export type EmailProvider = 'mailtrap' | 'smtp' | 'none';

/** Which provider sendEmail will use, based on the environment. Mailtrap wins if both are set. */
export function emailProvider(): EmailProvider {
  if (process.env.MAILTRAP_API_TOKEN) return 'mailtrap';
  if (process.env.SMTP_HOST) return 'smtp';
  return 'none';
}

export const isEmailConfigured = () => emailProvider() !== 'none';
/** Without a provider, development builds write emails to this folder instead of sending them. */
export const OUTBOX_DIR = resolve(process.cwd(), 'data/outbox');

/* ---------------------------- Mailtrap ---------------------------- */

/**
 * Sender for Mailtrap. Must be an address on a domain verified in Mailtrap
 * (Sending Domains). Mailtrap's shared demo sender, hello@demomailtrap.co, only
 * delivers to your own Mailtrap account's email address, so use it for testing only.
 */
const MAILTRAP_SENDER = {
  email: process.env.MAILTRAP_SENDER_EMAIL || 'hello@demomailtrap.co',
  name: process.env.MAILTRAP_SENDER_NAME || BRAND.product,
};
/** Groups these emails in Mailtrap's logs and stats. */
const MAILTRAP_CATEGORY = process.env.MAILTRAP_CATEGORY || 'Session summary';

let mailtrap: MailtrapClient | null = null;

async function getMailtrap(): Promise<MailtrapClient> {
  if (mailtrap) return mailtrap;
  const { MailtrapClient } = await import('mailtrap');
  mailtrap = new MailtrapClient({ token: process.env.MAILTRAP_API_TOKEN! });
  return mailtrap;
}

/* ------------------------------ SMTP ------------------------------ */

let transport: Transporter | null = null;

async function getTransport(): Promise<Transporter> {
  if (transport) return transport;
  const { default: nodemailer } = await import('nodemailer');
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  return transport;
}

/** Sends one email with whichever provider is configured. Returns 'outbox' when saved locally in development. */
export async function sendEmail(message: { to: string; subject: string; html: string; text: string; category?: string; headers?: Record<string, string> }): Promise<'sent' | 'outbox'> {
  const provider = emailProvider();

  if (provider === 'mailtrap') {
    const client = await getMailtrap();
    try {
      await client.send({
        from: MAILTRAP_SENDER,
        to: [{ email: message.to }],
        subject: message.subject,
        html: message.html,
        text: message.text,
        category: message.category ?? MAILTRAP_CATEGORY,
        ...(message.headers ? { headers: message.headers } : {}),
      });
    } catch (error) {
      // The SDK puts Mailtrap's reasons (e.g. unverified sender domain) in the error message; log them for the operator.
      throw new Error(`Mailtrap send failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    return 'sent';
  }

  if (provider === 'smtp') {
    const from = process.env.SMTP_FROM || process.env.SMTP_USER;
    const { category: _category, ...mail } = message;
    await (await getTransport()).sendMail({ from: `${BRAND.product} <${from}>`, ...mail });
    return 'sent';
  }

  if (process.env.NODE_ENV === 'production') throw new Error('No email provider is configured (set MAILTRAP_API_TOKEN or SMTP_HOST).');
  await mkdir(OUTBOX_DIR, { recursive: true });
  const file = resolve(OUTBOX_DIR, `${new Date().toISOString().replace(/[:.]/g, '-')}.html`);
  await writeFile(file, message.html);
  console.log(`[dev] No email provider configured. Email to ${message.to} written to ${file}`);
  return 'outbox';
}

const escape = (value: string) => value
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const PLUM = '#532b53';
const INK = '#1a121a';
const MUTED = '#6b5f6b';
const LINE = '#eadfea';

export type SessionEmailInput = {
  startedAt: Date;
  durationSec: number;
  rateUrl: (score: number) => string;
  counsellors: Counsellor[];
  transcript: TranscriptLine[] | null;
  /** Link to the safeguarding policy and terms of use, shown in the footer. */
  policyUrl?: string;
  /** Until the app is in the stores, the app button links here instead (the in-app waitlist). */
  waitlistUrl?: string;
};

function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return 'under a minute';
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

export function buildSessionEmail(input: SessionEmailInput): { subject: string; html: string; text: string } {
  const date = input.startedAt.toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Accra' });
  const subject = `Your ${BRAND.badge} session with ${COMPANION_NAME}: how did it go?`;

  const stars = [1, 2, 3, 4, 5].map((score) => `
    <a href="${escape(input.rateUrl(score))}" style="display:inline-block;width:46px;height:46px;line-height:46px;margin:0 4px;border-radius:50%;border:1px solid ${LINE};background:#fff;color:${PLUM};font-size:18px;font-weight:700;text-decoration:none;text-align:center">${score}</a>`).join('');

  const waitlist = !APP_LIVE && input.waitlistUrl;
  const appCta = waitlist
    ? { title: `The ${APP_NAME} is coming soon`, detail: 'Join the waitlist for early access to book licensed counsellors by chat, voice or video.', button: 'Join the waitlist', url: input.waitlistUrl! }
    : { title: `Review full profiles and book in the ${APP_NAME}`, detail: 'See live availability, fees and client reviews, and book securely.', button: `Get the ${APP_NAME}`, url: APP_DOWNLOAD_URL };

  const counsellorsHtml = input.counsellors.length ? `
    <h2 style="margin:32px 0 12px;font-size:17px;color:${INK}">Counsellors ${COMPANION_NAME} suggested</h2>
    ${input.counsellors.map((c) => {
      const opening = nextOpening(c, input.startedAt);
      return `
      <div style="margin:0 0 10px;padding:14px 16px;border:1px solid ${LINE};border-radius:14px">
        <div style="font-weight:700;color:${INK}">${escape(c.name)} <span style="font-weight:400;color:${MUTED}">· ${escape(c.title)}</span></div>
        <div style="margin-top:4px;font-size:14px;color:${INK}">${c.reviewCount > 0 ? `★ ${c.rating.toFixed(1)} <span style="color:${MUTED}">(${c.reviewCount} reviews)</span>` : 'New'} · GH₵${c.priceGhs} per ${c.sessionMinutes} min${c.slidingScale ? ' · sliding scale' : ''}</div>
        <div style="margin-top:4px;font-size:13px;color:${MUTED}">${escape(c.specialties.slice(0, 4).map(concernLabel).join(', '))}</div>
        <div style="margin-top:4px;font-size:13px;color:${MUTED}">${escape(c.formats.map(formatLabel).join(' · '))} · ${escape(c.languages.join(', '))}${opening ? ` · Next opening: ${escape(opening.label)} (Ghana time)` : ''}</div>
        <a href="${escape(counsellorProfileUrl(c.id))}" style="display:inline-block;margin-top:8px;font-size:13px;font-weight:700;color:${PLUM}">View profile and reviews →</a>
      </div>`;
    }).join('')}
    <div style="margin:14px 0 0;padding:16px;border-radius:14px;background:#fbf3fb;text-align:center">
      <div style="font-weight:700;color:${INK}">${escape(appCta.title)}</div>
      <div style="margin:4px 0 12px;font-size:13px;color:${MUTED}">${escape(appCta.detail)}</div>
      <a href="${escape(appCta.url)}" style="display:inline-block;padding:11px 22px;border-radius:999px;background:${PLUM};color:#fff;font-weight:700;text-decoration:none">${escape(appCta.button)}</a>
    </div>` : '';

  const transcriptHtml = input.transcript?.length ? `
    <h2 style="margin:32px 0 12px;font-size:17px;color:${INK}">Your conversation</h2>
    <div style="padding:6px 16px;border:1px solid ${LINE};border-radius:14px;background:#fcf9fc">
      ${input.transcript.map((line) => `
        <p style="margin:10px 0;font-size:14px;line-height:1.6;color:${INK}">
          <strong style="color:${line.role === 'assistant' ? PLUM : MUTED}">${line.role === 'assistant' ? COMPANION_NAME : 'You'}:</strong> ${escape(line.text)}
        </p>`).join('')}
    </div>
    <p style="margin:6px 0 0;font-size:12px;color:${MUTED}">Transcribed automatically, so some words may be wrong.</p>` : '';

  const crisis = CRISIS_LINES.map((line) => `${escape(line.label)}: <strong>${escape(line.phone)}</strong>`).join('<br>');

  const html = `<!doctype html><html><body style="margin:0;background:#f6f1f6;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif">
  <div style="max-width:600px;margin:0 auto;padding:28px 16px">
    <div style="padding:28px;border-radius:20px;background:#fff">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:44px;height:44px;border-radius:50%;background:${PLUM};color:#fff;text-align:center;font-weight:900;font-size:13px;letter-spacing:-.5px">${BRAND.badge}</td>
        <td style="padding-left:12px;font-weight:800;font-size:17px;color:${INK}">${BRAND.org} <span style="font-weight:600;color:${MUTED}">Helpline</span></td>
      </tr></table>
      <h1 style="margin:26px 0 6px;font-size:24px;line-height:1.25;color:${INK}">Thank you for talking with ${COMPANION_NAME}</h1>
      <p style="margin:0;color:${MUTED};font-size:14px">${escape(date)} · ${formatDuration(input.durationSec)}</p>

      <div style="margin:26px 0 0;padding:22px 16px;border-radius:16px;background:#fbf3fb;text-align:center">
        <div style="font-weight:700;color:${INK}">How helpful was this session?</div>
        <div style="margin:4px 0 14px;font-size:13px;color:${MUTED}">1 = not helpful · 5 = very helpful</div>
        ${stars}
      </div>
      ${counsellorsHtml}
      ${transcriptHtml}

      <div style="margin:32px 0 0;padding:16px;border-radius:14px;background:#fff4ed;font-size:13px;line-height:1.7;color:${INK}">
        <strong>Need someone right now?</strong><br>${crisis}<br>Outside Ghana: <a href="${FIND_A_HELPLINE}" style="color:${PLUM}">findahelpline.com</a>
      </div>
    </div>
    <p style="margin:16px 8px 0;font-size:11px;line-height:1.6;color:${MUTED};text-align:center">
      You asked for this email at the end of your session. ${BRAND.product} does not keep a copy of your conversation.
      ${COMPANION_NAME} is an AI companion, not a therapist or emergency service.
      ${input.policyUrl ? `<br><a href="${escape(input.policyUrl)}" style="color:${MUTED}">Safeguarding policy and terms of use</a>` : ''}
    </p>
  </div></body></html>`;

  const text = [
    `Thank you for talking with ${COMPANION_NAME} (${BRAND.product}).`,
    `${date} · ${formatDuration(input.durationSec)}`,
    '',
    'How helpful was this session? Choose 1 (not helpful) to 5 (very helpful):',
    ...[1, 2, 3, 4, 5].map((score) => `${score}: ${input.rateUrl(score)}`),
    ...(input.counsellors.length ? [
      '', `Counsellors ${COMPANION_NAME} suggested:`,
      ...input.counsellors.map((c) => `- ${c.name}, ${c.title}. ${c.reviewCount > 0 ? `★ ${c.rating.toFixed(1)} (${c.reviewCount} reviews)` : 'New'}, GH₵${c.priceGhs} per ${c.sessionMinutes} min. ${counsellorProfileUrl(c.id)}`),
      `${appCta.title}. ${appCta.button}: ${appCta.url}`,
    ] : []),
    ...(input.transcript?.length ? ['', 'Your conversation:', ...input.transcript.map((l) => `${l.role === 'assistant' ? COMPANION_NAME : 'You'}: ${l.text}`)] : []),
    '',
    'Need someone right now?',
    ...CRISIS_LINES.map((line) => `${line.label}: ${line.phone}`),
    `Outside Ghana: ${FIND_A_HELPLINE}`,
    '',
    `${COMPANION_NAME} is an AI companion, not a therapist or emergency service.`,
    ...(input.policyUrl ? [`Safeguarding policy and terms of use: ${input.policyUrl}`] : []),
  ].join('\n');

  return { subject, html, text };
}

export function parseTranscript(value: unknown): TranscriptLine[] | null {
  if (!Array.isArray(value) || value.length > 600) return null;
  const lines: TranscriptLine[] = [];
  let total = 0;
  for (const item of value) {
    if (typeof item !== 'object' || item === null) return null;
    const { role, text } = item as Record<string, unknown>;
    if ((role !== 'user' && role !== 'assistant') || typeof text !== 'string') return null;
    const clean = text.trim().slice(0, 4000);
    total += clean.length;
    if (total > 100_000) return null;
    if (clean) lines.push({ role, text: clean });
  }
  return lines;
}

/* ── Waitlist confirmation ───────────────────────────────────────────────── */

export type WaitlistEmailInput = {
  name: string;
  role: 'client' | 'professional';
  position: number;
  /** Opens the waitlist page on the survey. */
  detailsUrl: string;
  /** One-click link to leave the waitlist. */
  leaveUrl: string;
  /** The Mood and Talk pages, to use while waiting. */
  appUrl: string;
  policyUrl: string;
};

export function buildWaitlistEmail(input: WaitlistEmailInput): { subject: string; html: string; text: string } {
  const first = input.name.trim() || 'there';
  const pro = input.role === 'professional';
  const subject = `You're on the ${APP_NAME} waitlist`;
  const lead = pro
    ? `Thank you for your interest in offering sessions on the ${APP_NAME}. We'll be in touch about verification and onboarding before we open to clients.`
    : `Thank you for joining. We'll email you when early access opens, so you can book licensed counsellors and therapists by chat, voice or video, anonymously if you prefer.`;
  const button = (href: string, label: string) => `<a href="${escape(href)}" style="display:inline-block;padding:11px 22px;border-radius:999px;background:${PLUM};color:#fff;font-weight:700;text-decoration:none">${escape(label)}</a>`;

  const html = `<!doctype html><html><body style="margin:0;background:#f6f1f6;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif">
  <div style="max-width:600px;margin:0 auto;padding:28px 16px">
    <div style="padding:28px;border-radius:20px;background:#fff">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:44px;height:44px;border-radius:50%;background:${PLUM};color:#fff;text-align:center;font-weight:900;font-size:13px;letter-spacing:-.5px">${BRAND.badge}</td>
        <td style="padding-left:12px;font-weight:800;font-size:17px;color:${INK}">${BRAND.org}</td>
      </tr></table>
      <h1 style="margin:26px 0 6px;font-size:24px;line-height:1.25;color:${INK}">You're on the list, ${escape(first)}!</h1>
      <p style="margin:0;font-size:15px;line-height:1.6;color:${INK}">${escape(lead)}</p>

      <div style="margin:24px 0 0;padding:22px 16px;border-radius:16px;background:#fbf3fb;text-align:center">
        <div style="font-size:13px;color:${MUTED}">Your place in the queue</div>
        <div style="margin:2px 0 0;font-size:40px;font-weight:800;color:${PLUM}">#${input.position}</div>
      </div>

      <h2 style="margin:28px 0 8px;font-size:17px;color:${INK}">${pro ? 'Tell us about your practice' : 'Help us shape the app'}</h2>
      <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:${MUTED}">${pro
        ? 'Five quick questions: what you work with, how you offer sessions, your usual fee and more.'
        : 'Five quick, optional questions: what you would like help with, how you would like to meet, what you could pay and more. Under 2 minutes.'}</p>
      ${button(input.detailsUrl, 'Take the survey')}

      ${pro ? '' : `<h2 style="margin:28px 0 8px;font-size:17px;color:${INK}">While you wait</h2>
      <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:${MUTED}">Check in with your mood, or talk things through with ${COMPANION_NAME}, our AI wellbeing companion. Free, private and available any time.</p>
      <a href="${escape(input.appUrl)}" style="font-weight:700;color:${PLUM}">Open ${escape(BRAND.product)} →</a>`}
    </div>
    <p style="margin:16px 8px 0;font-size:11px;line-height:1.6;color:${MUTED};text-align:center">
      You joined the ${escape(APP_NAME)} waitlist. We'll only email you about early access and the launch.
      <br><a href="${escape(input.leaveUrl)}" style="color:${MUTED}">Leave the waitlist</a> · <a href="${escape(input.policyUrl)}" style="color:${MUTED}">Privacy and terms</a>
      <br>If you need help right now, call ${escape(CRISIS_LINES[0].label)} on ${escape(CRISIS_LINES[0].phone)}, or 112 in an emergency.
    </p>
  </div></body></html>`;

  const text = [
    `You're on the list, ${first}!`,
    '',
    lead,
    '',
    `Your place in the queue: #${input.position}`,
    '',
    `${pro ? 'Tell us about your practice' : 'Help us shape the app'} (2-minute survey): ${input.detailsUrl}`,
    ...(pro ? [] : ['', `While you wait, check in with your mood or talk with ${COMPANION_NAME}: ${input.appUrl}`]),
    '',
    `Leave the waitlist: ${input.leaveUrl}`,
    `Privacy and terms: ${input.policyUrl}`,
    `Need help right now? ${CRISIS_LINES[0].label}: ${CRISIS_LINES[0].phone}. Emergency: 112.`,
  ].join('\n');

  return { subject, html, text };
}

/* ── Professional applications ───────────────────────────────────────────── */

export type ApplicationEmailKind = 'received' | 'needs_info' | 'approved' | 'rejected';

/** Emails to someone who applied to offer sessions: received, more info needed, approved, declined. */
export function buildApplicationEmail(kind: ApplicationEmailKind, input: { firstName: string; message?: string; policyUrl: string; replyTo?: string }): { subject: string; html: string; text: string } {
  const first = input.firstName.trim() || 'there';
  const copy: Record<ApplicationEmailKind, { subject: string; title: string; lead: string; steps?: string[] }> = {
    received: {
      subject: `We've received your application to join the ${APP_NAME}`,
      title: `Thank you for applying, ${first}`,
      lead: `We've received your application to offer sessions on the ${APP_NAME}. A member of our team will review it, usually within 7 days, and then invite you to a short video interview.`,
      steps: [
        'We check your registration directly with your regulator.',
        'On the video call, please have your Ghana Card or passport and your certificates ready to show. Please don\'t email copies of your ID.',
        'We\'ll ask for two professional references, one from a supervisor.',
        'Before you start, you\'ll agree to our safeguarding policy and crisis steps.',
      ],
    },
    needs_info: {
      subject: `A quick question about your ${APP_NAME} application`,
      title: `We need a little more from you, ${first}`,
      lead: 'Thanks for your patience. To keep reviewing your application, we need the following:',
    },
    approved: {
      subject: `Welcome to the ${APP_NAME}`,
      title: `You're approved, ${first}!`,
      lead: `Congratulations: your application to offer sessions on the ${APP_NAME} has been approved. We'll be in touch shortly about setting up your profile, availability and payments before we open to clients.`,
    },
    rejected: {
      subject: `Your ${APP_NAME} application`,
      title: `Thank you for applying, ${first}`,
      lead: `Thank you for your interest in offering sessions on the ${APP_NAME}. After careful review, we're not able to approve your application at this time.`,
    },
  };
  const c = copy[kind];
  const message = input.message?.trim();
  const html = `<!doctype html><html><body style="margin:0;background:#f6f1f6;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif">
  <div style="max-width:600px;margin:0 auto;padding:28px 16px">
    <div style="padding:28px;border-radius:20px;background:#fff">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:44px;height:44px;border-radius:50%;background:${PLUM};color:#fff;text-align:center;font-weight:900;font-size:13px;letter-spacing:-.5px">${BRAND.badge}</td>
        <td style="padding-left:12px;font-weight:800;font-size:17px;color:${INK}">${BRAND.org}</td>
      </tr></table>
      <h1 style="margin:26px 0 8px;font-size:24px;line-height:1.25;color:${INK}">${escape(c.title)}</h1>
      <p style="margin:0;font-size:15px;line-height:1.6;color:${INK}">${escape(c.lead)}</p>
      ${message ? `<div style="margin:18px 0 0;padding:16px;border-radius:14px;background:#fbf3fb;font-size:15px;line-height:1.6;color:${INK};white-space:pre-line">${escape(message)}</div>` : ''}
      ${c.steps ? `<h2 style="margin:24px 0 8px;font-size:16px;color:${INK}">What happens next</h2><ol style="margin:0;padding-left:20px;font-size:14px;line-height:1.7;color:${MUTED}">${c.steps.map((step) => `<li>${escape(step)}</li>`).join('')}</ol>` : ''}
      <p style="margin:22px 0 0;font-size:14px;line-height:1.6;color:${MUTED}">${kind === 'needs_info' ? 'Just reply to this email with the details.' : 'Questions? Reply to this email.'}</p>
    </div>
    <p style="margin:16px 8px 0;font-size:11px;line-height:1.6;color:${MUTED};text-align:center">
      You applied to offer sessions on the ${escape(APP_NAME)}. We use your details only to review your application.
      <br><a href="${escape(input.policyUrl)}" style="color:${MUTED}">Privacy and terms</a>
    </p>
  </div></body></html>`;
  const text = [
    c.title, '', c.lead,
    ...(message ? ['', message] : []),
    ...(c.steps ? ['', 'What happens next:', ...c.steps.map((s, i) => `${i + 1}. ${s}`)] : []),
    '', kind === 'needs_info' ? 'Just reply to this email with the details.' : 'Questions? Reply to this email.',
    '', `Privacy and terms: ${input.policyUrl}`,
  ].join('\n');
  return { subject: c.subject, html, text };
}

/** A heads-up to the review team. Deliberately has no applicant details: they're read in the Care Console. */
export function buildApplicationAlertEmail(input: { profession: string; consoleUrl: string; open: number }): { subject: string; html: string; text: string } {
  const subject = `New professional application (${input.open} open)`;
  const html = `<!doctype html><html><body style="margin:0;background:#f6f1f6;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif">
  <div style="max-width:560px;margin:0 auto;padding:28px 16px"><div style="padding:24px;border-radius:18px;background:#fff">
    <h1 style="margin:0 0 8px;font-size:20px;color:${INK}">A new application is waiting</h1>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:${INK}">A ${escape(input.profession.toLowerCase())} has applied to offer sessions. ${input.open} ${input.open === 1 ? 'application is' : 'applications are'} open.</p>
    <a href="${escape(input.consoleUrl)}" style="display:inline-block;padding:11px 22px;border-radius:999px;background:${PLUM};color:#fff;font-weight:700;text-decoration:none">Review in the Care Console</a>
  </div></div></body></html>`;
  return { subject, html, text: `A ${input.profession.toLowerCase()} has applied to offer sessions. ${input.open} open. Review: ${input.consoleUrl}` };
}

/* ── Check-in reminders by email ─────────────────────────────────────────── */

type ReminderFooter = {
  /** Stops these emails (asks to confirm on the page, so link scanners can't). */
  stopUrl: string;
  /** Opens the app's reminder settings to change times. */
  manageUrl: string;
  policyUrl: string;
};

const button = (href: string, label: string) =>
  `<a href="${escape(href)}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:${PLUM};color:#fff;font-weight:700;font-size:15px;text-decoration:none">${escape(label)}</a>`;

/** The branded frame shared by the reminder emails: hidden preview text, logo, card, footer. */
function reminderShell(input: { preheader: string; body: string; footer: string }): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escape(BRAND.product)}</title></head>
<body style="margin:0;background:#f6f1f6;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif;-webkit-text-size-adjust:100%">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escape(input.preheader)}${'&#8204;&nbsp;'.repeat(40)}</div>
  <div style="max-width:560px;margin:0 auto;padding:28px 14px">
    <div style="padding:28px 24px;border-radius:22px;background:#fff">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:40px;height:40px;border-radius:50%;background:${PLUM};color:#fff;text-align:center;font-weight:900;font-size:12px;letter-spacing:-.5px">${BRAND.badge}</td>
        <td style="padding-left:12px;font-weight:800;font-size:16px;color:${INK}">${escape(BRAND.product)}</td>
      </tr></table>
      ${input.body}
    </div>
    <p style="margin:16px 8px 0;font-size:11px;line-height:1.7;color:${MUTED};text-align:center">${input.footer}
      <br>If you need help right now, call ${escape(CRISIS_LINES[0].label)} on ${escape(CRISIS_LINES[0].phone)}, or 112 in an emergency.
    </p>
  </div></body></html>`;
}

function footerLinks(input: ReminderFooter, why: string): string {
  return `${escape(why)}
      <br><a href="${escape(input.stopUrl)}" style="color:${MUTED}">Stop these emails</a> · <a href="${escape(input.manageUrl)}" style="color:${MUTED}">Change times</a> · <a href="${escape(input.policyUrl)}" style="color:${MUTED}">Privacy</a>`;
}

/** Eight tappable faces, two rows of four, each opening the check-in at that level. */
function faceGrid(faceUrl: (level: number) => string): string {
  const cell = (i: number) => {
    const level = MOOD_LEVELS[i];
    return `<td width="25%" align="center" valign="top" style="padding:8px 2px">
        <a href="${escape(faceUrl(i))}" title="I feel ${escape(level.label.toLowerCase())}" style="text-decoration:none;color:${INK};display:block">
          <span style="display:inline-block;width:56px;height:56px;line-height:56px;border-radius:50%;background:${level.a};font-size:30px;text-align:center">${MOOD_EMOJI[i]}</span>
          <span style="display:block;margin-top:6px;font-size:12px;line-height:1.3;font-weight:600;color:${INK}">${escape(level.label)}</span>
        </a></td>`;
  };
  const row = (from: number) => `<tr>${[0, 1, 2, 3].map((k) => cell(from + k)).join('')}</tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 4px">${row(0)}${row(4)}</table>`;
}

export type ContactPrefsSummary = { daily: boolean; dailyMinute: number; weekly: boolean };

const prefsLines = (prefs: ContactPrefsSummary) => [
  ...(prefs.daily ? [`A check-in reminder every day at ${minuteLabel(prefs.dailyMinute)}`] : []),
  ...(prefs.weekly ? ['A short summary of your week, on Sunday evenings'] : []),
];

/** Double opt-in: nothing is sent until the person confirms. */
export function buildReminderConfirmEmail(input: { confirmUrl: string; prefs: ContactPrefsSummary; policyUrl: string }): { subject: string; html: string; text: string } {
  const subject = 'Confirm your check-in reminders';
  const lines = prefsLines(input.prefs);
  const body = `
      <h1 style="margin:24px 0 8px;font-size:23px;line-height:1.3;color:${INK}">One tap to turn on your reminders</h1>
      <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${INK}">You asked ${escape(BRAND.product)} for:</p>
      <ul style="margin:0 0 20px;padding-left:20px;font-size:15px;line-height:1.7;color:${INK}">${lines.map((line) => `<li>${escape(line)}</li>`).join('')}</ul>
      ${button(input.confirmUrl, 'Confirm reminders')}
      <p style="margin:18px 0 0;font-size:13px;line-height:1.6;color:${MUTED}">This link works for 3 days. If you didn't ask for this, ignore this email and you won't hear from us.</p>`;
  const html = reminderShell({
    preheader: 'Confirm to start getting gentle check-in reminders.',
    body,
    footer: `Someone (hopefully you) entered this address in ${escape(BRAND.product)}. <a href="${escape(input.policyUrl)}" style="color:${MUTED}">Privacy</a>`,
  });
  const text = [
    'One tap to turn on your reminders',
    '',
    `You asked ${BRAND.product} for:`,
    ...lines.map((line) => `- ${line}`),
    '',
    `Confirm: ${input.confirmUrl}`,
    '',
    "This link works for 3 days. If you didn't ask for this, ignore this email and you won't hear from us.",
    `Need help right now? ${CRISIS_LINES[0].label}: ${CRISIS_LINES[0].phone}. Emergency: 112.`,
  ].join('\n');
  return { subject, html, text };
}

/** The daily reminder: eight faces, each starting the check-in at that level. */
export function buildCheckInEmail(input: ReminderFooter & { message: string; faceUrl: (level: number) => string; checkInUrl: string; dailyMinute: number }): { subject: string; html: string; text: string } {
  const subject = 'How are you feeling today?';
  // The heading already asks; don't ask twice.
  const lead = input.message.replace(/^How are you feeling right now\? /, '');
  const body = `
      <h1 style="margin:24px 0 6px;font-size:24px;line-height:1.3;color:${INK}">How are you feeling today?</h1>
      <p style="margin:0;font-size:15px;line-height:1.6;color:${MUTED}">${escape(lead)} Tap the face that fits best.</p>
      ${faceGrid(input.faceUrl)}
      <div style="text-align:center;margin:10px 0 0">${button(input.checkInUrl, 'Open my check-in')}</div>
      <p style="margin:20px 0 0;padding:12px 14px;border-radius:14px;background:#fbf3fb;font-size:13px;line-height:1.6;color:${MUTED}">🔒 Your check-ins stay on your device unless you back them up. This email doesn't know how you feel.</p>`;
  const html = reminderShell({
    preheader: `${input.message} Tap a face to check in.`,
    body,
    footer: footerLinks(input, `You asked for a daily check-in reminder at ${minuteLabel(input.dailyMinute)}.`),
  });
  const text = [
    'How are you feeling today?',
    '',
    input.message,
    '',
    `Check in: ${input.checkInUrl}`,
    '',
    `Stop these emails: ${input.stopUrl}`,
    `Change times: ${input.manageUrl}`,
    `Need help right now? ${CRISIS_LINES[0].label}: ${CRISIS_LINES[0].phone}. Emergency: 112.`,
  ].join('\n');
  return { subject, html, text };
}

/** Encouraging words for the weekly summary, by how many check-ins there were. */
export function weeklyNote(count: number): string {
  if (count === 0) return "No check-ins this week, and that's okay. Whenever you're ready, a 10-second check-in is waiting for you.";
  if (count <= 2) return 'A good start. Each check-in helps you notice what lifts you and what weighs on you.';
  if (count <= 5) return 'A steady rhythm. Keep going and your insights will start to show patterns.';
  return 'That is a strong habit. Have a look at your insights to see how your week went.';
}

/** Sunday evening: how many check-ins this week, and a kind word. No moods. */
export function buildWeeklyEmail(input: ReminderFooter & { count: number; days: number; weekLabel: string; insightsUrl: string; checkInUrl: string }): { subject: string; html: string; text: string } {
  const { count, days } = input;
  const subject = count === 0 ? `Your week with ${BRAND.product}` : `Your week: ${count} check-in${count === 1 ? '' : 's'}`;
  const dots = Array.from({ length: 7 }, (_, i) =>
    `<td style="padding:0 3px"><span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${i < days ? PLUM : LINE}"></span></td>`).join('');
  const cta = count === 0 ? button(input.checkInUrl, 'Check in now') : button(input.insightsUrl, 'See my insights');
  const body = `
      <p style="margin:24px 0 2px;font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:${MUTED}">${escape(input.weekLabel)}</p>
      <h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;color:${INK}">Your week in check-ins</h1>
      <div style="padding:22px 16px;border-radius:18px;background:#fbf3fb;text-align:center">
        <div style="font-size:44px;line-height:1;font-weight:800;color:${PLUM}">${count}</div>
        <div style="margin:6px 0 12px;font-size:14px;color:${MUTED}">check-in${count === 1 ? '' : 's'} on ${days} of the last 7 days</div>
        <table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>${dots}</tr></table>
      </div>
      <p style="margin:18px 0 20px;font-size:15px;line-height:1.6;color:${INK}">${escape(weeklyNote(count))}</p>
      ${cta}
      <p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:${MUTED}">We only count check-ins. How you felt stays on your device.</p>`;
  const html = reminderShell({
    preheader: count === 0 ? 'A gentle hello for the week ahead.' : `${count} check-in${count === 1 ? '' : 's'} on ${days} day${days === 1 ? '' : 's'} this week.`,
    body,
    footer: footerLinks(input, 'You asked for a weekly summary on Sunday evenings.'),
  });
  const text = [
    `Your week in check-ins (${input.weekLabel})`,
    '',
    `${count} check-in${count === 1 ? '' : 's'} on ${days} of the last 7 days.`,
    weeklyNote(count),
    '',
    `${count === 0 ? 'Check in now' : 'See your insights'}: ${count === 0 ? input.checkInUrl : input.insightsUrl}`,
    '',
    `Stop these emails: ${input.stopUrl}`,
    `Change times: ${input.manageUrl}`,
    `Need help right now? ${CRISIS_LINES[0].label}: ${CRISIS_LINES[0].phone}. Emergency: 112.`,
  ].join('\n');
  return { subject, html, text };
}
