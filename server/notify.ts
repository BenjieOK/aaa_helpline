/**
 * Builds and sends the email and WhatsApp reminders (contacts.ts decides when).
 *
 * Links:
 *   /mood?checkin=<0-7>   opens the check-in at that mood level (email faces)
 *   /mood?checkin         opens the check-in
 *   /mood?view=insights   opens Insights
 *   /mood?sheet=reminders opens the reminder settings ("Change times")
 *   /reminders?stop=<t>   asks to confirm stopping, then stops (contact-stop token)
 */
import { BRAND, CRISIS_LINES } from '../shared/brand.js';
import { maskAddress, minuteLabel, REMINDER_MESSAGES, type ContactChannel, type ContactPrefs } from '../shared/reminders.js';
import { checkInCount } from './activity.js';
import { removeContact, type ContactReminder, type DueKind } from './contacts.js';
import { buildCheckInEmail, buildReminderConfirmEmail, buildWeeklyEmail, sendEmail, weeklyNote } from './mail.js';
import { signedToken } from './tickets.js';
import { sendWhatsApp, WhatsAppError } from './whatsapp.js';

const DAY = 24 * 60 * 60_000;

export const stopToken = (contact: Pick<ContactReminder, 'id'>, secret: string) => signedToken('contact-stop', { id: contact.id }, secret);

function links(origin: string, contact: Pick<ContactReminder, 'id'>, secret: string) {
  const stop = stopToken(contact, secret);
  return {
    stopUrl: `${origin}/reminders?stop=${encodeURIComponent(stop)}`,
    oneClickUrl: `${origin}/api/reminders/contact/unsubscribe?t=${encodeURIComponent(stop)}`,
    manageUrl: `${origin}/mood?sheet=reminders`,
    policyUrl: `${origin}/safeguarding`,
    checkInUrl: `${origin}/mood?checkin`,
    insightsUrl: `${origin}/mood?view=insights`,
    faceUrl: (level: number) => `${origin}/mood?checkin=${level}`,
  };
}

/** "8–14 December" style label for the seven days before `now`. */
export function weekLabel(now: number, tzOffset: number): string {
  const local = (time: number) => new Date(time - tzOffset * 60_000);
  const start = local(now - 6 * DAY);
  const end = local(now);
  const day = (d: Date) => d.getUTCDate();
  const month = (d: Date) => d.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' });
  return start.getUTCMonth() === end.getUTCMonth()
    ? `${day(start)}–${day(end)} ${month(end)}`
    : `${day(start)} ${month(start)} – ${day(end)} ${month(end)}`;
}

/* ── WhatsApp wording (plain text, short: under 500 characters) ───────────── */

const help = `Need help now? ${CRISIS_LINES[0].label}: ${CRISIS_LINES[0].phone} · Emergency: 112`;

export function whatsappCodeText(code: string): string {
  return `${code} is your ${BRAND.product} code for WhatsApp check-in reminders. It expires in 15 minutes.\n\nIf you didn't ask for this, ignore this message.`;
}

export function whatsappWelcomeText(prefs: Pick<ContactPrefs, 'daily' | 'dailyMinute' | 'weekly'>, stopUrl: string): string {
  const what = [prefs.daily ? `a check-in reminder every day at ${minuteLabel(prefs.dailyMinute)}` : '', prefs.weekly ? 'a short summary on Sunday evenings' : '']
    .filter(Boolean).join(' and ');
  return `You're all set 💜 ${BRAND.product} will send you ${what}.\n\nTo stop at any time: ${stopUrl}`;
}

export function whatsappDailyText(message: string, checkInUrl: string, stopUrl: string): string {
  return `🙂 ${message}\n\nCheck in here: ${checkInUrl}\n\n${help}\nStop these messages: ${stopUrl}`;
}

export function whatsappWeeklyText(count: number, days: number, url: string, stopUrl: string): string {
  const line = count === 0 ? 'No check-ins this week.' : `This week: ${count} check-in${count === 1 ? '' : 's'} on ${days} day${days === 1 ? '' : 's'}.`;
  return `📅 ${line} ${weeklyNote(count)}\n\n${url}\n\n${help}\nStop these messages: ${stopUrl}`;
}

/* ── Sending ─────────────────────────────────────────────────────────────── */

/** Sends the double opt-in email. Nothing is stored until it is confirmed. */
export async function sendConfirmEmail(input: { email: string; prefs: ContactPrefs; clientId: string | null; origin: string; secret: string; now?: number }): Promise<'sent' | 'outbox'> {
  const now = input.now ?? Date.now();
  const token = signedToken('contact-confirm', { c: 'email', a: input.email, p: input.prefs, cid: input.clientId, exp: now + 3 * DAY }, input.secret);
  const message = buildReminderConfirmEmail({
    confirmUrl: `${input.origin}/reminders?confirm=${encodeURIComponent(token)}`,
    prefs: input.prefs,
    policyUrl: `${input.origin}/safeguarding`,
  });
  return sendEmail({ to: input.email, ...message, category: 'Reminders' });
}

/** Called by the scheduler for each due contact. Returns whether a message went out. */
export function contactDeliverer(origin: () => string, secret: string) {
  return async (contact: ContactReminder, kind: DueKind, now = Date.now()): Promise<boolean> => {
    const l = links(origin(), contact, secret);
    const message = REMINDER_MESSAGES[contact.sent % REMINDER_MESSAGES.length];
    const counts = kind === 'weekly'
      ? await checkInCount({ clientId: contact.clientId, email: contact.channel === 'email' ? contact.address : null }, now - 7 * DAY, contact.tzOffset)
      : null;

    if (contact.channel === 'email') {
      const email = counts
        ? buildWeeklyEmail({ ...l, ...counts, weekLabel: weekLabel(now, contact.tzOffset) })
        : buildCheckInEmail({ ...l, message, dailyMinute: contact.dailyMinute });
      await sendEmail({
        to: contact.address,
        ...email,
        category: kind === 'weekly' ? 'Weekly summary' : 'Check-in reminder',
        // One-click unsubscribe (RFC 8058), shown by Gmail and Outlook next to the sender.
        headers: { 'List-Unsubscribe': `<${l.oneClickUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      });
      return true;
    }

    const text = counts
      ? whatsappWeeklyText(counts.count, counts.days, counts.count ? l.insightsUrl : l.checkInUrl, l.stopUrl)
      : whatsappDailyText(message, l.checkInUrl, l.stopUrl);
    try {
      await sendWhatsApp(contact.address, text);
      return true;
    } catch (error) {
      // 404/422 from WAHA: the number isn't on WhatsApp any more. Stop trying.
      if (error instanceof WhatsAppError && (error.status === 404 || error.status === 422)) await removeContact(contact.id).catch(() => undefined);
      throw error;
    }
  };
}

export const describeContact = (channel: ContactChannel, address: string) => maskAddress(channel, address);
