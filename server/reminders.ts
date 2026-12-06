/**
 * Check-in reminders by Web Push.
 *
 * The browser subscribes to push (its service worker is public/sw.js) and
 * sends the subscription plus a schedule (shared/reminders.ts). This module
 * stores them in a JSON file and, once a minute, sends a notification to every
 * reminder that is due. No mood data is involved: only the push address and
 * the schedule are stored.
 *
 * Keys: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT in production
 * (generate with `npx web-push generate-vapid-keys`). In development, a key
 * pair is created once and kept in data/vapid-dev.json.
 *
 * Hosting note: the minute timer only runs while the server is running. On a
 * host that scales to zero (Cloud Run), keep one instance warm or call
 * POST /api/reminders/run every few minutes with `Authorization: Bearer CRON_SECRET`
 * (for example from Cloud Scheduler).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import * as webpush from 'web-push';
import { BRAND } from '../shared/brand.js';
import { REMINDER_MESSAGES, nextReminderAt, parseSchedule, type ReminderSchedule } from '../shared/reminders.js';

export type PushSubscriptionJSON = { endpoint: string; keys: { p256dh: string; auth: string } };

type Reminder = ReminderSchedule & {
  subscription: PushSubscriptionJSON;
  nextAt: number;
  createdAt: number;
  sent: number;
};

const FILE = resolve(process.cwd(), process.env.REMINDERS_FILE || 'data/reminders.json');
const DEV_KEYS_FILE = resolve(process.cwd(), 'data/vapid-dev.json');
const MAX_REMINDERS = 20_000;

/**
 * Push services the server will deliver to. Only these hosts are accepted, so a
 * forged "subscription" can't make the server send requests anywhere else.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /\.notify\.windows\.com$/,
];

const reminders = new Map<string, Reminder>();
let publicKey: string | null = null;
let loaded = false;
let timer: NodeJS.Timeout | null = null;

/** Sets up push keys and loads saved reminders. Returns whether reminders can be sent. */
export async function initReminders(isProduction: boolean): Promise<boolean> {
  let keys: { publicKey: string; privateKey: string } | null = null;
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    keys = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  } else if (!isProduction) {
    keys = await readFile(DEV_KEYS_FILE, 'utf8').then((text) => JSON.parse(text) as typeof keys).catch(() => null);
    if (!keys) {
      keys = webpush.generateVAPIDKeys();
      await mkdir(dirname(DEV_KEYS_FILE), { recursive: true });
      await writeFile(DEV_KEYS_FILE, JSON.stringify(keys));
    }
  }
  if (!keys) return false;

  const subject = process.env.VAPID_SUBJECT || process.env.PUBLIC_URL || BRAND.website;
  webpush.setVapidDetails(subject.startsWith('mailto:') || subject.startsWith('https://') ? subject : BRAND.website, keys.publicKey, keys.privateKey);
  publicKey = keys.publicKey;

  const saved = await readFile(FILE, 'utf8').then((text) => JSON.parse(text) as Reminder[]).catch(() => []);
  saved.forEach((reminder) => { if (reminder?.subscription?.endpoint) reminders.set(reminder.subscription.endpoint, reminder); });
  loaded = true;
  return true;
}

export const remindersPublicKey = () => publicKey;
export const remindersEnabled = () => publicKey !== null;
export const reminderCount = () => reminders.size;

async function persist(): Promise<void> {
  if (!loaded) return;
  await mkdir(dirname(FILE), { recursive: true });
  await writeFile(FILE, JSON.stringify([...reminders.values()]));
}

/** Validates a push subscription from the browser, including the push-service allowlist. */
export function parseSubscription(raw: unknown): PushSubscriptionJSON | null {
  const value = raw as Partial<PushSubscriptionJSON> | null;
  if (typeof value?.endpoint !== 'string' || value.endpoint.length > 1000) return null;
  let url: URL;
  try { url = new URL(value.endpoint); } catch { return null; }
  if (url.protocol !== 'https:' || !PUSH_HOSTS.some((host) => host.test(url.hostname))) return null;
  const { p256dh, auth } = value.keys ?? {};
  const isKey = (key: unknown) => typeof key === 'string' && key.length > 8 && key.length < 200 && /^[A-Za-z0-9_-]+=*$/.test(key);
  if (!isKey(p256dh) || !isKey(auth)) return null;
  return { endpoint: value.endpoint, keys: { p256dh: p256dh as string, auth: auth as string } };
}

/** Saves or updates a reminder. Returns when it will next fire. */
export async function saveReminder(subscription: PushSubscriptionJSON, rawSchedule: unknown, now = Date.now()): Promise<number | null> {
  const schedule = parseSchedule(rawSchedule);
  if (!schedule) return null;
  if (!reminders.has(subscription.endpoint) && reminders.size >= MAX_REMINDERS) throw new Error('Reminder capacity reached');
  const existing = reminders.get(subscription.endpoint);
  const reminder: Reminder = { ...schedule, subscription, nextAt: nextReminderAt(schedule, now), createdAt: existing?.createdAt ?? now, sent: existing?.sent ?? 0 };
  reminders.set(subscription.endpoint, reminder);
  await persist();
  return reminder.nextAt;
}

export async function removeReminder(endpoint: string): Promise<void> {
  if (reminders.delete(endpoint)) await persist();
}

/** Sends one notification. Removes the reminder if the browser has unsubscribed. */
async function push(reminder: Reminder, body: string): Promise<boolean> {
  try {
    await webpush.sendNotification(reminder.subscription, JSON.stringify({
      title: 'Mood check-in',
      body,
      url: '/mood',
    }), { TTL: 60 * 60, urgency: 'normal', topic: 'mood-checkin' });
    return true;
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) reminders.delete(reminder.subscription.endpoint);
    else console.error(`Push failed (${status ?? 'network'}).`);
    return false;
  }
}

/** Sends a test notification straight away to a saved reminder. */
export async function sendTestReminder(endpoint: string): Promise<boolean> {
  const reminder = reminders.get(endpoint);
  if (!reminder) return false;
  const ok = await push(reminder, 'Reminders are on. This is how they will look.');
  if (!ok) await persist();
  return ok;
}

/** Sends every reminder that is due and schedules its next one. Returns how many were sent. */
export async function runDueReminders(now = Date.now()): Promise<number> {
  const due = [...reminders.values()].filter((reminder) => reminder.nextAt <= now);
  let sent = 0;
  for (const reminder of due) {
    // A reminder that was missed by more than an hour (server asleep) is skipped, not sent late.
    if (now - reminder.nextAt < 60 * 60_000) {
      if (await push(reminder, REMINDER_MESSAGES[reminder.sent % REMINDER_MESSAGES.length])) {
        reminder.sent += 1;
        sent += 1;
      }
    }
    if (reminders.has(reminder.subscription.endpoint)) reminder.nextAt = nextReminderAt(reminder, now);
  }
  if (due.length) await persist();
  return sent;
}

/** Checks for due reminders once a minute while the server runs. */
export function startReminderLoop(): void {
  if (timer || !remindersEnabled()) return;
  timer = setInterval(() => { void runDueReminders().catch((error: unknown) => console.error('Reminder run failed:', error)); }, 60_000);
  timer.unref();
}
