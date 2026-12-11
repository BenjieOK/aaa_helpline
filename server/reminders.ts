/**
 * Check-in reminders by Web Push.
 *
 * The browser subscribes to push (its service worker is public/sw.js) and
 * sends the subscription plus a schedule (shared/reminders.ts). This module
 * stores them (in Supabase when it is set up, otherwise a JSON file) and, once
 * a minute, sends a notification to every reminder that is due. No mood data is involved: only the push address and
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
import type { SupabaseClient } from '@supabase/supabase-js';
import * as webpush from 'web-push';
import { BRAND } from '../shared/brand.js';
import { REMINDER_MESSAGES, nextReminderAt, parseSchedule, type ReminderSchedule } from '../shared/reminders.js';
import { db } from './db.js';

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

let publicKey: string | null = null;
let timer: NodeJS.Timeout | null = null;

// ── Storage ───────────────────────────────────────────────────────────────────
// Supabase (the `reminders` table) when configured, so every server instance
// shares one list; otherwise a JSON file plus memory, for development.

type ReminderStore = {
  get(endpoint: string): Promise<Reminder | null>;
  put(reminder: Reminder): Promise<void>;
  remove(endpoint: string): Promise<void>;
  count(): Promise<number>;
  /** Reminders whose time has come, oldest first. */
  due(now: number, limit: number): Promise<Reminder[]>;
  /**
   * Moves a due reminder on to its next time, only if no other instance has
   * already done so. Returns false when another instance got there first.
   */
  claim(reminder: Reminder, nextAt: number, sent: number): Promise<boolean>;
};

function fileStore(): ReminderStore {
  const reminders = new Map<string, Reminder>();
  let loading: Promise<void> | null = null;
  const load = () => (loading ??= readFile(FILE, 'utf8')
    .then((text) => (JSON.parse(text) as Reminder[]).forEach((r) => { if (r?.subscription?.endpoint) reminders.set(r.subscription.endpoint, r); }))
    .catch(() => undefined));
  const persist = async () => {
    await mkdir(dirname(FILE), { recursive: true });
    await writeFile(FILE, JSON.stringify([...reminders.values()]));
  };
  return {
    async get(endpoint) { await load(); return reminders.get(endpoint) ?? null; },
    async put(reminder) {
      await load();
      if (!reminders.has(reminder.subscription.endpoint) && reminders.size >= MAX_REMINDERS) throw new Error('Reminder capacity reached');
      reminders.set(reminder.subscription.endpoint, reminder);
      await persist();
    },
    async remove(endpoint) { await load(); if (reminders.delete(endpoint)) await persist(); },
    async count() { await load(); return reminders.size; },
    async due(now, limit) {
      await load();
      return [...reminders.values()].filter((r) => r.nextAt <= now).sort((a, b) => a.nextAt - b.nextAt).slice(0, limit);
    },
    async claim(reminder, nextAt, sent) {
      const current = reminders.get(reminder.subscription.endpoint);
      if (!current || current.nextAt !== reminder.nextAt) return false;
      current.nextAt = nextAt;
      current.sent = sent;
      await persist();
      return true;
    },
  };
}

type ReminderRow = {
  endpoint: string; subscription: PushSubscriptionJSON; every_minutes: number; from_minute: number;
  to_minute: number; tz_offset: number; next_at: string; sent: number; created_at: string;
};

function supabaseStore(supabase: SupabaseClient): ReminderStore {
  const table = () => supabase.from('reminders');
  // The exact next_at text read from the database, so the claim below compares like with like.
  const rawNextAt = new WeakMap<Reminder, string>();
  const fromRow = (row: ReminderRow): Reminder => {
    const reminder: Reminder = {
      subscription: row.subscription, everyMinutes: row.every_minutes, fromMinute: row.from_minute, toMinute: row.to_minute,
      tzOffset: row.tz_offset, nextAt: Date.parse(row.next_at), sent: row.sent, createdAt: Date.parse(row.created_at),
    };
    rawNextAt.set(reminder, row.next_at);
    return reminder;
  };
  const fail = (what: string, error: { message: string }) => new Error(`Supabase reminders ${what}: ${error.message}`);
  return {
    async get(endpoint) {
      const { data, error } = await table().select('*').eq('endpoint', endpoint).maybeSingle<ReminderRow>();
      if (error) throw fail('read', error);
      return data ? fromRow(data) : null;
    },
    async put(r) {
      const { count, error: countError } = await table().select('endpoint', { count: 'exact', head: true });
      if (countError) throw fail('count', countError);
      if ((count ?? 0) >= MAX_REMINDERS && !(await this.get(r.subscription.endpoint))) throw new Error('Reminder capacity reached');
      const { error } = await table().upsert({
        endpoint: r.subscription.endpoint, subscription: r.subscription, every_minutes: r.everyMinutes, from_minute: r.fromMinute,
        to_minute: r.toMinute, tz_offset: r.tzOffset, next_at: new Date(r.nextAt).toISOString(), sent: r.sent,
        created_at: new Date(r.createdAt).toISOString(),
      }, { onConflict: 'endpoint' });
      if (error) throw fail('save', error);
    },
    async remove(endpoint) {
      const { error } = await table().delete().eq('endpoint', endpoint);
      if (error) throw fail('delete', error);
    },
    async count() {
      const { count, error } = await table().select('endpoint', { count: 'exact', head: true });
      if (error) throw fail('count', error);
      return count ?? 0;
    },
    async due(now, limit) {
      const { data, error } = await table().select('*').lte('next_at', new Date(now).toISOString()).order('next_at').limit(limit).overrideTypes<ReminderRow[], { merge: false }>();
      if (error) throw fail('read', error);
      return (data ?? []).map(fromRow);
    },
    async claim(reminder, nextAt, sent) {
      const { data, error } = await table()
        .update({ next_at: new Date(nextAt).toISOString(), sent })
        .eq('endpoint', reminder.subscription.endpoint)
        .eq('next_at', rawNextAt.get(reminder) ?? new Date(reminder.nextAt).toISOString())
        .select('endpoint');
      if (error) throw fail('update', error);
      return (data?.length ?? 0) > 0;
    },
  };
}

let store: ReminderStore | null = null;
const reminderStore = (): ReminderStore => {
  if (!store) {
    const supabase = db();
    store = supabase ? supabaseStore(supabase) : fileStore();
  }
  return store;
};

/** Sets up push keys. Returns whether reminders can be sent. */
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
  return true;
}

export const remindersPublicKey = () => publicKey;
export const remindersEnabled = () => publicKey !== null;
/** How many devices have reminders on. Null if the store can't be read. */
export const reminderCount = () => reminderStore().count().catch(() => null);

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
  const existing = await reminderStore().get(subscription.endpoint);
  const reminder: Reminder = { ...schedule, subscription, nextAt: nextReminderAt(schedule, now), createdAt: existing?.createdAt ?? now, sent: existing?.sent ?? 0 };
  await reminderStore().put(reminder);
  return reminder.nextAt;
}

export async function removeReminder(endpoint: string): Promise<void> {
  await reminderStore().remove(endpoint);
}

/** Sends one notification. Removes the reminder if the browser has unsubscribed. */
async function push(reminder: Reminder, body: string): Promise<boolean> {
  try {
    await webpush.sendNotification(reminder.subscription, JSON.stringify({
      title: 'Time for your check-in',
      body,
      url: '/mood?checkin',
    }), { TTL: 60 * 60, urgency: 'normal', topic: 'mood-checkin' });
    return true;
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) await reminderStore().remove(reminder.subscription.endpoint).catch(() => undefined);
    else console.error(`Push failed (${status ?? 'network'}).`);
    return false;
  }
}

/** Sends a test notification straight away to a saved reminder. */
export async function sendTestReminder(endpoint: string): Promise<boolean> {
  const reminder = await reminderStore().get(endpoint);
  return reminder ? push(reminder, 'Reminders are on. This is how they will look.') : false;
}

/** At most this many reminders are handled per run; the rest wait for the next minute. */
const BATCH = 500;

/** Sends every reminder that is due and schedules its next one. Returns how many were sent. */
export async function runDueReminders(now = Date.now()): Promise<number> {
  const due = await reminderStore().due(now, BATCH);
  let sent = 0;
  for (const reminder of due) {
    // Claim first, so two server instances never send the same reminder twice.
    const late = now - reminder.nextAt >= 60 * 60_000;
    if (!(await reminderStore().claim(reminder, nextReminderAt(reminder, now), reminder.sent + (late ? 0 : 1)))) continue;
    // A reminder missed by more than an hour (server asleep) is skipped, not sent late.
    if (!late && await push(reminder, REMINDER_MESSAGES[reminder.sent % REMINDER_MESSAGES.length])) sent += 1;
  }
  return sent;
}

let running = false;

/**
 * Checks for due reminders once a minute while the server runs: push (when
 * VAPID keys are set) and `extra` (email and WhatsApp, see contacts.ts).
 */
export function startReminderLoop(extra?: () => Promise<unknown>): void {
  if (timer) return;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    const report = (what: string) => (error: unknown) => console.error(`${what} run failed:`, error instanceof Error ? error.message : error);
    void (async () => {
      if (remindersEnabled()) await runDueReminders().catch(report('Push reminder'));
      if (extra) await extra().catch(report('Email/WhatsApp reminder'));
    })().finally(() => { running = false; });
  }, 60_000);
  timer.unref();
}
